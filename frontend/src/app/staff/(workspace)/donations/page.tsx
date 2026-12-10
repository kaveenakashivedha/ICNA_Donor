import Link from "next/link";
import type { Metadata } from "next";
import type { DonationStatus, Prisma } from "@prisma/client";
import { db } from "~/server/db";
import { FINANCE, orgScope, requireStaff } from "~/server/auth";
import { Empty, Icon, PageHeader, Pager, StatusBadge, STATUS_LABEL } from "~/components/ui";
import { METHOD_LABEL, date, money } from "~/lib/format";
import { param, qs, type SearchParams } from "~/lib/form";

export const metadata: Metadata = { title: "Donations" };

const PAGE_SIZE = 25;
const STATUSES: DonationStatus[] = ["SUCCEEDED", "PENDING_REVIEW", "FAILED", "REFUNDED", "REJECTED"];

export default async function StaffDonationsPage({ searchParams }: { searchParams: SearchParams }) {
  const staff = await requireStaff(FINANCE);
  const sp = await searchParams;
  const q = param(sp, "q")?.trim();
  const status = param(sp, "status") as DonationStatus | undefined;
  const org = staff.organizationId ?? (Number(param(sp, "org")) || undefined);
  const source = param(sp, "source");
  const page = Math.max(1, Number(param(sp, "page")) || 1);

  const where: Prisma.DonationWhereInput = {
    ...orgScope(staff),
    ...(org ? { organizationId: org } : {}),
    ...(status && STATUSES.includes(status) ? { status } : {}),
    ...(source === "ONLINE" || source === "OFFLINE" || source === "RECURRING" ? { source } : {}),
    ...(q
      ? {
          OR: [
            { reference: { contains: q, mode: "insensitive" } },
            { donor: { email: { contains: q, mode: "insensitive" } } },
            { donor: { lastName: { contains: q, mode: "insensitive" } } },
            { donor: { firstName: { contains: q, mode: "insensitive" } } },
          ],
        }
      : {}),
  };
  const [rows, count, sum, orgs] = await Promise.all([
    db.donation.findMany({ where, orderBy: { receivedAt: "desc" }, skip: (page - 1) * PAGE_SIZE, take: PAGE_SIZE, include: { donor: true, organization: true, designation: true, receipt: true } }),
    db.donation.count({ where }),
    db.donation.aggregate({ where: { ...where, status: "SUCCEEDED" }, _sum: { amountCents: true, feeCoveredCents: true } }),
    staff.organizationId ? [] : db.organization.findMany({ orderBy: { name: "asc" } }),
  ]);
  const filters = { q, status, org: staff.organizationId ? undefined : org, source };

  return (
    <>
      <PageHeader
        title="Donations"
        description="Every gift across online, recurring and offline channels."
        actions={
          <>
            <Link href={`/staff/reports/export${qs({ type: "donations", ...filters })}`} className="btn-secondary">
              <Icon name="download" size={15} /> Export CSV
            </Link>
            <Link href="/staff/donations/new" className="btn-primary">
              <Icon name="plus" size={15} /> Record offline gift
            </Link>
          </>
        }
      />
      <form action="/staff/donations" className="card mb-4 grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-[1.4fr_1fr_1fr_1fr_auto]">
        <div>
          <label htmlFor="q" className="label">Search</label>
          <input id="q" name="q" defaultValue={q} placeholder="Reference, donor name or email" className="input" />
        </div>
        <div>
          <label htmlFor="status" className="label">Status</label>
          <select id="status" name="status" defaultValue={status ?? ""} className="input">
            <option value="">Any status</option>
            {STATUSES.map((s) => (
              <option key={s} value={s}>{STATUS_LABEL[s]}</option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="source" className="label">Channel</label>
          <select id="source" name="source" defaultValue={source ?? ""} className="input">
            <option value="">All channels</option>
            <option value="ONLINE">Online</option>
            <option value="RECURRING">Recurring</option>
            <option value="OFFLINE">Offline</option>
          </select>
        </div>
        {orgs.length > 0 ? (
          <div>
            <label htmlFor="org" className="label">Organization</label>
            <select id="org" name="org" defaultValue={org ?? ""} className="input">
              <option value="">All organizations</option>
              {orgs.map((o) => (
                <option key={o.id} value={o.id}>{o.name}</option>
              ))}
            </select>
          </div>
        ) : (
          <div />
        )}
        <div className="flex items-end gap-2">
          <button type="submit" className="btn-secondary">Filter</button>
          <Link href="/staff/donations" className="btn-ghost">Reset</Link>
        </div>
      </form>

      <div className="table-wrap">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3 text-[13px] text-ink-muted">
          <span>{count.toLocaleString("en-US")} records</span>
          <span className="num">Completed total <span className="font-semibold text-ink">{money((sum._sum.amountCents ?? 0) + (sum._sum.feeCoveredCents ?? 0), { cents: true })}</span></span>
        </div>
        {rows.length ? (
          <>
            <div className="table-scroll">
              <table className="table">
                <thead>
                  <tr>
                    <th>Reference</th>
                    <th>Donor</th>
                    <th>Organization</th>
                    <th>Method</th>
                    <th>Received</th>
                    <th className="text-right">Amount</th>
                    <th>Status</th>
                    <th>Receipt</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((d) => (
                    <tr key={d.id} className="hover:bg-canvas/70">
                      <td><Link href={`/staff/donations/${d.reference}`} className="font-mono text-[12px] font-medium text-brand-700 hover:underline">{d.reference}</Link></td>
                      <td>
                        <Link href={`/staff/donors/${d.donorId}`} className="font-medium hover:text-brand-700">{d.donor.firstName} {d.donor.lastName}</Link>
                        <p className="text-[12px] text-ink-muted">{d.donor.email}</p>
                      </td>
                      <td>
                        <p>{d.organization.name}</p>
                        <p className="text-[12px] text-ink-muted">{d.designation.name}</p>
                      </td>
                      <td className="whitespace-nowrap text-ink-soft">{d.cardLast4 ? `${d.cardBrand} ${d.cardLast4}` : METHOD_LABEL[d.method]}<p className="text-[11px] text-ink-muted">{d.source.toLowerCase()}</p></td>
                      <td className="whitespace-nowrap">{date(d.receivedAt)}</td>
                      <td className="num whitespace-nowrap text-right font-medium">{money(d.amountCents + d.feeCoveredCents, { cents: true })}</td>
                      <td><StatusBadge status={d.status} /></td>
                      <td className="font-mono text-[11px] text-ink-muted">{d.receipt ? d.receipt.number : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pager page={page} pages={Math.ceil(count / PAGE_SIZE)} hrefFor={(p) => `/staff/donations${qs({ ...filters, page: p })}`} />
          </>
        ) : (
          <Empty icon="card" title="No donations match">Try a different filter.</Empty>
        )}
      </div>
    </>
  );
}
