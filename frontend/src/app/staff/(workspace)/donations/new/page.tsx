import type { Metadata } from "next";
import { db } from "~/server/db";
import { FINANCE, requireStaff } from "~/server/auth";
import { submitOfflineAction } from "~/app/actions/staff";
import { Field, Flash, PageHeader, Select } from "~/components/ui";
import { param, type SearchParams } from "~/lib/form";

export const metadata: Metadata = { title: "Record offline gift" };

export default async function NewOfflineGiftPage({ searchParams }: { searchParams: SearchParams }) {
  const staff = await requireStaff(FINANCE);
  const sp = await searchParams;
  const orgs = await db.organization.findMany({
    where: { isActive: true, ...(staff.organizationId ? { id: staff.organizationId } : {}) },
    orderBy: { name: "asc" },
    include: { designations: { where: { isActive: true }, orderBy: { sortOrder: "asc" } }, campaigns: { where: { status: { in: ["ACTIVE", "CLOSED"] } }, orderBy: { title: "asc" } } },
  });
  const today = new Date().toISOString().slice(0, 10);

  return (
    <>
      <PageHeader back={{ href: "/staff/donations", label: "Donations" }} title="Record an offline gift" description="Checks, cash, bank transfers and wires. A second finance administrator approves the gift before it's receipted." />
      <Flash ok={param(sp, "ok")} error={param(sp, "error")} />
      <form action={submitOfflineAction} className="grid gap-6 xl:grid-cols-2">
        <section className="card card-pad grid gap-4 sm:grid-cols-2">
          <h2 className="text-[15px] font-semibold sm:col-span-2">Donor</h2>
          <Field label="First name" name="firstName" required />
          <Field label="Last name" name="lastName" required />
          <Field label="Email" name="email" type="email" required hint="Matched to an existing donor record when it exists." className="sm:col-span-2" />
        </section>
        <section className="card card-pad grid gap-4 sm:grid-cols-2">
          <h2 className="text-[15px] font-semibold sm:col-span-2">Gift</h2>
          <Select label="Organization & designation" name="designationId" required className="sm:col-span-2">
            {orgs.map((o) => (
              <optgroup key={o.id} label={o.name}>
                {o.designations.map((d) => (
                  <option key={d.id} value={d.id}>{o.name} — {d.name}</option>
                ))}
              </optgroup>
            ))}
          </Select>
          <Select label="Campaign (optional)" name="campaignId">
            <option value="">General support</option>
            {orgs.flatMap((o) => o.campaigns.map((c) => (
              <option key={c.id} value={c.id}>{o.name} — {c.title}</option>
            )))}
          </Select>
          <Field label="Amount (USD)" name="amount" inputMode="decimal" required placeholder="250.00" />
          <Field label="Date received" name="receivedAt" type="date" required defaultValue={today} max={today} />
          <Select label="Method" name="method" required>
            <option value="CHECK">Check</option>
            <option value="CASH">Cash</option>
            <option value="BANK_TRANSFER">Bank transfer</option>
            <option value="WIRE">Wire</option>
          </Select>
          <Field label="Check number" name="checkNumber" />
          <div className="sm:col-span-2">
            <label htmlFor="comment" className="label">Note</label>
            <textarea id="comment" name="comment" rows={2} className="input" />
          </div>
          <div className="sm:col-span-2">
            <button type="submit" className="btn-primary">Submit for review</button>
          </div>
        </section>
      </form>
    </>
  );
}
