import type { Metadata } from "next";
import Link from "next/link";
import { Badge, Empty, Icon, LabelBadge, PageHeader, Pager } from "~/components/ui";
import { apiGet } from "~/lib/api";
import { accessToken, requireDonor } from "~/lib/auth";
import { PAGE_SIZE, type Page } from "~/lib/finance";
import { param, qs, type SearchParams } from "~/lib/form";
import { date, money } from "~/lib/format";
import type { Profile } from "~/lib/profile";
import { RECEIPT_STATUS, type Receipt } from "~/lib/receipts";

export const metadata: Metadata = { title: "My receipts" };

export default async function ReceiptsPage({ searchParams }: { searchParams: SearchParams }) {
  await requireDonor();
  const page = Math.max(1, Math.floor(Number(param(await searchParams, "page"))) || 1);
  const token = await accessToken();
  const [receipts, profile] = await Promise.all([
    apiGet<Page<Receipt>>(`/api/v1/receipts/${qs({ page })}`, token),
    apiGet<Profile>("/api/v1/donor/profile/", token),
  ]);
  const complete = profile.first_name && profile.street && profile.city && profile.province && profile.postal_code;

  return (
    <>
      <PageHeader title="My receipts" description="Official tax receipts for your donations." />
      {!complete && (
        <p className="mb-5 rounded-lg border border-sun-100 bg-sun-50 px-4 py-3 text-[13px] text-sun-700">
          A tax receipt must show your name and address. <Link href="/portal/profile" className="font-semibold underline">Add them to your profile</Link>
        </p>
      )}
      <section className="table-wrap">
        {receipts.results.length ? (
          <div className="table-scroll">
            <table className="table">
              <thead><tr><th>Tax year</th><th>Receipt</th><th>Gift date</th><th className="text-right">Amount</th><th>Status</th><th /></tr></thead>
              <tbody>
                {receipts.results.map((r) => (
                  <tr key={r.id}>
                    <td className="num">{r.tax_year}</td>
                    <td><p className="font-medium">{r.number}</p><p className="text-[12px] text-ink-muted">{r.issuer}</p></td>
                    <td className="whitespace-nowrap">{date(r.donated_at)}<span className="block text-[12px] text-ink-muted">{r.donate_to || "General giving"}</span></td>
                    <td className="num text-right font-medium">{money(r.amount_cents, { cents: true })}</td>
                    <td>
                      {r.is_sample && r.status !== "void" ? <Badge tone="amber">Sample, not for taxes</Badge> : <LabelBadge labels={RECEIPT_STATUS} value={r.status} />}
                      {r.status === "void" && <p className="mt-1 text-[12px] text-ink-muted">{r.void_reason}</p>}
                    </td>
                    <td className="text-right">{r.status === "issued" && <a href={`/receipt/${r.id}`} className="btn-secondary btn-sm"><Icon name="download" size={14} /> Download</a>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <Empty icon="file" title="No receipts yet">Our finance team issues them after checking your donations. We will email you.</Empty>}
      </section>
      <Pager page={page} pages={Math.ceil(receipts.count / PAGE_SIZE)} hrefFor={(p) => `/portal/receipts${qs({ page: p })}`} />
    </>
  );
}
