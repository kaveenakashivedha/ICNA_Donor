import type { Metadata } from "next";
import Link from "next/link";
import { Empty, Flash, LabelBadge, PageHeader, Pager, Select } from "~/components/ui";
import { apiGet } from "~/lib/api";
import { ADMIN, accessToken, requireStaff } from "~/lib/auth";
import { PAGE_SIZE, type Page } from "~/lib/finance";
import { param, qs, type SearchParams } from "~/lib/form";
import { dateTime, plural } from "~/lib/format";
import { MESSAGE_STATUS, type Message } from "~/lib/messages";

export const metadata: Metadata = { title: "Email delivery" };

export default async function MessagesPage({ searchParams }: { searchParams: SearchParams }) {
  await requireStaff(ADMIN);
  const sp = await searchParams;
  const q = param(sp, "q") ?? "";
  const status = Object.keys(MESSAGE_STATUS).find((s) => s === param(sp, "status")) ?? "";
  const page = Math.max(1, Math.floor(Number(param(sp, "page"))) || 1);
  const messages = await apiGet<Page<Message> & { failed_count: number; connected: boolean }>(`/api/v1/communications/messages/${qs({ q, status, page })}`, await accessToken());

  return (
    <>
      <PageHeader title="Email delivery" description="Failed emails are tried again by themselves, up to five times." actions={<Link href="/staff/templates" className="btn-secondary">Email wording</Link>} />
      {!messages.connected && <p className="mb-5 rounded-lg border border-sun-100 bg-sun-50 px-4 py-3 text-[13px] text-sun-700"><b>Email is not connected.</b> Emails are written and saved here, but nobody receives them yet.</p>}
      {messages.failed_count > 0 && status !== "failed" && <Flash error={`${plural(messages.failed_count, "email")} could not be sent. Filter by Failed to see why.`} />}
      <form className="card mb-4 grid items-end gap-3 p-4 sm:grid-cols-[1.5fr_1fr_auto]">
        <div><label htmlFor="q" className="label">Recipient</label><input id="q" name="q" defaultValue={q} placeholder="Email address" className="input" /></div>
        <Select label="Status" name="status" defaultValue={status}><option value="">Any status</option>{Object.entries(MESSAGE_STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</Select>
        <button className="btn-secondary">Filter</button>
      </form>
      <section className="table-wrap">
        {messages.results.length ? (
          <div className="table-scroll">
            <table className="table">
              <thead><tr><th>Written</th><th>To</th><th>Subject</th><th>Status</th><th /></tr></thead>
              <tbody>
                {messages.results.map((m) => (
                  <tr key={m.id}>
                    <td className="whitespace-nowrap text-ink-muted">{dateTime(m.created_at)}</td>
                    <td>{m.recipient_name}<p className="text-[12px] text-ink-muted">{m.recipient_email}</p></td>
                    <td><p>{m.subject}</p><p className="text-[12px] text-ink-muted">{m.email}</p></td>
                    <td><LabelBadge labels={MESSAGE_STATUS} value={m.status} />{m.last_error && <p className="mt-1 max-w-[240px] text-[12px] text-ink-muted">{m.last_error}</p>}</td>
                    <td className="text-right"><Link href={`/staff/messages/${m.id}`} className="btn-secondary btn-sm">Open</Link></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <Empty icon="mail" title="No emails found" />}
      </section>
      <Pager page={page} pages={Math.ceil(messages.count / PAGE_SIZE)} hrefFor={(p) => `/staff/messages${qs({ q, status, page: p })}`} />
    </>
  );
}
