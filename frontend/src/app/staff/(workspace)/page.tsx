import type { Metadata } from "next";
import Link from "next/link";
import { Flash, Icon, PageHeader } from "~/components/ui";
import { hasRole, requireStaff } from "~/lib/auth";
import { param, type SearchParams } from "~/lib/form";
import { WORKSPACES } from "~/lib/workspaces";

export const metadata: Metadata = { title: "Staff overview" };

export default async function StaffOverview({ searchParams }: { searchParams: SearchParams }) {
  const staff = await requireStaff();
  const sp = await searchParams;
  const workspaces = WORKSPACES.filter((w) => hasRole(staff, w.roles));

  return (
    <>
      <PageHeader title={`Welcome back, ${staff.firstName || staff.name}`} description="Choose a workspace to get started." />
      <Flash error={param(sp, "error")} />
      {!workspaces.length && <p className="card card-pad text-ink-muted">No workspaces are assigned to you yet. Ask a portal administrator for access.</p>}
      <div className="space-y-8">
        {workspaces.map((w) => (
          <section key={w.title}>
            <h2 className="text-[15px] font-semibold">{w.title}</h2>
            <ul className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {w.items.map((item) => (
                <li key={item.href}>
                  <Link href={item.href} className="card flex items-center gap-3 p-4 hover:bg-canvas">
                    <span className="grid h-9 w-9 place-items-center rounded-lg bg-brand-50 text-brand-700"><Icon name={item.icon} size={18} /></span>
                    <span className="font-medium">{item.label}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </>
  );
}
