import Link from "next/link";
import type { Metadata } from "next";
import type { OutboxStatus } from "@prisma/client";
import { db } from "~/server/db";
import { ADMIN, requireStaff } from "~/server/auth";
import { processOutboxAction, retryEventAction } from "~/app/actions/staff";
import { TARGET_LABEL } from "~/server/outbox";
import { Flash, Icon, PageHeader, Pager, Stat, StatusBadge } from "~/components/ui";
import { dateTime } from "~/lib/format";
import { param, type SearchParams } from "~/lib/form";

export const metadata: Metadata = { title: "Integrations" };

const PER = 25;
const ENDPOINT: Record<string, string | undefined> = {
  EMAIL: process.env.SMTP_HOST,
  CRM: process.env.CRM_WEBHOOK_URL,
  DOCUMENTS: process.env.DOCUMENTS_WEBHOOK_URL,
  PAYMENTS: process.env.PAYMENTS_WEBHOOK_URL,
};

export default async function IntegrationsPage({ searchParams }: { searchParams: SearchParams }) {
  await requireStaff(ADMIN);
  const sp = await searchParams;
  const status = (["PENDING", "DELIVERED", "FAILED"] as const).find((s) => s === param(sp, "status")) as OutboxStatus | undefined;
  const page = Math.max(1, Number(param(sp, "page")) || 1);
  const where = status ? { status } : {};
  const [events, total, counts, byTarget] = await Promise.all([
    db.outboxEvent.findMany({ where, orderBy: { createdAt: "desc" }, skip: (page - 1) * PER, take: PER }),
    db.outboxEvent.count({ where }),
    db.outboxEvent.groupBy({ by: ["status"], _count: true }),
    db.outboxEvent.groupBy({ by: ["target", "status"], _count: true }),
  ]);
  const count = (s: string) => counts.find((c) => c.status === s)?._count ?? 0;
  const href = (p: number, s = status) => `/staff/integrations?${new URLSearchParams({ ...(s ? { status: s } : {}), ...(p > 1 ? { page: String(p) } : {}) })}`;

  return (
    <>
      <PageHeader
        title="Integrations"
        description="Gifts, refunds and profile changes are written to an outbox in the same transaction, then delivered to email, CRM, document and payment systems with automatic retries."
        actions={<form action={processOutboxAction}><button className="btn-primary"><Icon name="refresh" size={15} /> Run worker now</button></form>}
      />
      <Flash ok={param(sp, "ok")} error={param(sp, "error")} />
      <div className="grid gap-4 md:grid-cols-3">
        <Stat label="Waiting" icon="clock" value={count("PENDING")} href={href(1, "PENDING")} linkLabel="View queue" />
        <Stat label="Delivered" icon="checkCircle" tone="green" value={count("DELIVERED")} />
        <Stat label="Failed after retries" icon="alert" tone={count("FAILED") ? "amber" : "white"} value={count("FAILED")} href={href(1, "FAILED")} linkLabel="Review failures" />
      </div>
      <div className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {Object.entries(TARGET_LABEL).map(([key, label]) => {
          const n = (s: string) => byTarget.find((b) => b.target === key && b.status === s)?._count ?? 0;
          return (
            <div key={key} className="card card-pad">
              <div className="flex items-center justify-between">
                <p className="font-medium">{label}</p>
                <span className={`inline-flex items-center gap-1.5 text-[12px] ${ENDPOINT[key] ? "text-brand-700" : "text-ink-muted"}`}>
                  <span className={`h-2 w-2 rounded-full ${ENDPOINT[key] ? "bg-accent" : "bg-ink-faint"}`} />
                  {ENDPOINT[key] ? "Connected" : "Simulated"}
                </span>
              </div>
              <p className="num mt-3 text-[13px] text-ink-muted">{n("DELIVERED")} delivered · {n("PENDING")} waiting · {n("FAILED")} failed</p>
            </div>
          );
        })}
      </div>
      <nav className="mb-3 mt-8 flex flex-wrap gap-1" aria-label="Filter events">
        {[undefined, "PENDING", "FAILED", "DELIVERED"].map((s) => (
          <Link key={s ?? "all"} href={href(1, s as OutboxStatus | undefined)} aria-current={status === s ? "page" : undefined} className={`btn btn-sm ${status === s ? "bg-brand-700 text-white" : "btn-secondary"}`}>
            {s ? s.charAt(0) + s.slice(1).toLowerCase() : "All events"}
          </Link>
        ))}
      </nav>
      <div className="table-wrap">
        <div className="table-scroll">
          <table className="table">
            <thead><tr><th>Event</th><th>Destination</th><th>Record</th><th className="text-right">Attempts</th><th>Created</th><th>Status</th><th /></tr></thead>
            <tbody>
              {events.map((e) => (
                <tr key={e.id}>
                  <td className="font-mono text-[12px]">{e.type}{e.lastError && <p className="mt-0.5 max-w-[320px] truncate font-sans text-[12px] text-red-700" title={e.lastError}>{e.lastError}</p>}</td>
                  <td>{TARGET_LABEL[e.target as keyof typeof TARGET_LABEL] ?? e.target}</td>
                  <td className="text-[12px] text-ink-muted">{e.aggregate} {e.aggregateId}</td>
                  <td className="num text-right">{e.attempts}</td>
                  <td className="whitespace-nowrap text-[12px] text-ink-muted">{dateTime(e.createdAt)}</td>
                  <td><StatusBadge status={e.status} /></td>
                  <td className="text-right">
                    {e.status === "FAILED" && (
                      <form action={retryEventAction}><input type="hidden" name="eventId" value={e.id} /><button className="btn-secondary btn-sm">Retry</button></form>
                    )}
                  </td>
                </tr>
              ))}
              {!events.length && <tr><td colSpan={7} className="py-10 text-center text-ink-muted">No events.</td></tr>}
            </tbody>
          </table>
        </div>
        <Pager page={page} pages={Math.ceil(total / PER)} hrefFor={(p) => href(p)} />
      </div>
    </>
  );
}
