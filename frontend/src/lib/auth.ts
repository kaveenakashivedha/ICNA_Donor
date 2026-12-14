import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { ApiError, apiGet } from "~/lib/api";
import { ACCESS_COOKIE } from "~/lib/session";

export type Role = "donor" | "staff" | "finance" | "volunteer_coordinator" | "portal_admin";

export type User = {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  name: string;
  roles: Role[];
};

type ApiUser = { id: string; email: string; first_name: string; last_name: string; roles: Role[] };

// Duties are kept separate: administrators manage access, but need the finance or
// volunteer role to open those workspaces.
export const FINANCE: Role[] = ["finance"];
export const VOLUNTEER: Role[] = ["volunteer_coordinator"];
export const ADMIN: Role[] = ["portal_admin"];
const ANY_STAFF: Role[] = ["staff", ...FINANCE, ...VOLUNTEER, ...ADMIN];

export function hasRole(user: { roles: Role[] }, roles: Role[]) {
  return user.roles.some((r) => roles.includes(r));
}

/** Where someone lands after signing in, or null if they have no access at all. */
export function homeFor(user: { roles: Role[] }) {
  if (hasRole(user, ["donor"])) return "/portal";
  if (hasRole(user, ANY_STAFF)) return "/staff";
  return null;
}

export async function accessToken() {
  return (await cookies()).get(ACCESS_COOKIE)?.value;
}

/** The signed-in user, read from Django so role changes apply straight away. */
export const getUser = cache(async (): Promise<User | null> => {
  const token = await accessToken();
  if (!token) return null;
  try {
    const u = await apiGet<ApiUser>("/api/v1/donor/profile/", token);
    return {
      id: u.id,
      email: u.email,
      firstName: u.first_name,
      lastName: u.last_name,
      name: `${u.first_name} ${u.last_name}`.trim() || u.email,
      roles: u.roles,
    };
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) return null;
    throw error;
  }
});

export async function getDonor() {
  const user = await getUser();
  return user && hasRole(user, ["donor"]) ? user : null;
}

export async function getStaff() {
  const user = await getUser();
  return user && hasRole(user, ANY_STAFF) ? user : null;
}

export async function requireDonor() {
  const user = await getUser();
  if (!user) redirect("/sign-in");
  if (!hasRole(user, ["donor"])) redirect(homeFor(user) ?? "/sign-in");
  return user;
}

export async function requireStaff(roles: Role[] = ANY_STAFF) {
  const user = await getUser();
  if (!user) redirect("/staff/sign-in");
  if (!hasRole(user, ANY_STAFF)) redirect(homeFor(user) ?? "/staff/sign-in");
  if (!hasRole(user, roles)) redirect("/staff?error=That+workspace+is+not+part+of+your+role.");
  return user;
}
