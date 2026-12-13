import type { ActorRole, MachineDef } from './engine';
import { postMachine } from '../social';

const SYS: ActorRole[] = ['system'];

/* ------------------------------------------------------------------ JOB */

export const JOB_STATES = [
  'brief.draft',
  'brief.submitted',
  'brief.clarifying',
  'brief.quoted',
  'assignment.planning',
  'assignment.assigned',
  'production.scripting',
  'production.script_review',
  'production.producing',
  'production.ready_for_review',
  'review.qa',
  'review.internal_review',
  'review.client_review',
  'review.changes_requested',
  'publish.scheduled',
  'publish.published',
  'publish.promoting',
  'publish.reporting',
  'publish.invoiced',
  'publish.closed',
  'on_hold',
  'cancelled',
] as const;
export type JobState = (typeof JOB_STATES)[number];

export const JOB_EVENTS = [
  'submit',
  'clarify',
  'brief.clarified',
  'quote.sent',
  'quote.revise',
  'quote.accepted',
  'team.assigned',
  'team.confirmed',
  'script.submitted',
  'script.approved',
  'script.rejected',
  'production.complete',
  'ready_for_review',
  'qa.passed',
  'internal.approved',
  'internal.final_approved',
  'changes_requested',
  'rework.started',
  'client.approved',
  'published',
  'promotion.started',
  'reporting.started',
  'invoiced',
  'close',
  'hold',
  'resume',
  'cancel',
] as const;
export type JobEvent = (typeof JOB_EVENTS)[number];

export interface JobGateCtx {
  brief?: { missingRequired: string[]; openQuestions: number };
  quote?: { accepted: boolean; noCharge: boolean };
  slots?: { required: number; filled: number; accepted: number };
  milestones?: number;
  tasksUnverified?: number;
  deliverables?: { total: number; withCurrentAsset: number; publishedOrCancelled: number };
  scriptApproved?: boolean;
  internalJob?: boolean;
  approvedAssetHash?: string | null;
  reportSent?: boolean;
  invoiceSettled?: boolean; // paid or written off
  previousState?: JobState; // for resume
}

const gate = (cond: boolean, msg: string) => (cond ? [] : [msg]);

