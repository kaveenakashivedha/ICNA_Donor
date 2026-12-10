import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { db } from "~/server/db";
import { FINANCE, requireStaff } from "~/server/auth";
import { addDonorNoteAction } from "~/app/actions/staff";
import { Avatar, Badge, Flash, PageHeader, Stat, StatusBadge } from "~/components/ui";
import { FREQUENCY_UNIT, date, dateTime, money } from "~/lib/format";
import { param, type SearchParams } from "~/lib/form";

export const metadata: Metadata = { title: "Donor" };

export default async function DonorPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SearchParams }) {
  const staff = await requireStaff(FINANCE);
  const sp = await searchParams;
  const id = Number((await params).id);
  const scope = staff.organizationId ? { organizationId: staff.organizationId } : {};
  const donor = Number.isInteger(id)
    ? await db.donor.findUnique({
        where: { id },
        include: {
          donations: { where: scope, orderBy: { receivedAt: "desc" }, include: { organization: true, designation: true } },
          plans: { where: scope, include: { organization: true } },
          notes: { orderBy: { createdAt: "desc" }, include: { staff: true } },
          follows: { include: { organization: true } },
          signups: { include: { shift: true }, orderBy: { createdAt: "desc" }, take: 5 },
        },
      })
    : null;
  if (!donor || (staff.organizationId && !donor.donations.length)) notFound();
  if (donor.mergedIntoId) notFound();
  const done = donor.donations.filter((d) => d.status === "SUCCEEDED");
  const lifetime = done.reduce((s, d) => s + d.amountCents + d.feeCoveredCents, 0);
  const name = `${donor.firstName} ${donor.lastName}`.trim() || donor.email;
  const address = [donor.addressLine1, [donor.city, donor.region, donor.postalCode].filter(Boolean).join(", "), donor.country].filter(Boolean).join(" · ");

  return (
    <>
      <PageHeader
        back={{ href: "/staff/donors", label: "Donors" }}
        title={<span className="flex items-center gap-3"><Avatar name={name} size={40} />{name}</span>}
        description={`${donor.email}${donor.phone ? ` · ${donor.phone}` : ""}`}
      />
      <Flash ok={param(sp, "ok")} error={param(sp, "error")} />
      <div className="grid gap-4 md:grid-cols-3">
        <Stat label="Lifetime giving" icon="heart" value={money(lifetime)} sub={`${done.length} completed gifts`} />
        <Stat label="First gift" icon="calendar" value={date(done.at(-1)?.receivedAt)} sub={`Donor since ${date(donor.createdAt)}`} />
        <Stat label="Recurring" icon="repeat" value={donor.plans.filter((p) => p.status === "ACTIVE").length} sub="Active plans" />
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-[1.6fr_1fr]">
        <div className="space-y-6">
          <section className="table-wrap">
            <h2 className="px-5 pt-5 text-[15px] font-semibold">Giving history</h2>
            <div className="table-scroll mt-3">
              <table className="table">
                <tbody>
                  {donor.donations.map((d) => (
                    <tr key={d.id}>
                      <td><Link href={`/staff/donations/${d.reference}`} className="font-mono text-[12px] text-brand-700 hover:underline">{d.reference}</Link></td>
                      <td>{d.organization.name}<p className="text-[12px] text-ink-muted">{d.designation.name}</p></td>
                      <td className="whitespace-nowrap">{date(d.receivedAt)}</td>
                      <td className="num text-right font-medium">{money(d.amountCents + d.feeCoveredCents, { cents: true })}</td>
                      <td><StatusBadge status={d.status} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
          {donor.plans.length > 0 && (
            <section className="card card-pad">
              <h2 className="text-[15px] font-semibold">Recurring plans</h2>
              <ul className="mt-3 divide-y divide-line text-[13px]">
                {donor.plans.map((p) => (
                  <li key={p.id} className="flex items-center justify-between gap-3 py-2.5">
                    <span>{p.organization.name}</span>
                    <span className="num">{money(p.amountCents)} {FREQUENCY_UNIT[p.frequency]}</span>
                    <StatusBadge status={p.status} />
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
        <div className="space-y-6">
          <section className="card card-pad text-[13px]">
            <h2 className="text-[15px] font-semibold">Profile</h2>
            <dl className="mt-3 space-y-2">
              <div><dt className="text-ink-muted">Address</dt><dd>{address || "—"}</dd></div>
              <div><dt className="text-ink-muted">Preferences</dt><dd className="mt-1 flex flex-wrap gap-1.5">
                <Badge tone={donor.emailUpdates ? "green" : "gray"}>Email {donor.emailUpdates ? "on" : "off"}</Badge>
                <Badge tone={donor.smsUpdates ? "green" : "gray"}>SMS {donor.smsUpdates ? "on" : "off"}</Badge>
                {donor.paperReceipts && <Badge tone="blue">Paper receipts</Badge>}
              </dd></div>
              <div><dt className="text-ink-muted">Follows</dt><dd>{donor.follows.map((f) => f.organization.name).join(", ") || "—"}</dd></div>
              <div><dt className="text-ink-muted">Last portal sign-in</dt><dd>{dateTime(donor.lastSignInAt)}</dd></div>
              {donor.signups.length > 0 && <div><dt className="text-ink-muted">Volunteering</dt><dd>{donor.signups.map((s) => s.shift.title).join(", ")}</dd></div>}
            </dl>
          </section>
          <section className="card card-pad">
            <h2 className="text-[15px] font-semibold">Notes</h2>
            <form action={addDonorNoteAction} className="mt-3 space-y-2">
              <input type="hidden" name="donorId" value={donor.id} />
              <textarea name="body" rows={3} className="input" placeholder="Add a note for your team" required />
              <button className="btn-secondary btn-sm">Add note</button>
            </form>
            <ul className="mt-4 space-y-3">
              {donor.notes.map((n) => (
                <li key={n.id} className="rounded-lg bg-canvas p-3 text-[13px]">
                  <p>{n.body}</p>
                  <p className="mt-1 text-[12px] text-ink-muted">{n.staff.name} · {dateTime(n.createdAt)}</p>
                </li>
              ))}
            </ul>
          </section>
        </div>
      </div>
    </>
  );
}
