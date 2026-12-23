"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { ApiError, apiGet, apiPost } from "~/lib/api";
import { msg, str } from "~/lib/form";
import {
  ACCESS_COOKIE, PENDING_COOKIE, PENDING_MAX_AGE, REFRESH_COOKIE, pendingCookieOptions, type PendingSignIn,
} from "~/lib/session";
import { startSession, type SignIn } from "~/lib/start-session";

/** Sends the person to Microsoft to sign in or create an account. They return to /auth/callback. */
export async function entraSignInAction(form: FormData) {
  const staff = str(form, "staff") === "true";
  let start: { url: string; state: string; nonce: string; verifier: string };
  try {
    start = await apiPost("/api/v1/auth/entra/", { sign_up: str(form, "mode") === "sign-up" });
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    redirect(`${staff ? "/staff/sign-in" : "/sign-in"}?error=${msg(error.message)}`);
  }
  const { url, ...oneTimeValues } = start;
  const pending: PendingSignIn = { ...oneTimeValues, staff, next: str(form, "next") || (staff ? "/staff" : "") };
  (await cookies()).set(PENDING_COOKIE, JSON.stringify(pending), pendingCookieOptions(PENDING_MAX_AGE));
  redirect(url);
}

/** Development only: Django refuses this unless its development login is on. */
export async function devSignInAction(form: FormData) {
  let session: SignIn;
  try {
    session = await apiPost<SignIn>("/api/v1/auth/dev-login/", { email: str(form, "email") });
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    redirect(`/sign-in?error=${msg(error.message)}`);
  }
  redirect(await startSession(session, str(form, "next")));
}

export async function signOutAction() {
  const jar = await cookies();
  const refresh = jar.get(REFRESH_COOKIE)?.value;
  jar.delete(ACCESS_COOKIE);
  jar.delete(REFRESH_COOKIE);
  // Still sign out of this browser if Django cannot be reached
  const [entra] = await Promise.all([
    apiGet<{ sign_out_url: string | null }>("/api/v1/auth/entra/").catch(() => null),
    refresh && apiPost("/api/v1/auth/sign-out/", { refresh }).catch(() => undefined),
  ]);
  redirect(entra?.sign_out_url ?? "/sign-in");
}