export const jobMachine: MachineDef<JobState, JobEvent, JobGateCtx> = {
  entity: 'job',
  states: JOB_STATES,
  events: JOB_EVENTS,
  edges: [
    { from: 'brief.draft', event: 'submit', to: 'brief.submitted', roles: ['client', 'account_manager', 'admin'] },
    { from: 'brief.submitted', event: 'clarify', to: 'brief.clarifying', roles: ['account_manager', 'admin'] },
    { from: 'brief.clarifying', event: 'brief.clarified', to: 'brief.submitted', roles: ['account_manager', 'admin'] },
    {
      from: 'brief.submitted',
      event: 'quote.sent',
      to: 'brief.quoted',
      roles: ['account_manager', 'admin'],
      guard: (c) => [
        ...(c.brief?.missingRequired ?? []).map((f) => `missing field: ${f}`),
        ...gate((c.brief?.openQuestions ?? 0) === 0, 'open questions not answered or waived'),
      ],
    },
    { from: 'brief.quoted', event: 'quote.revise', to: 'brief.clarifying', roles: ['account_manager', 'admin'] },
    {
      from: 'brief.quoted',
      event: 'quote.accepted',
      to: 'assignment.planning',
      roles: ['client', 'account_manager', 'admin', 'system'],
      guard: (c) => gate(!!c.quote && (c.quote.accepted || c.quote.noCharge), 'quote not accepted'),
    },
    {
      from: 'assignment.planning',
      event: 'team.assigned',
      to: 'assignment.assigned',
      roles: ['producer', 'account_manager', 'admin'],
      guard: (c) => gate(!!c.slots && c.slots.filled >= c.slots.required, 'required slots not filled'),
    },
    {
      from: 'assignment.assigned',
      event: 'team.confirmed',
      to: 'production.scripting',
      roles: ['producer', 'account_manager', 'admin', 'system'],
      guard: (c) => [
        ...gate(!!c.slots && c.slots.accepted >= c.slots.required, 'assignees have not all accepted'),
        ...gate((c.milestones ?? 0) > 0, 'milestones not set'),
      ],
    },
    { from: 'production.scripting', event: 'script.submitted', to: 'production.script_review', roles: ['creator', 'admin'] },
    {
      from: 'production.script_review',
      event: 'script.approved',
      to: 'production.producing',
      roles: ['reviewer', 'approver', 'client', 'admin'],
    },
    { from: 'production.script_review', event: 'script.rejected', to: 'production.scripting', roles: ['reviewer', 'approver', 'client', 'admin'] },
    {
      from: 'production.producing',
      event: 'production.complete',
      to: 'production.ready_for_review',
      roles: ['creator', 'producer', 'admin'],
      guard: (c) => [
        ...gate(!!c.scriptApproved, 'script not approved'),
        ...gate(
          !!c.deliverables && c.deliverables.withCurrentAsset >= c.deliverables.total && c.deliverables.total > 0,
          'not every deliverable has a current asset version',
        ),
        ...gate((c.tasksUnverified ?? 0) === 0, 'tasks awaiting verification'),
      ],
    },
    { from: 'production.ready_for_review', event: 'ready_for_review', to: 'review.qa', roles: ['producer', 'admin', 'system'] },
    { from: 'review.qa', event: 'qa.passed', to: 'review.internal_review', roles: ['reviewer', 'admin'] },
    {
      from: 'review.internal_review',
      event: 'internal.approved',
      to: 'review.client_review',
      roles: ['approver', 'admin'],
      guard: (c) => gate(!c.internalJob, 'internal job: use internal.final_approved'),
    },
    {
      from: 'review.internal_review',
      event: 'internal.final_approved',
      to: 'publish.scheduled',
      roles: ['approver', 'admin'],
      guard: (c) => [
        ...gate(!!c.internalJob, 'client job needs client approval'),
        ...gate(!!c.approvedAssetHash, 'approved asset version hash missing'),
      ],
    },
    {
      from: ['review.qa', 'review.internal_review', 'review.client_review'],
      event: 'changes_requested',
      to: 'review.changes_requested',
      roles: ['reviewer', 'approver', 'client', 'admin'],
    },
    { from: 'review.changes_requested', event: 'rework.started', to: 'production.producing', roles: ['producer', 'creator', 'admin', 'system'] },
    {
      // Admin cannot approve on the client's behalf.
      from: 'review.client_review',
      event: 'client.approved',
      to: 'publish.scheduled',
      roles: ['client'],
      guard: (c) => gate(!!c.approvedAssetHash, 'approved asset version hash missing'),
    },
    { from: 'publish.scheduled', event: 'published', to: 'publish.published', roles: ['publisher', 'admin', 'system'] },
    { from: 'publish.published', event: 'promotion.started', to: 'publish.promoting', roles: ['publisher', 'admin'] },
    { from: ['publish.published', 'publish.promoting'], event: 'reporting.started', to: 'publish.reporting', roles: ['account_manager', 'publisher', 'admin', 'system'] },
    { from: ['publish.published', 'publish.promoting', 'publish.reporting'], event: 'invoiced', to: 'publish.invoiced', roles: ['finance', 'admin', 'system'] },
    {
      from: 'publish.invoiced',
      event: 'close',
      to: 'publish.closed',
      roles: ['account_manager', 'finance', 'admin', 'system'],
      guard: (c) => [
        ...gate(
          !!c.deliverables && c.deliverables.publishedOrCancelled >= c.deliverables.total,
          'not all deliverables published or cancelled',
        ),
        ...gate(!!c.reportSent, 'final report not sent'),
        ...gate(!!c.invoiceSettled, 'invoice not paid or written off'),
      ],
    },
    { from: '*', except: ['on_hold', 'cancelled', 'publish.closed'], event: 'hold', to: 'on_hold', roles: ['account_manager', 'admin'] },
    {
      from: 'on_hold',
      event: 'resume',
      to: (_s, c) => {
        if (!c.previousState || c.previousState === 'on_hold' || c.previousState === 'cancelled') {
          throw new Error('resume needs a valid previousState');
        }
        return c.previousState;
      },
      roles: ['account_manager', 'admin'],
      guard: (c) => gate(!!c.previousState, 'previous state unknown'),
    },
    { from: '*', except: ['cancelled', 'publish.closed'], event: 'cancel', to: 'cancelled', roles: ['account_manager', 'admin'] },
  ],
};

