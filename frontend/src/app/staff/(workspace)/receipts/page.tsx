import type { Metadata } from "next";
import Link from "next/link";
import { batchAction } from "~/actions/receipts";
import { KeepForm } from "~/components/keep-form";
import { RefreshWhileWaiting } from "~/components/refresh-while-waiting";
import { Badge, Empty, Flash, LabelBadge, PageHeader, Pager } from "~/components/ui";
import { apiGet } from "~/lib/api";
import { FINANCE, accessToken, requireStaff } from "~/lib/auth";
import { PAGE_SIZE, type Page } from "~/lib/finance";
import { param, qs, type SearchParams } from "~/lib/form";
import { date, dateTime, money, plural } from "~/lib/format";
import { RECEIPT_STATUS, type Batch, type StaffReceipt, type WaitingGift } from "~/lib/receipts";

export const metadata: Metadata = { title: "Tax receipts" };

type Ledger = Page<StaffReceipt> & { correct_count: number; live: boolean; issuers: number };

export default async function StaffReceiptsPage({ searchParams }: { searchParams: SearchParams }) {
  await requireStaff(FINANCE);
  const sp = await searchParams;
  const thisYear = Number(new Date().toLocaleDateString("en-CA", { timeZone: "America/Toronto", year: "numeric" }));
  const years = [thisYear, thisYear - 1, thisYear - 2, thisYear - 3];
  const year = years.find((y) => y === Number(param(sp, "year"))) ?? thisYear;
  const view = (["correct", "all"] as const).find((v) => v === param(sp, "view")) ?? "waiting";
  const q = param(sp, "q") ?? "";
  const page = Math.max(1, Math.floor(Number(param(sp, "page"))) || 1);
  const token = await accessToken();
  const [waiting, ledger, batches] = await Promise.all([
    apiGet<Page<WaitingGift>>(`/api/v1/receipts/waiting/${qs({ year, page: view === "waiting" ? page : 1 })}`, token),
    apiGet<Ledger>(`/api/v1/receipts/ledger/${qs({ q: view === "all" ? q : "", status: view === "correct" ? "correct" : "", page: view === "waiting" ? 1 : page })}`, token),
    apiGet<{ results: Batch[] }>("/api/v1/receipts/batches/", token),
  ]);
  const running = batches.results.some((b) => b.status === "running");
  const tabs = [
    { view: "waiting", label: `Gifts without a receipt (${waiting.count})` },
    { view: "correct", label: `Receipts to correct (${ledger.correct_count})` },
    { view: "all", label: "All receipts" },
  ];
  const href = (next: Record<string, string | number>) => `/staff/receipts${qs({ view, year, q, ...next })}`;
  const count = view === "waiting" ? waiting.count : ledger.count;

  return (
    <>
      {running && <RefreshWhileWaiting />}
      <PageHeader
        title="Tax receipts"
        description="Issue receipts for approved, eligible giving. Reconcile payments first."
        actions={<Link href="/staff/receipts/issuers" className="btn-secondary">Receipt issuers</Link>}
      />
      <Flash ok={param(sp, "ok")} error={param(sp, "error")} />
      {!ledger.live && <p className="mb-5 rounded-lg border border-sun-100 bg-sun-50 px-4 py-3 text-[13px] text-sun-700"><b>Sample mode.</b> Every receipt is marked as a sample and is not valid for taxes, until ICNA approves the template.</p>}
      {!ledger.issuers && <p className="mb-5 rounded-lg border border-sun-100 bg-sun-50 px-4 py-3 text-[13px] text-sun-700">No charity is set up to issue receipts yet. <Link href="/staff/receipts/issuers" className="font-semibold underline">Add a receipt issuer</Link></p>}

      <nav aria-label="Receipts" className="mb-4 flex flex-wrap gap-2">
        {tabs.map((t) => <Link key={t.view} href={`/staff/receipts${qs({ view: t.view, year })}`} aria-current={t.view === view ? "page" : undefined} className={`rounded-full border px-3.5 py-1.5 text-[13px] font-medium ${t.view === view ? "border-ink bg-ink text-white" : "border-line bg-white hover:bg-mist"}`}>{t.label}</Link>)}
      </nav>

      {view === "waiting" && (
        <section className="card mb-4 flex flex-wrap items-end justify-between gap-4 p-4">
          <div className="flex flex-wrap gap-1" role="group" aria-label="Tax year">
            {years.map((y) => <Link key={y} href={`/staff/receipts${qs({ year: y })}`} aria-current={y === year ? "page" : undefined} className={`${y === year ? "btn-primary" : "btn-secondary"} btn-sm`}>{y}</Link>)}
          </div>
          {running ? <p className="text-[13px] text-ink-muted">Creating receipts. You can leave this page.</p> : waiting.count > 0 && (
            <KeepForm key={year} action={batchAction} button={`Create all ${year} receipts`}>
              <label className="flex items-center gap-2 text-[13px]"><input type="checkbox" required className="accent-brand-700" /> {year} payments are reconciled. Each donor gets one email.</label>
              <input type="hidden" name="year" value={year} />
            </KeepForm>
          )}
        </section>
      )}
      {view === "all" && (
        <form className="mb-4 flex gap-2">
          <input type="hidden" name="view" value="all" />
          <input name="q" defaultValue={q} placeholder="Receipt number, donor name or email" aria-label="Search receipts" className="input max-w-sm" />
          <button className="btn-secondary">Search</button>
        </form>
      )}

      <section className="table-wrap">
        {view === "waiting" ? (
          waiting.results.length ? (
            <div className="table-scroll">
              <table className="table">
                <thead><tr><th>Gift date</th><th>Donor</th><th>Gift</th><th className="text-right">Eligible</th><th>Ready?</th><th /></tr></thead>
                <tbody>
                  {waiting.results.map((g) => (
                    <tr key={g.id}>
                      <td className="whitespace-nowrap text-ink-muted">{date(g.date)}</td>
                      <td><p className="font-medium">{g.donor_name || g.donor_email}</p><p className="text-[12px] text-ink-muted">{g.donor_email}</p></td>
                      <td>{[g.donate_to, g.donation_type].filter(Boolean).join(" · ") || "General giving"}</td>
                      <td className="num text-right font-medium">{money(g.eligible_cents, { cents: true })}</td>
                      <td className="max-w-[240px]">{g.problem ? <span className="text-[13px] text-sun-700">{g.problem}</span> : <Badge tone="green">Ready</Badge>}</td>
                      <td className="text-right"><Link href={`/staff/receipts/gift/${g.id}`} className="btn-secondary btn-sm">Open</Link></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <Empty icon="checkCircle" title={`No ${year} gifts are waiting for a receipt`} />
        ) : ledger.results.length ? (
          <div className="table-scroll">
            <table className="table">
              <thead><tr><th>Receipt</th><th>Donor</th><th>Issued</th><th className="text-right">Amount</th><th>Status</th><th /></tr></thead>
              <tbody>
                {ledger.results.map((r) => (
                  <tr key={r.id}>
                    <td className="font-medium">{r.number}</td>
                    <td>{r.donor_name}<p className="text-[12px] text-ink-muted">{r.donor_email}</p></td>
                    <td className="whitespace-nowrap text-ink-muted">{date(r.issued_at)}</td>
                    <td className="num text-right">{money(r.amount_cents, { cents: true })}</td>
                    <td>
                      <LabelBadge labels={RECEIPT_STATUS} value={r.status} />
                      {r.needs_correction && <p className="mt-1 text-[12px] text-sun-700">{r.eligible_cents ? `Eligible amount is now ${money(r.eligible_cents, { cents: true })}` : "The gift is no longer eligible"}</p>}
                    </td>
                    <td className="text-right"><Link href={`/staff/receipts/${r.id}`} className="btn-secondary btn-sm">Open</Link></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <Empty icon="file" title={view === "correct" ? "Every receipt matches its gift" : "No receipts found"} />}
      </section>
      <Pager page={page} pages={Math.ceil(count / PAGE_SIZE)} hrefFor={(p) => href({ page: p })} />

      {batches.results.length > 0 && (
        <>
          <h2 className="mb-3 mt-8 text-[15px] font-semibold">Yearly runs</h2>
          <ul className="card divide-y divide-line text-[13px]">
            {batches.results.map((b) => (
              <li key={b.id} className="flex flex-wrap justify-between gap-2 px-4 py-3">
                <span><b>{b.tax_year}</b> · {dateTime(b.started_at)}</span>
                <span className="text-ink-muted">{b.status === "running" ? `Working: ${b.issued} of ${b.total}` : `${plural(b.issued, "receipt")} created${b.skipped ? `, ${plural(b.skipped, "gift")} still without one` : ""}`}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}
