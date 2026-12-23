import { cookies } from "next/headers";
import { homeFor, type Role } from "~/lib/auth";
import { msg } from "~/lib/form";
import { ACCESS_COOKIE, ACCESS_MAX_AGE, REFRESH_COOKIE, REFRESH_MAX_AGE, cookieOptions } from "~/lib/session";

export type SignIn = { access: string; refresh: string; user: { roles: Role[] } };

/** Keeps the tokens in cookies, and returns the page to open next. */
export async function startSession(session: SignIn, next: string) {
  const home = homeFor(session.user);
  if (!home) return `/sign-in?error=${msg("This account has no access. Ask a portal administrator for a role.")}`;

  const jar = await cookies();
  jar.set(ACCESS_COOKIE, session.access, cookieOptions(ACCESS_MAX_AGE));
  jar.set(REFRESH_COOKIE, session.refresh, cookieOptions(REFRESH_MAX_AGE));

  // Return to the page they asked for, but only ever inside the portal or staff workspace
  return /^\/(portal|staff)(\/[\w\-/]*)?$/.test(next) ? next : home;
}
