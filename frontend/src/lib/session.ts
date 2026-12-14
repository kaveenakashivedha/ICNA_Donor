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
