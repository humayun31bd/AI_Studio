import type { Role } from '../rbac';

export type ActorRole = Role | 'system';

export interface EngineActor {
  id: string;
  roles: ActorRole[];
}

export interface Edge<S extends string, E extends string, C> {
  from: S | readonly S[] | '*';
  event: E;
  /** Target state, or a function for history-dependent targets (e.g. resume from hold). */
  to: S | ((state: S, ctx: C) => S);
  /** Roles allowed to fire this event. Omitted = any role. */
  roles?: readonly ActorRole[];
  /** States excluded when from = '*'. */
  except?: readonly S[];
  /** Gate: return a list of unmet conditions (empty = pass). */
  guard?: (ctx: C, state: S) => string[];
}

export interface MachineDef<S extends string, E extends string, C> {
  entity: string;
  states: readonly S[];
  events: readonly E[];
  edges: readonly Edge<S, E, C>[];
}

export class TransitionError extends Error {
  constructor(
    public code: 'invalid_edge' | 'forbidden' | 'gate_failed',
    message: string,
    public reasons: string[] = [],
  ) {
    super(message);
  }
}

function matchesFrom<S extends string>(edge: Edge<S, string, unknown>, state: S): boolean {
  if (edge.from === '*') return !edge.except?.includes(state);
  return Array.isArray(edge.from) ? (edge.from as readonly S[]).includes(state) : edge.from === state;
}

export function findEdge<S extends string, E extends string, C>(def: MachineDef<S, E, C>, state: S, event: E) {
  return def.edges.find((e) => e.event === event && matchesFrom(e as Edge<S, string, unknown>, state));
}

export function allowedEvents<S extends string, E extends string, C>(def: MachineDef<S, E, C>, state: S): E[] {
  return def.events.filter((ev) => !!findEdge(def, state, ev));
}

export interface TransitionResult<S extends string, E extends string> {
  entity: string;
  from: S;
  to: S;
  event: E;
  actorId: string;
}

/**
 * Pure transition: checks the edge, the actor's role and the gate. Persistence (DB transaction,
 * audit_log, outbox) is done by the caller in packages/db (runTransition).
 */
export function transition<S extends string, E extends string, C>(
  def: MachineDef<S, E, C>,
  state: S,
  event: E,
  actor: EngineActor,
  ctx: C,
): TransitionResult<S, E> {
  const edge = findEdge(def, state, event);
  if (!edge) throw new TransitionError('invalid_edge', `${def.entity}: '${event}' not allowed from '${state}'`);
  if (edge.roles && !actor.roles.some((r) => edge.roles!.includes(r))) {
    throw new TransitionError('forbidden', `${def.entity}: actor cannot fire '${event}'`);
  }
  const reasons = edge.guard ? edge.guard(ctx, state) : [];
  if (reasons.length) throw new TransitionError('gate_failed', `${def.entity}: gate failed for '${event}'`, reasons);
  const to = typeof edge.to === 'function' ? edge.to(state, ctx) : edge.to;
  return { entity: def.entity, from: state, to, event, actorId: actor.id };
}
