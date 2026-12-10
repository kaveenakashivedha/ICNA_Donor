import Link from "next/link";
import type { Metadata } from "next";
import type { Prisma } from "@prisma/client";
import { db } from "~/server/db";
import { FINANCE, requireStaff } from "~/server/auth";
import { Avatar, Empty, Icon, PageHeader, Pager } from "~/components/ui";
import { date, money } from "~/lib/format";
import { param, qs, type SearchParams } from "~/lib/form";

export const metadata: Metadata = { title: "Donors" };

const PAGE_SIZE = 25;

export default async function DonorsPage({ searchParams }: { searchParams: SearchParams }) {
  const staff = await requireStaff(FINANCE);
  const sp = await searchParams;
  const q = param(sp, "q")?.trim();
  const page = Math.max(1, Number(param(sp, "page")) || 1);
  const giftScope = staff.organizationId ? { organizationId: staff.organizationId } : {};
  const where: Prisma.DonorWhereInput = {
    mergedIntoId: null,
    ...(staff.organizationId ? { donations: { some: giftScope } } : {}),
    ...(q
      ? { OR: [{ email: { contains: q, mode: "insensitive" } }, { firstName: { contains: q, mode: "insensitive" } }, { lastName: { contains: q, mode: "insensitive" } }, { city: { contains: q, mode: "insensitive" } }] }
      : {}),
  };
  const [donors, count] = await Promise.all([
    db.donor.findMany({
      where,
      orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      include: {
        donations: { where: { status: "SUCCEEDED", ...giftScope }, select: { amountCents: true, feeCoveredCents: true, receivedAt: true } },
        plans: { where: { status: "ACTIVE", ...giftScope }, select: { id: true } },
      },
    }),
    db.donor.count({ where }),
  ]);

  return (
    <>
      <PageHeader
        title="Donors"
        description={staff.organization ? `People who have given to ${staff.organization.name}.` : "One record per donor across every organization."}
        actions={<Link href="/staff/reports/export?type=donors" className="btn-secondary"><Icon name="download" size={15} /> Export CSV</Link>}
      />
      <form action="/staff/donors" className="card mb-4 flex gap-3 p-4">
        <input name="q" defaultValue={q} className="input" placeholder="Search by name, email or city" aria-label="Search donors" />
        <button className="btn-secondary">Search</button>
      </form>
      <div className="table-wrap">
        {donors.length ? (
          <>
            <div className="table-scroll">
              <table className="table">
                <thead>
                  <tr>
                    <th>Donor</th>
                    <th>Location</th>
                    <th className="text-right">Gifts</th>
                    <th className="text-right">Lifetime</th>
                    <th>Last gift</th>
                    <th>Recurring</th>
                  </tr>
                </thead>
                <tbody>
                  {donors.map((d) => {
                    const lifetime = d.donations.reduce((s, g) => s + g.amountCents + g.feeCoveredCents, 0);
                    const last = d.donations.reduce<Date | null>((m, g) => (!m || g.receivedAt > m ? g.receivedAt : m), null);
                    const name = `${d.firstName} ${d.lastName}`.trim() || d.email;
                    return (
                      <tr key={d.id} className="hover:bg-canvas/70">
                        <td>
                          <Link href={`/staff/donors/${d.id}`} className="flex items-center gap-3">
                            <Avatar name={name} size={32} />
                            <span>
                              <span className="block font-medium hover:text-brand-700">{name}</span>
                              <span className="block text-[12px] text-ink-muted">{d.email}</span>
                            </span>
                          </Link>
                        </td>
                        <td className="text-ink-soft">{[d.city, d.region].filter(Boolean).join(", ") || "—"}</td>
                        <td className="num text-right">{d.donations.length}</td>
                        <td className="num text-right font-medium">{money(lifetime)}</td>
                        <td className="whitespace-nowrap">{date(last)}</td>
                        <td>{d.plans.length ? <span className="text-[13px] font-medium text-brand-700">{d.plans.length} active</span> : <span className="text-ink-faint">—</span>}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <Pager page={page} pages={Math.ceil(count / PAGE_SIZE)} hrefFor={(p) => `/staff/donors${qs({ q, page: p })}`} />
          </>
        ) : (
          <Empty icon="users" title="No donors found" />
        )}
      </div>
    </>
  );
}
