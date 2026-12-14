import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (pathname.startsWith("/portal") || pathname.startsWith("/staff")) {
    // TODO: validate JWT token with Django API
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/portal/:path*", "/staff/:path*"],
};
