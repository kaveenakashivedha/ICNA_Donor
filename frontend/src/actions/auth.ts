"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { ApiError, apiPost } from "~/lib/api";
import { homeFor, type Role } from "~/lib/auth";
import { msg, str } from "~/lib/form";
import { ACCESS_COOKIE, ACCESS_MAX_AGE, REFRESH_COOKIE, REFRESH_MAX_AGE, cookieOptions } from "~/lib/session";

type SignIn = { access: string; refresh: string; user: { roles: Role[] } };

/** Development only: Django refuses this unless its development login is on. */
export async function devSignInAction(form: FormData) {
  let session: SignIn;
  try {
    session = await apiPost<SignIn>("/api/v1/auth/dev-login/", { email: str(form, "email") });
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    redirect(`/sign-in?error=${msg(error.message)}`);
  }
  const home = homeFor(session.user);
  if (!home) redirect(`/sign-in?error=${msg("This account has no access. Ask a portal administrator for a role.")}`);

  const jar = await cookies();
  jar.set(ACCESS_COOKIE, session.access, cookieOptions(ACCESS_MAX_AGE));
  jar.set(REFRESH_COOKIE, session.refresh, cookieOptions(REFRESH_MAX_AGE));

  // Return to the page they asked for, but only ever inside the portal or staff workspace
  const next = str(form, "next");
  redirect(/^\/(portal|staff)(\/[\w\-/]*)?$/.test(next) ? next : home);
}

export async function signOutAction() {
  const jar = await cookies();
  const refresh = jar.get(REFRESH_COOKIE)?.value;
  jar.delete(ACCESS_COOKIE);
  jar.delete(REFRESH_COOKIE);
  // Still sign out of this browser if Django cannot be reached
  if (refresh) await apiPost("/api/v1/auth/sign-out/", { refresh }).catch(() => undefined);
  redirect("/sign-in");
}
