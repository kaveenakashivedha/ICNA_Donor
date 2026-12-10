import Link from "next/link";
import type { Metadata } from "next";
import { db } from "~/server/db";
import { ADMIN, requireStaff } from "~/server/auth";
import { saveTemplateAction } from "~/app/actions/staff";
import { Empty, Field, Flash, PageHeader } from "~/components/ui";
import { dateTime } from "~/lib/format";
import { param, type SearchParams } from "~/lib/form";

export const metadata: Metadata = { title: "Message templates" };

export default async function TemplatesPage({ searchParams }: { searchParams: SearchParams }) {
  await requireStaff(ADMIN);
  const sp = await searchParams;
  const [templates, log] = await Promise.all([
    db.messageTemplate.findMany({ orderBy: { name: "asc" } }),
    db.messageLog.findMany({ orderBy: { createdAt: "desc" }, take: 12 }),
  ]);
  const current = templates.find((t) => t.key === param(sp, "key")) ?? templates[0];
  const vars = current ? [...new Set([...`${current.subject} ${current.body}`.matchAll(/\{\{\s*(\w+)\s*\}\}/g)].map((m) => m[1]!))] : [];

  return (
    <>
      <PageHeader title="Message templates" description="Every email the platform sends. Use {{variables}} to insert donor and gift details." />
      <Flash ok={param(sp, "ok")} error={param(sp, "error")} />
      {current ? (
        <div className="grid gap-6 lg:grid-cols-[260px_1fr]">
          <nav className="card p-2" aria-label="Templates">
            {templates.map((t) => (
              <Link key={t.key} href={`/staff/templates?key=${t.key}`} aria-current={t.key === current.key ? "page" : undefined} className="block rounded-lg px-3 py-2 text-[13px] hover:bg-mist aria-[current=page]:bg-brand-50 aria-[current=page]:font-medium aria-[current=page]:text-brand-800">
                {t.name}
                <span className="block font-mono text-[11px] text-ink-muted">{t.key}</span>
              </Link>
            ))}
          </nav>
          <div className="space-y-6">
            <form action={saveTemplateAction} className="card card-pad space-y-4">
              <input type="hidden" name="templateId" value={current.id} />
              <div className="flex items-baseline justify-between gap-3">
                <h2 className="text-[15px] font-semibold">{current.name}</h2>
                <span className="text-[12px] text-ink-muted">Last edited {dateTime(current.updatedAt)}</span>
              </div>
              <Field label="Subject" name="subject" defaultValue={current.subject} required key={`s-${current.id}`} />
              <div>
                <label htmlFor="tpl-body" className="label">Body</label>
                <textarea key={`b-${current.id}`} id="tpl-body" name="body" rows={12} defaultValue={current.body} required className="input font-mono text-[13px] leading-6" />
              </div>
              {vars.length > 0 && (
                <p className="flex flex-wrap items-center gap-1.5 text-[12px] text-ink-muted">
                  Variables in use:
                  {vars.map((v) => <code key={v} className="rounded bg-mist px-1.5 py-0.5 font-mono text-ink-soft">{`{{${v}}}`}</code>)}
                </p>
              )}
              <button className="btn-primary">Save template</button>
            </form>
            <section className="table-wrap">
              <h2 className="px-5 pt-5 text-[15px] font-semibold">Recently sent</h2>
              <div className="table-scroll">
                <table className="table mt-3">
                  <thead><tr><th>To</th><th>Subject</th><th>Template</th><th>Sent</th></tr></thead>
                  <tbody>
                    {log.map((m) => (
                      <tr key={m.id}>
                        <td>{m.to}</td>
                        <td className="max-w-[280px] truncate">{m.subject}</td>
                        <td className="font-mono text-[12px] text-ink-muted">{m.templateKey}</td>
                        <td className="whitespace-nowrap text-[12px] text-ink-muted">{dateTime(m.createdAt)}{m.delivered ? "" : " · logged only"}</td>
                      </tr>
                    ))}
                    {!log.length && <tr><td colSpan={4} className="text-ink-muted">No messages sent yet.</td></tr>}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        </div>
      ) : (
        <Empty icon="mail" title="No templates">Run the seed to create the default message templates.</Empty>
      )}
    </>
  );
}
