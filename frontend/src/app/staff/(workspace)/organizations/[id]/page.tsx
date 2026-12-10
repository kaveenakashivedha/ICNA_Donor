import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { db } from "~/server/db";
import { ADMIN, requireStaff } from "~/server/auth";
import { addDesignationAction, toggleDesignationAction } from "~/app/actions/staff";
import { OrganizationForm } from "~/components/staff-forms";
import { Badge, Field, Flash, OrgMark, PageHeader, StatusBadge } from "~/components/ui";
import { ROLE_LABEL } from "~/lib/format";
import { param, type SearchParams } from "~/lib/form";

export const metadata: Metadata = { title: "Organization" };

export default async function OrganizationPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SearchParams }) {
  await requireStaff(ADMIN);
  const sp = await searchParams;
  const id = Number((await params).id);
  const org = Number.isInteger(id)
    ? await db.organization.findUnique({
        where: { id },
        include: {
          designations: { orderBy: [{ isActive: "desc" }, { sortOrder: "asc" }], include: { _count: { select: { donations: true } } } },
          campaigns: { orderBy: { startsAt: "desc" }, take: 8 },
          staff: { orderBy: { name: "asc" } },
        },
      })
    : null;
  if (!org) notFound();

  return (
    <>
      <PageHeader back={{ href: "/staff/organizations", label: "Organizations" }} title={<span className="flex items-center gap-3"><OrgMark org={org} size={36} />{org.name}</span>} description={`Public page: /give?org=${org.slug}`} />
      <Flash ok={param(sp, "ok")} error={param(sp, "error")} />
      <div className="grid gap-6 xl:grid-cols-[1.3fr_1fr]">
        <OrganizationForm org={org} />
        <div className="space-y-6">
          <section className="card card-pad">
            <h2 className="text-[15px] font-semibold">Designations</h2>
            <p className="mt-1 text-[13px] text-ink-muted">Funds donors can direct their gift to. Retired designations stay on past gifts.</p>
            <ul className="mt-4 divide-y divide-line">
              {org.designations.map((d) => (
                <li key={d.id} className={`flex items-center gap-3 py-3 ${d.isActive ? "" : "opacity-60"}`}>
                  <div className="min-w-0 flex-1">
                    <p className="text-[13px] font-medium">{d.name} {!d.taxDeductible && <Badge tone="amber">Not tax-deductible</Badge>}</p>
                    <p className="text-[12px] text-ink-muted">{d.description ?? "—"} · {d._count.donations} gifts</p>
                  </div>
                  <form action={toggleDesignationAction}>
                    <input type="hidden" name="designationId" value={d.id} />
                    <button className="btn-secondary btn-sm">{d.isActive ? "Retire" : "Restore"}</button>
                  </form>
                </li>
              ))}
            </ul>
            <form action={addDesignationAction} className="mt-4 grid gap-3 border-t border-line pt-4">
              <input type="hidden" name="organizationId" value={org.id} />
              <Field label="New designation" name="name" required placeholder="e.g. Winter relief" />
              <Field label="Description" name="description" placeholder="Optional" />
              <label className="flex items-center gap-2 text-[13px]">
                <input type="checkbox" name="taxDeductible" defaultChecked className="h-4 w-4 accent-brand-700" /> Tax-deductible
              </label>
              <button className="btn-secondary w-fit">Add designation</button>
            </form>
          </section>
          <section className="card card-pad">
            <div className="flex items-center justify-between">
              <h2 className="text-[15px] font-semibold">Campaigns</h2>
              <Link href="/staff/campaigns/new" className="link text-[13px]">New campaign</Link>
            </div>
            <ul className="mt-3 divide-y divide-line text-[13px]">
              {org.campaigns.map((c) => (
                <li key={c.id} className="flex items-center justify-between gap-3 py-2.5">
                  <Link href={`/staff/campaigns/${c.id}`} className="truncate font-medium hover:text-brand-700">{c.title}</Link>
                  <StatusBadge status={c.status} />
                </li>
              ))}
              {!org.campaigns.length && <li className="py-2 text-ink-muted">No campaigns yet.</li>}
            </ul>
          </section>
          <section className="card card-pad">
            <div className="flex items-center justify-between">
              <h2 className="text-[15px] font-semibold">Staff with access</h2>
              <Link href="/staff/team" className="link text-[13px]">Manage</Link>
            </div>
            <ul className="mt-3 divide-y divide-line text-[13px]">
              {org.staff.map((s) => (
                <li key={s.id} className="flex justify-between gap-3 py-2.5">
                  <span>{s.name}<span className="block text-[12px] text-ink-muted">{s.email}</span></span>
                  <span className="text-[12px] text-ink-muted">{ROLE_LABEL[s.role]}</span>
                </li>
              ))}
              {!org.staff.length && <li className="py-2 text-ink-muted">Only platform-wide staff can manage this organization.</li>}
            </ul>
          </section>
        </div>
      </div>
    </>
  );
}
