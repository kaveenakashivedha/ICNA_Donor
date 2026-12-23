// Cookie names and settings shared by the middleware, server actions and pages.
// Both tokens are httpOnly, so scripts in the browser can never read them.

export const ACCESS_COOKIE = "drp_access";
export const REFRESH_COOKIE = "drp_refresh";

// Slightly shorter than the token lifetimes in Django, so we renew before they expire
export const ACCESS_MAX_AGE = 14 * 60;
export const REFRESH_MAX_AGE = 12 * 60 * 60 - 60;

export function cookieOptions(maxAge: number) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: (process.env.FRONTEND_URL ?? "").startsWith("https://"),
    path: "/",
    maxAge,
  };
}

// Holds a sign-in that is under way at Microsoft. Only the callback route receives it.
export const PENDING_COOKIE = "drp_sign_in";
export const PENDING_MAX_AGE = 30 * 60; // Time to create an account and find the emailed code

export type PendingSignIn = { state: string; nonce: string; verifier: string; next: string; staff: boolean };

export function pendingCookieOptions(maxAge: number) {
  return { ...cookieOptions(maxAge), path: "/auth/callback" };
}
