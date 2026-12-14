import { NextResponse, type NextRequest } from "next/server";
import { ACCESS_COOKIE, ACCESS_MAX_AGE, REFRESH_COOKIE, cookieOptions } from "~/lib/session";

// Sends signed-out visitors to sign in, and renews the short-lived access token.
// Pages still check the user's role themselves with requireDonor and requireStaff.
export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (request.cookies.has(ACCESS_COOKIE)) return NextResponse.next();

  const isProtected = /^\/(portal|staff)(\/|$)/.test(pathname) && pathname !== "/staff/sign-in";
  const refresh = request.cookies.get(REFRESH_COOKIE)?.value;
  if (refresh) {
    const res = await fetch(`${process.env.DJANGO_API_URL ?? "http://localhost:8000"}/api/v1/auth/refresh/`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refresh }),
    }).catch(() => null);
    if (!res || res.status >= 500) {
      if (!isProtected) return NextResponse.next();
      return new NextResponse("The portal is temporarily unavailable. Please try again shortly.", { status: 503 });
    }
    if (res.ok) {
      const { access } = (await res.json()) as { access: string };
      request.cookies.set(ACCESS_COOKIE, access); // For this request
      const response = NextResponse.next({ request: { headers: request.headers } });
      response.cookies.set(ACCESS_COOKIE, access, cookieOptions(ACCESS_MAX_AGE)); // For the next ones
      return response;
    }
  }

  if (!isProtected) return NextResponse.next();

  const url = request.nextUrl.clone();
  url.pathname = pathname.startsWith("/staff") ? "/staff/sign-in" : "/sign-in";
  url.search = "";
  url.searchParams.set("next", pathname);
  const response = NextResponse.redirect(url);
  response.cookies.delete(REFRESH_COOKIE);
  return response;
}

export const config = {
  matcher: ["/((?!_next/|favicon.ico).*)"],
};