export function splitJobState(s: JobState): { stage: string; status: string } {
  if (s === 'on_hold' || s === 'cancelled') return { stage: 'any', status: s };
  const [stage, status] = s.split('.') as [string, string];
  return { stage, status };
}

/* ----------------------------------------------------------------- TASK (2a) */

export const TASK_STATES = [
  'client_requested',
  'unassigned',
  'assigned',
  'accepted',
  'in_progress',
  'submitted',
  'rework',
  'verified',
  'rejected',
  'closed',
] as const;
export type TaskState = (typeof TASK_STATES)[number];
export const TASK_EVENTS = ['assign', 'accept', 'decline', 'start', 'submit', 'verify', 'rework', 'reject', 'close'] as const;
export type TaskEvent = (typeof TASK_EVENTS)[number];

export interface TaskGateCtx {
  actorId?: string;
  assigneeId?: string | null;
  reportToId?: string | null;
  reportToManagerId?: string | null;
  hasRating?: boolean;
  reworkComment?: string;
  submissionHasReport?: boolean;
}

const isVerifier = (c: TaskGateCtx) =>
  gate(!!c.actorId && (c.actorId === c.reportToId || c.actorId === c.reportToManagerId), 'only Report To (or their manager) can verify');
const isAssignee = (c: TaskGateCtx) => gate(!!c.actorId && c.actorId === c.assigneeId, 'only the assignee can do this');
const STAFF: ActorRole[] = ['account_manager', 'producer', 'creator', 'reviewer', 'approver', 'publisher', 'finance', 'admin'];

export const taskMachine: MachineDef<TaskState, TaskEvent, TaskGateCtx> = {
  entity: 'task',
  states: TASK_STATES,
  events: TASK_EVENTS,
  edges: [
    {
      from: ['client_requested', 'unassigned'],
      event: 'assign',
      to: 'assigned',
      roles: STAFF,
      guard: (c) => gate(!!c.assigneeId, 'assignee required'),
    },
    { from: 'assigned', event: 'accept', to: 'accepted', roles: [...STAFF, 'system'], guard: (c) => (c.actorId === 'system' ? [] : isAssignee(c)) },
    { from: 'assigned', event: 'decline', to: 'unassigned', roles: STAFF, guard: isAssignee },
    { from: ['accepted', 'rework'], event: 'start', to: 'in_progress', roles: STAFF, guard: isAssignee },
    {
      from: 'in_progress',
      event: 'submit',
      to: 'submitted',
      roles: STAFF,
      guard: (c) => [...isAssignee(c), ...gate(!!c.submissionHasReport, 'work report required')],
    },
    {
      from: 'submitted',
      event: 'verify',
      to: 'verified',
      roles: STAFF,
      guard: (c) => [...isVerifier(c), ...gate(!!c.hasRating, 'rating required on verify')],
    },
    {
      from: 'submitted',
      event: 'rework',
      to: 'rework',
      roles: STAFF,
      guard: (c) => [...isVerifier(c), ...gate(!!c.reworkComment?.trim(), 'comment required for rework')],
    },
    { from: 'submitted', event: 'reject', to: 'rejected', roles: STAFF, guard: isVerifier },
    { from: 'verified', event: 'close', to: 'closed', roles: [...STAFF, 'system'], guard: (c) => gate(!!c.hasRating, 'rating required to close') },
  ],
};

