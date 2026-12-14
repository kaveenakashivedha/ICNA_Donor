import type { Metadata } from "next";
import Link from "next/link";
import { resetTemplateAction } from "~/actions/messages";
import { TemplateForm } from "~/components/template-form";
import { Flash, PageHeader } from "~/components/ui";
import { apiGet } from "~/lib/api";
import { ADMIN, accessToken, requireStaff } from "~/lib/auth";
import { param, type SearchParams } from "~/lib/form";
import { dateTime } from "~/lib/format";
import type { Template } from "~/lib/messages";

export const metadata: Metadata = { title: "Email wording" };

export default async function TemplatesPage({ searchParams }: { searchParams: SearchParams }) {
  await requireStaff(ADMIN);
  const sp = await searchParams;
  const { results } = await apiGet<{ results: Template[] }>("/api/v1/communications/templates/", await accessToken());
  const current = results.find((t) => t.key === param(sp, "key")) ?? results[0]!;

  return (
    <>
      <PageHeader title="Email wording" description="Every email the portal sends. Changes apply to new emails." actions={<Link href="/staff/messages" className="btn-secondary">Email delivery</Link>} />
      <Flash ok={param(sp, "ok")} error={param(sp, "error")} />
      <div className="grid items-start gap-6 lg:grid-cols-[260px_1fr]">
        <nav className="card p-2" aria-label="Emails">
          {results.map((t) => (
            <Link key={t.key} href={`/staff/templates?key=${t.key}`} aria-current={t.key === current.key ? "page" : undefined} className="block rounded-lg px-3 py-2 text-[13px] hover:bg-mist aria-[current=page]:bg-brand-50 aria-[current=page]:font-medium aria-[current=page]:text-brand-800">
              {t.name}{t.changed && <span className="block text-[12px] font-normal text-ink-muted">Changed</span>}
            </Link>
          ))}
        </nav>
        <div className="min-w-0 space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 className="text-[17px] font-semibold">{current.name}</h2>
              <p className="text-[13px] text-ink-muted">{current.description}{current.changed && ` Last changed ${dateTime(current.updated_at)}.`}</p>
            </div>
            {current.changed && <form action={resetTemplateAction}><input type="hidden" name="key" value={current.key} /><button className="btn-ghost btn-sm">Use the standard wording</button></form>}
          </div>
          <TemplateForm key={`${current.key}-${current.updated_at}`} template={current} />
        </div>
      </div>
    </>
  );
}
