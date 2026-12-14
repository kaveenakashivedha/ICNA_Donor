import type { Metadata } from "next";
import Link from "next/link";
import { DonationTable } from "~/components/donation-table";
import { Empty, Icon, PageHeader, Pager, Progress, Stat } from "~/components/ui";
import { apiGet } from "~/lib/api";
import { accessToken, requireDonor } from "~/lib/auth";
import { param, qs, type SearchParams } from "~/lib/form";
import { money, plural } from "~/lib/format";
import type { Donation, GivingSummary } from "~/lib/giving";

export const metadata: Metadata = { title: "My donations" };

const PAGE_SIZE = 50; // Matches PAGE_SIZE in Django

export default async function DonationsPage({ searchParams }: { searchParams: SearchParams }) {
  await requireDonor();
  const sp = await searchParams;
  const requested = param(sp, "year") ?? "";
  const year = /^(19|20|21)\d\d$/.test(requested) ? Number(requested) : undefined;
  const page = Math.max(1, Math.floor(Number(param(sp, "page"))) || 1);
  const token = await accessToken();
  const [donations, summary] = await Promise.all([
    apiGet<{ count: number; results: Donation[] }>(`/api/v1/donations/${qs({ year, page })}`, token),
    apiGet<GivingSummary>(`/api/v1/donations/summary/${qs({ year })}`, token),
  ]);
  const give = <Link href="/portal/give" className="btn-primary"><Icon name="heart" size={16} /> Give now</Link>;
  const pills = [{ label: "All years", value: undefined }, ...summary.by_year.map((y) => ({ label: String(y.year), value: y.year }))];

  return (
    <>
      <PageHeader title="My donations" description="A clear record of your gifts." actions={give} />
      <nav aria-label="Year" className="mb-4 flex flex-wrap gap-2">
        {pills.map((p) => (
          <Link key={p.label} href={`/portal/donations${qs({ year: p.value })}`} aria-current={p.value === year ? "page" : undefined} className={`rounded-full border px-3.5 py-1.5 text-[13px] font-medium ${p.value === year ? "border-ink bg-ink text-white" : "border-line bg-white hover:bg-mist"}`}>{p.label}</Link>
        ))}
      </nav>
      <div className="grid gap-4 sm:grid-cols-3">
        <Stat label={year ? `Giving in ${year}` : "All-time giving"} icon="heart" value={money(summary.total_cents)} sub={plural(summary.gifts, "gift")} />
        <Stat label="Organizations" icon="building" value={summary.by_organization.filter((o) => o.donate_to).length} sub="supported" />
        <Stat label="Average gift" icon="card" value={money(summary.average_cents)} />
      </div>
      <div className="mt-4 grid items-start gap-4 xl:grid-cols-[2fr_1fr]">
        <section className="table-wrap">
          {donations.results.length ? <DonationTable donations={donations.results} /> : <Empty icon="heart" title="No gifts yet" action={give}>Your donations will appear here.</Empty>}
        </section>
        {summary.by_organization.length > 0 && (
          <section className="card card-pad">
            <h2 className="text-[15px] font-semibold">Giving by organization</h2>
            <ul className="mt-4 space-y-4 text-[13px]">
              {summary.by_organization.map((o) => (
                <li key={o.donate_to}>
                  <p className="mb-1.5 flex justify-between"><span>{o.donate_to || "Not specified"}</span><span className="num font-medium">{money(o.total_cents)}</span></p>
                  <Progress value={o.total_cents} goal={summary.total_cents} />
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
      <Pager page={page} pages={Math.ceil(donations.count / PAGE_SIZE)} hrefFor={(p) => `/portal/donations${qs({ year, page: p })}`} />
    </>
  );
}
