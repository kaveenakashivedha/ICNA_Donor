import { cache } from "react";
import { redirect } from "next/navigation";
import type { Prisma, StaffRole } from "@prisma/client";
import { db } from "~/server/db";
import { DONOR_COOKIE, STAFF_COOKIE, readSession } from "~/server/session";

export const getDonor = cache(async () => {
  const id = await readSession(DONOR_COOKIE);
  if (!id) return null;
  const donor = await db.donor.findUnique({ where: { id } });
  return donor && !donor.mergedIntoId ? donor : null;
});

export async function requireDonor() {
  const donor = await getDonor();
  if (!donor) redirect("/sign-in");
  return donor;
}

export const getStaff = cache(async () => {
  const id = await readSession(STAFF_COOKIE);
  if (!id) return null;
  const staff = await db.staffUser.findUnique({ where: { id }, include: { organization: true } });
  return staff?.isActive ? staff : null;
});

export type Staff = NonNullable<Awaited<ReturnType<typeof getStaff>>>;

export async function requireStaff(roles?: StaffRole[]) {
  const staff = await getStaff();
  if (!staff) redirect("/staff/sign-in");
  if (roles && !roles.includes(staff.role)) redirect("/staff?error=That+workspace+is+not+part+of+your+role.");
  return staff;
}

export function orgScope(staff: Staff): { organizationId?: number } {
  return staff.organizationId ? { organizationId: staff.organizationId } : {};
}

export function canSeeOrg(staff: Staff, organizationId: number) {
  return !staff.organizationId || staff.organizationId === organizationId;
}

export const FINANCE: StaffRole[] = ["FINANCE_ADMIN", "PORTAL_ADMIN"];
export const VOLUNTEER: StaffRole[] = ["VOLUNTEER_COORDINATOR", "PORTAL_ADMIN"];
export const ADMIN: StaffRole[] = ["PORTAL_ADMIN"];

export async function audit(
  staff: { id: number; email: string } | null,
  action: string,
  entity: string,
  entityId?: string | number,
  detail?: string,
  tx: Prisma.TransactionClient = db,
) {
  await tx.auditLog.create({
    data: {
      staffId: staff?.id ?? null,
      actor: staff?.email ?? "system",
      action,
      entity,
      entityId: entityId === undefined ? null : String(entityId),
      detail: detail?.slice(0, 500) ?? null,
    },
  });
}
