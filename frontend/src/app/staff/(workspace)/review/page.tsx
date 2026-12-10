import Link from "next/link";
import type { Metadata } from "next";
import { db } from "~/server/db";
import { FINANCE, orgScope, requireStaff } from "~/server/auth";
import { reviewAction } from "~/app/actions/staff";
import { Badge, Empty, Flash, Icon, PageHeader } from "~/components/ui";
import { METHOD_LABEL, date, dateTime, money } from "~/lib/format";
import { param, type SearchParams } from "~/lib/form";

export const metadata: Metadata = { title: "Review queue" };

export default async function ReviewPage({ searchParams }: { searchParams: SearchParams }) {
  const staff = await requireStaff(FINANCE);
  const sp = await searchParams;
  const pending = await db.donation.findMany({
    where: { ...orgScope(staff), status: "PENDING_REVIEW" },
    orderBy: { receivedAt: "asc" },
    include: { donor: true, organization: true, designation: true, campaign: true, submittedBy: true },
  });
  const recent = await db.donation.findMany({
    where: { ...orgScope(staff), source: "OFFLINE", reviewedAt: { not: null } },
    orderBy: { reviewedAt: "desc" },
    take: 8,
    include: { donor: true, reviewedBy: true },
  });

  return (
    <>
      <PageHeader
        title="Review queue"
        description="Offline gifts wait here until a finance administrator other than the one who entered them approves them."
        actions={<Link href="/staff/donations/new" className="btn-primary"><Icon name="plus" size={15} /> Record offline gift</Link>}
      />
      <Flash ok={param(sp, "ok")} error={param(sp, "error")} />
      {pending.length ? (
        <div className="space-y-3">
          {pending.map((d) => {
            const own = d.submittedById === staff.id;
            return (
              <article key={d.id} className="card p-5">
                <div className="flex flex-wrap items-start gap-4">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link href={`/staff/donations/${d.reference}`} className="font-mono text-[13px] font-semibold text-brand-700 hover:underline">{d.reference}</Link>
                      <Badge tone="amber">{METHOD_LABEL[d.method]}{d.checkNumber ? ` #${d.checkNumber}` : ""}</Badge>
                      {own && <Badge tone="gray">You submitted this</Badge>}
                    </div>
                    <p className="mt-1 font-medium">{d.donor.firstName} {d.donor.lastName} <span className="font-normal text-ink-muted">· {d.donor.email}</span></p>
                    <p className="text-[13px] text-ink-muted">
                      {d.organization.name} · {d.designation.name}{d.campaign ? ` · ${d.campaign.title}` : ""} · received {date(d.receivedAt)}
                    </p>
                    <p className="text-[12px] text-ink-faint">Entered by {d.submittedBy?.name ?? "—"}{d.comment ? ` — “${d.comment}”` : ""}</p>
                  </div>
                  <p className="num text-[22px] font-bold">{money(d.amountCents, { cents: true })}</p>
                </div>
                <form action={reviewAction} className="mt-4 flex flex-col gap-2 border-t border-line pt-4 sm:flex-row">
                  <input type="hidden" name="donationId" value={d.id} />
                  <input name="note" className="input sm:flex-1" placeholder="Review note (required to reject)" />
                  <div className="flex gap-2">
                    <button name="decision" value="approve" disabled={own} className="btn-primary" title={own ? "Another finance administrator must approve" : undefined}>Approve</button>
                    <button name="decision" value="reject" className="btn-danger">Reject</button>
                  </div>
                </form>
              </article>
            );
          })}
        </div>
      ) : (
        <div className="card"><Empty icon="checkCircle" title="Nothing waiting for review">New offline gifts will show up here.</Empty></div>
      )}

      {recent.length > 0 && (
        <section className="mt-8">
          <h2 className="mb-3 text-[15px] font-semibold">Recently reviewed</h2>
          <div className="table-wrap">
            <table className="table">
              <tbody>
                {recent.map((d) => (
                  <tr key={d.id}>
                    <td><Link href={`/staff/donations/${d.reference}`} className="font-mono text-[12px] text-brand-700">{d.reference}</Link></td>
                    <td>{d.donor.firstName} {d.donor.lastName}</td>
                    <td className="num text-right">{money(d.amountCents, { cents: true })}</td>
                    <td>{d.status === "SUCCEEDED" ? <Badge tone="green">Approved</Badge> : <Badge tone="red">Rejected</Badge>}</td>
                    <td className="text-ink-muted">{d.reviewedBy?.name} · {dateTime(d.reviewedAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </>
  );
}