/* ---------------------------------------------------------- PUBLICATION */

export const PUBLICATION_STATES = ['draft', 'scheduled', 'publishing', 'published', 'failed'] as const;
export type PublicationState = (typeof PUBLICATION_STATES)[number];
export const PUBLICATION_EVENTS = ['schedule', 'unschedule', 'start', 'succeed', 'fail', 'retry'] as const;
export type PublicationEvent = (typeof PUBLICATION_EVENTS)[number];
export interface PublicationCtx {
  assetSha256?: string;
  approvedSha256?: string | null;
}

export const publicationMachine: MachineDef<PublicationState, PublicationEvent, PublicationCtx> = {
  entity: 'publication',
  states: PUBLICATION_STATES,
  events: PUBLICATION_EVENTS,
  edges: [
    {
      from: 'draft',
      event: 'schedule',
      to: 'scheduled',
      roles: ['publisher', 'account_manager', 'admin', 'system'],
      guard: (c) =>
        gate(!!c.approvedSha256 && c.assetSha256 === c.approvedSha256, 'asset hash differs from the approved version'),
    },
    { from: 'scheduled', event: 'unschedule', to: 'draft', roles: ['publisher', 'account_manager', 'admin', 'system'] },
    { from: 'scheduled', event: 'start', to: 'publishing', roles: SYS },
    { from: 'publishing', event: 'succeed', to: 'published', roles: SYS },
    { from: 'publishing', event: 'fail', to: 'failed', roles: SYS },
    { from: 'failed', event: 'retry', to: 'scheduled', roles: ['publisher', 'account_manager', 'admin', 'system'] },
  ],
};

/* -------------------------------------------------------------- INVOICE */

export const INVOICE_STATES = ['draft', 'issued', 'partially_paid', 'paid', 'overdue', 'void', 'written_off'] as const;
export type InvoiceState = (typeof INVOICE_STATES)[number];
export const INVOICE_EVENTS = ['issue', 'payment', 'mark_overdue', 'void', 'write_off'] as const;
export type InvoiceEvent = (typeof INVOICE_EVENTS)[number];
export interface InvoiceCtx {
  total?: bigint;
  paidAfter?: bigint; // total paid including this payment
}

export const invoiceMachine: MachineDef<InvoiceState, InvoiceEvent, InvoiceCtx> = {
  entity: 'invoice',
  states: INVOICE_STATES,
  events: INVOICE_EVENTS,
  edges: [
    { from: 'draft', event: 'issue', to: 'issued', roles: ['finance', 'admin'], guard: (c) => gate((c.total ?? 0n) > 0n, 'invoice total must be > 0') },
    {
      from: ['issued', 'partially_paid', 'overdue'],
      event: 'payment',
      to: (_s, c) => ((c.paidAfter ?? 0n) >= (c.total ?? 0n) ? 'paid' : 'partially_paid'),
      roles: ['finance', 'admin', 'system'],
      guard: (c) => gate((c.paidAfter ?? 0n) > 0n, 'payment amount required'),
    },
    { from: ['issued', 'partially_paid'], event: 'mark_overdue', to: 'overdue', roles: SYS },
    { from: ['draft', 'issued'], event: 'void', to: 'void', roles: ['finance', 'admin'] },
    { from: ['issued', 'partially_paid', 'overdue'], event: 'write_off', to: 'written_off', roles: ['finance', 'admin'] },
  ],
};

/* ------------------------------------------------------------- PROPOSAL */

export const PROPOSAL_STATES = ['submitted', 'assessing', 'offered', 'accepted', 'declined'] as const;
export type ProposalState = (typeof PROPOSAL_STATES)[number];
export const PROPOSAL_EVENTS = ['assess', 'offer', 'accept', 'decline'] as const;
export type ProposalEvent = (typeof PROPOSAL_EVENTS)[number];

