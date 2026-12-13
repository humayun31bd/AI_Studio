import createIntlMiddleware from 'next-intl/middleware';
import { NextResponse, type NextRequest } from 'next/server';
import { getToken } from 'next-auth/jwt';
import type { Role } from '@ams/domain';
import { navAreas, type Area } from './lib/areas';
import { routing } from './i18n/routing';

const intl = createIntlMiddleware(routing);

export default async function middleware(req: NextRequest) {
  const path = req.nextUrl.pathname;
  const m = /^\/(bn|en)\/(studio|portal|business|admin)(\/|$)/.exec(path);
  if (m) {
    const locale = m[1]!;
    const area = m[2] as Area;
    const token = await getToken({ req, secret: process.env.AUTH_SECRET, secureCookie: req.nextUrl.protocol === 'https:' });
    if (!token) {
      const url = new URL(`/${locale}/login`, req.url);
      url.searchParams.set('next', path);
      return NextResponse.redirect(url);
    }
    const allowed = navAreas({ id: String(token.uid), orgId: String(token.orgId), roles: (token.roles as Role[]) ?? [] });
    if (!allowed.includes(area)) return NextResponse.redirect(new URL(`/${locale}/forbidden`, req.url));
  }
  return intl(req);
}

export const config = { matcher: ['/((?!api|q/|_next|.*\\..*).*)'] };
