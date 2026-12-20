import { NextResponse, type NextRequest } from 'next/server';

/**
 * Passes the request path to server components (they can't read it directly),
 * so the language logic can keep the staff portals (/ops, /doctor, /staff) in
 * English while the patient site follows the visitor's language.
 */
export function middleware(request: NextRequest) {
  const headers = new Headers(request.headers);
  headers.set('x-clinic-path', request.nextUrl.pathname);
  return NextResponse.next({ request: { headers } });
}

export const config = {
  matcher: ['/((?!_next/|api/|favicon|.*\\.[a-zA-Z0-9]+$).*)'],
};
