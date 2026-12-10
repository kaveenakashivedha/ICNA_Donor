import type { Metadata } from "next";
import { db } from "~/server/db";
import { ADMIN, requireStaff } from "~/server/auth";
import { Field, PageHeader, Pager } from "~/components/ui";
import { dateTime } from "~/lib/format";
import { param, type SearchParams } from "~/lib/form";

export const metadata: Metadata = { title: "Audit log" };

const PER = 40;

export default async function AuditPage({ searchParams }: { searchParams: SearchParams }) {
  await requireStaff(ADMIN);
  const sp = await searchParams;
  const q = (param(sp, "q") ?? "").trim();
  const page = Math.max(1, Number(param(sp, "page")) || 1);
  const where = q
    ? { OR: [{ actor: { contains: q, mode: "insensitive" as const } }, { action: { contains: q, mode: "insensitive" as const } }, { entity: { contains: q, mode: "insensitive" as const } }, { detail: { contains: q, mode: "insensitive" as const } }, { entityId: q }] }
    : {};
  const [rows, total] = await Promise.all([
    db.auditLog.findMany({ where, orderBy: { createdAt: "desc" }, skip: (page - 1) * PER, take: PER }),
    db.auditLog.count({ where }),
  ]);

  return (
    <>
      <PageHeader title="Audit log" description="Every staff action that changes money, donor records or access is recorded here and can't be edited." />
      <form className="mb-4 flex max-w-xl items-end gap-2">
        <Field label="Search" name="q" defaultValue={q} placeholder="Person, action, record or reference" className="flex-1" />
        <button className="btn-secondary">Search</button>
      </form>
      <div className="table-wrap">
        <div className="table-scroll">
          <table className="table">
            <thead><tr><th>When</th><th>Who</th><th>Action</th><th>Record</th><th>Detail</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className="whitespace-nowrap text-[12px] text-ink-muted">{dateTime(r.createdAt)}</td>
                  <td>{r.actor}</td>
                  <td className="font-medium">{r.action}</td>
                  <td className="text-[12px] text-ink-muted">{r.entity}{r.entityId ? ` ${r.entityId}` : ""}</td>
                  <td className="max-w-[360px] truncate text-ink-soft" title={r.detail ?? undefined}>{r.detail ?? "—"}</td>
                </tr>
              ))}
              {!rows.length && <tr><td colSpan={5} className="py-10 text-center text-ink-muted">No matching entries.</td></tr>}
            </tbody>
          </table>
        </div>
        <Pager page={page} pages={Math.ceil(total / PER)} hrefFor={(p) => `/staff/audit?${new URLSearchParams({ ...(q ? { q } : {}), page: String(p) })}`} />
      </div>
    </>
  );
}
