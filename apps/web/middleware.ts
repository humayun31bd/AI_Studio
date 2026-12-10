import createIntlMiddleware from 'next-intl/middleware';
import { NextResponse, type NextRequest } from 'next/server';
import { getToken } from 'next-auth/jwt';
import { areasFor, type Role } from '@ams/domain';
import { routing } from './i18n/routing';

const intl = createIntlMiddleware(routing);
const AREAS = ['studio', 'publishers', 'portal', 'author'] as const;

export default async function middleware(req: NextRequest) {
  const path = req.nextUrl.pathname;
  const m = /^\/(bn|en)\/(studio|publishers|portal|author)(\/|$)/.exec(path);
  if (m) {
    const locale = m[1]!;
    const area = m[2] as (typeof AREAS)[number];
    const token = await getToken({ req, secret: process.env.AUTH_SECRET, secureCookie: req.nextUrl.protocol === 'https:' });
    if (!token) {
      const url = new URL(`/${locale}/login`, req.url);
      url.searchParams.set('next', path);
      return NextResponse.redirect(url);
    }
    const allowed = areasFor({ id: String(token.uid), orgId: String(token.orgId), roles: (token.roles as Role[]) ?? [] });
    if (!allowed.includes(area)) return NextResponse.redirect(new URL(`/${locale}/forbidden`, req.url));
  }
  return intl(req);
}

export const config = { matcher: ['/((?!api|q/|_next|.*\\..*).*)'] };
