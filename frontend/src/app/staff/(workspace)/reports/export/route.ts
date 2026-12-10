import type { DonationStatus, Prisma } from "@prisma/client";
import { db } from "~/server/db";
import { FINANCE, audit, getStaff } from "~/server/auth";
import { yearRange } from "~/server/queries";

const csvCell = (v: unknown) => {
  const s = v === null || v === undefined ? "" : v instanceof Date ? v.toISOString() : String(v);
  const safe = /^[=+\-@]/.test(s) ? `'${s}` : s;
  return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

const toCsv = (rows: unknown[][]) => rows.map((r) => r.map(csvCell).join(",")).join("\n");

export async function GET(req: Request) {
  const staff = await getStaff();
  if (!staff || !FINANCE.includes(staff.role)) return new Response("Forbidden", { status: 403 });
  const url = new URL(req.url);
  const type = url.searchParams.get("type");
  const scope = staff.organizationId ? { organizationId: staff.organizationId } : {};
  let csv = "";
  let name = "export";

  if (type === "donors") {
    const donors = await db.donor.findMany({
      where: { mergedIntoId: null, ...(staff.organizationId ? { donations: { some: { organizationId: staff.organizationId } } } : {}) },
      include: { donations: { where: { status: "SUCCEEDED", ...scope }, select: { amountCents: true, feeCoveredCents: true, receivedAt: true } } },
      orderBy: { lastName: "asc" },
    });
    csv = toCsv([
      ["first_name", "last_name", "email", "phone", "city", "region", "country", "email_updates", "gifts", "lifetime_usd", "last_gift"],
      ...donors.map((d) => [
        d.firstName, d.lastName, d.email, d.phone, d.city, d.region, d.country, d.emailUpdates,
        d.donations.length,
        (d.donations.reduce((s, g) => s + g.amountCents + g.feeCoveredCents, 0) / 100).toFixed(2),
        d.donations.reduce<Date | null>((m, g) => (!m || g.receivedAt > m ? g.receivedAt : m), null),
      ]),
    ]);
    name = "donors";
  } else {
    const year = Number(url.searchParams.get("year")) || undefined;
    const status = url.searchParams.get("status") as DonationStatus | null;
    const org = staff.organizationId ?? (Number(url.searchParams.get("org")) || undefined);
    const source = url.searchParams.get("source");
    const q = url.searchParams.get("q")?.trim();
    const where: Prisma.DonationWhereInput = {
      ...(org ? { organizationId: org } : {}),
      ...(year ? { receivedAt: yearRange(year) } : {}),
      ...(status ? { status } : {}),
      ...(source === "ONLINE" || source === "OFFLINE" || source === "RECURRING" ? { source } : {}),
      ...(q ? { OR: [{ reference: { contains: q, mode: "insensitive" } }, { donor: { email: { contains: q, mode: "insensitive" } } }] } : {}),
    };
    const rows = await db.donation.findMany({ where, orderBy: { receivedAt: "desc" }, take: 50_000, include: { donor: true, organization: true, designation: true, campaign: true, receipt: true } });
    csv = toCsv([
      ["reference", "received_at", "status", "source", "method", "organization", "campaign", "designation", "donor_first", "donor_last", "donor_email", "amount_usd", "fee_covered_usd", "processing_fee_usd", "receipt"],
      ...rows.map((d) => [
        d.reference, d.receivedAt, d.status, d.source, d.method, d.organization.name, d.campaign?.title, d.designation.name,
        d.donor.firstName, d.donor.lastName, d.donor.email,
        (d.amountCents / 100).toFixed(2), (d.feeCoveredCents / 100).toFixed(2), (d.processingFeeCents / 100).toFixed(2), d.receipt?.number,
      ]),
    ]);
    name = `donations${year ? `-${year}` : ""}`;
  }
  await audit(staff, "Exported CSV", "Report", name);
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${name}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
