import type { Metadata } from "next";
import { db } from "~/server/db";
import { ADMIN, requireStaff } from "~/server/auth";
import { inviteStaffAction, updateStaffAction } from "~/app/actions/staff";
import { Avatar, Badge, Field, Flash, PageHeader, Select } from "~/components/ui";
import { ROLE_LABEL, dateTime } from "~/lib/format";
import { param, type SearchParams } from "~/lib/form";

export const metadata: Metadata = { title: "Team & roles" };

const ROLE_HELP: Record<string, string> = {
  PORTAL_ADMIN: "Everything, including organizations, campaigns, team and integrations.",
  FINANCE_ADMIN: "Donations, offline gift review, refunds, receipts, reconciliation and reports.",
  VOLUNTEER_COORDINATOR: "Events, volunteer shifts, rosters and attendance.",
};

export default async function TeamPage({ searchParams }: { searchParams: SearchParams }) {
  const me = await requireStaff(ADMIN);
  const sp = await searchParams;
  const [team, orgs] = await Promise.all([
    db.staffUser.findMany({ include: { organization: true }, orderBy: [{ isActive: "desc" }, { name: "asc" }] }),
    db.organization.findMany({ orderBy: { name: "asc" } }),
  ]);
  const roleOptions = Object.entries(ROLE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>);
  const orgOptions = [<option key="all" value="">All organizations</option>, ...orgs.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)];

  return (
    <>
      <PageHeader title="Team & roles" description="Role-based access: each person sees only the tools for their job, limited to one organization or the whole platform." />
      <Flash ok={param(sp, "ok")} error={param(sp, "error")} />
      <div className="grid gap-6 xl:grid-cols-[1.6fr_1fr]">
        <section className="table-wrap">
          <div className="table-scroll">
            <table className="table">
              <thead><tr><th>Person</th><th>Role & scope</th><th>Last sign-in</th><th /></tr></thead>
              <tbody>
                {team.map((s) => (
                  <tr key={s.id} className={s.isActive ? undefined : "opacity-60"}>
                    <td>
                      <div className="flex items-center gap-3">
                        <Avatar name={s.name} size={32} />
                        <div><p className="font-medium">{s.name} {s.id === me.id && <Badge tone="gray">You</Badge>} {!s.isActive && <Badge tone="red">Deactivated</Badge>}</p><p className="text-[12px] text-ink-muted">{s.email}</p></div>
                      </div>
                    </td>
                    <td className="min-w-[280px]">
                      {s.id === me.id ? (
                        <p className="text-[13px]">{ROLE_LABEL[s.role]}<span className="block text-[12px] text-ink-muted">{s.organization?.name ?? "All organizations"}</span></p>
                      ) : (
                        <form id={`staff-${s.id}`} action={updateStaffAction} className="flex flex-wrap gap-2">
                          <input type="hidden" name="staffId" value={s.id} />
                          <select name="role" defaultValue={s.role} aria-label={`Role for ${s.name}`} className="input h-9 w-auto py-0 text-[13px]">{roleOptions}</select>
                          <select name="organizationId" defaultValue={s.organizationId ?? ""} aria-label={`Organization for ${s.name}`} className="input h-9 w-auto py-0 text-[13px]">{orgOptions}</select>
                        </form>
                      )}
                    </td>
                    <td className="whitespace-nowrap text-[12px] text-ink-muted">{s.lastLoginAt ? dateTime(s.lastLoginAt) : "Never"}</td>
                    <td className="text-right">
                      {s.id !== me.id && (
                        <div className="flex justify-end gap-1">
                          <button form={`staff-${s.id}`} className="btn-secondary btn-sm">Save</button>
                          <button form={`staff-${s.id}`} name="intent" value="toggle" className="btn-ghost btn-sm">{s.isActive ? "Deactivate" : "Reactivate"}</button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
        <div className="space-y-6">
          <section className="card card-pad">
            <h2 className="text-[15px] font-semibold">Invite a team member</h2>
            <form action={inviteStaffAction} className="mt-4 space-y-3">
              <Field label="Full name" name="name" required />
              <Field label="Work email" name="email" type="email" required />
              <Select label="Role" name="role" defaultValue="FINANCE_ADMIN">{roleOptions}</Select>
              <Select label="Organization" name="organizationId" defaultValue="">{orgOptions}</Select>
              <button className="btn-primary">Send invite</button>
              <p className="hint">They receive a temporary password by email.</p>
            </form>
          </section>
          <section className="card card-pad">
            <h2 className="text-[15px] font-semibold">What each role can do</h2>
            <dl className="mt-3 space-y-3 text-[13px]">
              {Object.entries(ROLE_HELP).map(([k, v]) => (
                <div key={k}><dt className="font-medium">{ROLE_LABEL[k]}</dt><dd className="text-ink-muted">{v}</dd></div>
              ))}
            </dl>
          </section>
        </div>
      </div>
    </>
  );
}
