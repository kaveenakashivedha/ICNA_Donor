import type { Metadata } from "next";
import { updateUserAction } from "~/actions/team";
import { Avatar, Badge, Empty, Flash, PageHeader, Pager } from "~/components/ui";
import { apiGet } from "~/lib/api";
import { ADMIN, accessToken, requireStaff, type Role } from "~/lib/auth";
import { param, qs, type SearchParams } from "~/lib/form";
import { ROLE_LABEL, dateTime } from "~/lib/format";

export const metadata: Metadata = { title: "Users & roles" };

const PAGE_SIZE = 50; // Matches PAGE_SIZE in Django

type ManagedUser = { id: string; email: string; first_name: string; last_name: string; roles: Role[]; is_active: boolean; last_login: string | null };

export default async function TeamPage({ searchParams }: { searchParams: SearchParams }) {
  const me = await requireStaff(ADMIN);
  const sp = await searchParams;
  const search = param(sp, "search") ?? "";
  const page = Math.max(1, Number(param(sp, "page")) || 1);
  const users = await apiGet<{ count: number; results: ManagedUser[] }>(`/api/v1/donor/management/${qs({ search, page })}`, await accessToken());

  return (
    <>
      <PageHeader title="Users & roles" description="Give each person only the access their work needs. People appear here after they first sign in." />
      <Flash ok={param(sp, "ok")} error={param(sp, "error")} />
      <section className="table-wrap">
        <form className="flex gap-2 p-4">
          <input name="search" defaultValue={search} placeholder="Search by name or email" aria-label="Search by name or email" className="input max-w-sm" />
          <button className="btn-secondary">Search</button>
        </form>
        {users.results.length ? (
          <div className="table-scroll">
            <table className="table">
              <thead><tr><th>User</th><th>Access roles</th><th>Last sign-in</th><th /></tr></thead>
              <tbody>
                {users.results.map((u) => {
                  const name = `${u.first_name} ${u.last_name}`.trim() || u.email;
                  const isMe = u.id === me.id;
                  const form = `user-${u.id}`;
                  return (
                    <tr key={u.id} className={u.is_active ? undefined : "opacity-60"}>
                      <td>
                        <div className="flex items-center gap-3">
                          <Avatar name={name} size={32} />
                          <div>
                            <p className="font-medium">{name} {isMe && <Badge tone="gray">You</Badge>} {!u.is_active && <Badge tone="red">Deactivated</Badge>}</p>
                            <p className="text-[12px] text-ink-muted">{u.email}</p>
                          </div>
                        </div>
                      </td>
                      <td className="min-w-[280px]">
                        {/* The key resets the checkboxes to the saved roles after each update */}
                        <form id={form} key={u.roles.join()} action={updateUserAction} className="flex flex-wrap gap-x-4 gap-y-1.5 text-[13px]">
                          <input type="hidden" name="userId" value={u.id} />
                          {(Object.keys(ROLE_LABEL) as Role[]).map((role) => (
                            <label key={role} className="flex items-center gap-1.5">
                              <input type="checkbox" name="roles" value={role} defaultChecked={u.roles.includes(role)} className="accent-brand-700" />
                              {ROLE_LABEL[role]}
                            </label>
                          ))}
                        </form>
                      </td>
                      <td className="whitespace-nowrap text-[12px] text-ink-muted">{u.last_login ? dateTime(u.last_login) : "Never"}</td>
                      <td>
                        <div className="flex justify-end gap-1">
                          <button form={form} className="btn-secondary btn-sm">Save</button>
                          {!isMe && <button form={form} name="intent" value={u.is_active ? "deactivate" : "reactivate"} className="btn-ghost btn-sm">{u.is_active ? "Deactivate" : "Reactivate"}</button>}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty icon="users" title="No users found" />
        )}
      </section>
      <Pager page={page} pages={Math.ceil(users.count / PAGE_SIZE)} hrefFor={(p) => `/staff/team${qs({ search, page: p })}`} />
    </>
  );
}
