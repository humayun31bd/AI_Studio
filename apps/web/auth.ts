import NextAuth, { type DefaultSession } from 'next-auth';
import Credentials from 'next-auth/providers/credentials';
import Google from 'next-auth/providers/google';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { prisma } from '@ams/db';
import type { Role } from '@ams/domain';

declare module 'next-auth' {
  interface Session {
    user: {
      id: string;
      orgId: string;
      roles: Role[];
      clientId: string | null;
      authorId: string | null;
      locale: string;
    } & DefaultSession['user'];
  }
}

async function loadClaims(email: string) {
  const u = await prisma.user.findFirst({ where: { email, deletedAt: null }, include: { roles: { include: { role: true } } } });
  if (!u) return null;
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    orgId: u.orgId,
    roles: [...new Set(u.roles.map((r) => r.role.rbac as Role))],
    clientId: u.clientId,
    authorId: u.authorId,
    locale: u.locale,
    passwordHash: u.passwordHash,
  };
}

const providers = [
  Credentials({
    credentials: { email: {}, password: {} },
    async authorize(raw) {
      const p = z.object({ email: z.string().email(), password: z.string().min(1) }).safeParse(raw);
      if (!p.success) return null;
      const c = await loadClaims(p.data.email.toLowerCase());
      if (!c?.passwordHash || !(await bcrypt.compare(p.data.password, c.passwordHash))) return null;
      const { passwordHash: _ph, ...claims } = c;
      return claims;
    },
  }),
  ...(process.env.AUTH_GOOGLE_ID ? [Google] : []),
];

export const { handlers, auth, signIn, signOut } = NextAuth({
  providers,
  session: { strategy: 'jwt' },
  pages: { signIn: '/bn/login' },
  callbacks: {
    async signIn({ user, account }) {
      // Google sign-in only for users that already exist (no self-registration into an org).
      if (account?.provider === 'google') return !!(user.email && (await loadClaims(user.email)));
      return true;
    },
    async jwt({ token, user }) {
      if (user?.email) {
        const c = await loadClaims(user.email);
        if (c) Object.assign(token, { uid: c.id, orgId: c.orgId, roles: c.roles, clientId: c.clientId, authorId: c.authorId, locale: c.locale });
      }
      return token;
    },
    async session({ session, token }) {
      Object.assign(session.user, {
        id: token.uid as string,
        orgId: token.orgId as string,
        roles: (token.roles as Role[]) ?? [],
        clientId: (token.clientId as string | null) ?? null,
        authorId: (token.authorId as string | null) ?? null,
        locale: (token.locale as string) ?? 'bn',
      });
      return session;
    },
  },
});
