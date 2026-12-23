import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { startSession, type SignIn } from "~/lib/start-session";
import { ApiError, apiPost } from "~/lib/api";
import { msg } from "~/lib/form";
import { PENDING_COOKIE, pendingCookieOptions, type PendingSignIn } from "~/lib/session";

/** Where Microsoft sends people back to after they sign in or create an account. */
export async function GET(request: Request) {
  const query = new URL(request.url).searchParams;
  const jar = await cookies();
  const pending = readPending(jar.get(PENDING_COOKIE)?.value);
  jar.set(PENDING_COOKIE, "", pendingCookieOptions(0)); // Works once

  const page = pending?.staff ? "/staff/sign-in" : "/sign-in";
  const fail = (text: string) => redirect(`${page}?error=${msg(text)}`);

  // Only accept an answer to a sign-in that this browser started
  if (!pending || query.get("state") !== pending.state) return fail("Your sign-in expired. Please try again.");
  const code = query.get("code");
  if (!code) {
    return fail(query.get("error") === "access_denied" ? "Sign-in was cancelled." : "Sign-in did not finish. Please try again.");
  }

  let session: SignIn;
  try {
    session = await apiPost<SignIn>("/api/v1/auth/entra/finish/", {
      code,
      verifier: pending.verifier,
      nonce: pending.nonce,
    });
  } catch (error) {
    return fail(error instanceof ApiError ? error.message : "Sign-in is temporarily unavailable. Please try again shortly.");
  }
  redirect(await startSession(session, pending.next));
}

function readPending(value?: string): PendingSignIn | null {
  try {
    const pending = JSON.parse(value ?? "") as PendingSignIn | null;
    return pending?.state ? pending : null;
  } catch {
    return null;
  }
}