export const proposalMachine: MachineDef<ProposalState, ProposalEvent, { hasLines?: boolean }> = {
  entity: 'proposal',
  states: PROPOSAL_STATES,
  events: PROPOSAL_EVENTS,
  edges: [
    { from: 'submitted', event: 'assess', to: 'assessing', roles: ['account_manager', 'producer', 'admin'] },
    { from: 'assessing', event: 'offer', to: 'offered', roles: ['account_manager', 'admin'], guard: (c) => gate(!!c.hasLines, 'package has no lines') },
    { from: 'offered', event: 'accept', to: 'accepted', roles: ['author', 'client'] },
    { from: ['submitted', 'assessing', 'offered'], event: 'decline', to: 'declined', roles: ['author', 'client', 'account_manager', 'admin'] },
  ],
};

/* ---------------------------------------------------------------- PROOF */

export const PROOF_STATES = ['uploaded', 'in_review', 'changes', 'approved_for_print'] as const;
export type ProofState = (typeof PROOF_STATES)[number];
export const PROOF_EVENTS = ['start_review', 'request_changes', 'upload_revision', 'approve_for_print'] as const;
export type ProofEvent = (typeof PROOF_EVENTS)[number];
export interface ProofCtx {
  fileSha256?: string;
  signedSha256?: string;
}

export const proofMachine: MachineDef<ProofState, ProofEvent, ProofCtx> = {
  entity: 'proof',
  states: PROOF_STATES,
  events: PROOF_EVENTS,
  edges: [
    { from: 'uploaded', event: 'start_review', to: 'in_review', roles: ['account_manager', 'producer', 'admin', 'system'] },
    { from: 'in_review', event: 'request_changes', to: 'changes', roles: ['author', 'reviewer', 'account_manager', 'admin'] },
    { from: 'changes', event: 'upload_revision', to: 'uploaded', roles: ['creator', 'producer', 'admin'] },
    {
      from: 'in_review',
      event: 'approve_for_print',
      to: 'approved_for_print',
      roles: ['author'],
      guard: (c) => gate(!!c.fileSha256 && c.fileSha256 === c.signedSha256, 'signature must match the exact file hash'),
    },
  ],
};

/* ---------------------------------------------------------------- ORDER */

export const ORDER_STATES = ['pending', 'confirmed', 'packed', 'shipped', 'delivered', 'returned', 'cancelled'] as const;
export type OrderState = (typeof ORDER_STATES)[number];
export const ORDER_EVENTS = ['confirm', 'pack', 'ship', 'deliver', 'return', 'cancel'] as const;
export type OrderEvent = (typeof ORDER_EVENTS)[number];
export interface OrderCtx {
  stockAvailable?: boolean;
}
const ORDER_STAFF: ActorRole[] = ['account_manager', 'publisher', 'finance', 'admin', 'system'];

export const orderMachine: MachineDef<OrderState, OrderEvent, OrderCtx> = {
  entity: 'order',
  states: ORDER_STATES,
  events: ORDER_EVENTS,
  edges: [
    { from: 'pending', event: 'confirm', to: 'confirmed', roles: ORDER_STAFF, guard: (c) => gate(!!c.stockAvailable, 'insufficient stock to reserve') },
    { from: 'confirmed', event: 'pack', to: 'packed', roles: ORDER_STAFF },
    { from: 'packed', event: 'ship', to: 'shipped', roles: ORDER_STAFF },
    { from: 'shipped', event: 'deliver', to: 'delivered', roles: ORDER_STAFF },
    { from: ['shipped', 'delivered'], event: 'return', to: 'returned', roles: ORDER_STAFF },
    { from: ['pending', 'confirmed', 'packed'], event: 'cancel', to: 'cancelled', roles: ORDER_STAFF },
  ],
};

export const MACHINES = {
  job: jobMachine,
  task: taskMachine,
  publication: publicationMachine,
  invoice: invoiceMachine,
  proposal: proposalMachine,
  proof: proofMachine,
  order: orderMachine,
  post: postMachine,
} as const;
export type MachineName = keyof typeof MACHINES;
