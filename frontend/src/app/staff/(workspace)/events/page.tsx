import type { Metadata } from "next";
import Link from "next/link";
import { Badge, Empty, Flash, Icon, PageHeader } from "~/components/ui";
import { apiGet } from "~/lib/api";
import { VOLUNTEER, accessToken, requireStaff } from "~/lib/auth";
import { param, type SearchParams } from "~/lib/form";
import { period, type StaffEvent } from "~/lib/volunteering";

export const metadata: Metadata = { title: "Events" };

const VIEWS = [{ key: "", label: "Upcoming" }, { key: "past", label: "Past" }];

export default async function StaffEventsPage({ searchParams }: { searchParams: SearchParams }) {
  await requireStaff(VOLUNTEER);
  const sp = await searchParams;
  const view = param(sp, "view") === "past" ? "past" : "";
  const { results } = await apiGet<{ results: StaffEvent[] }>(`/api/v1/events/manage/?view=${view}`, await accessToken());
  return (
    <>
      <PageHeader title="Events" description="Events on the donor calendar. Volunteer jobs belong to an event." actions={<Link href="/staff/events/new" className="btn-primary"><Icon name="plus" size={15} /> New event</Link>} />
      <Flash ok={param(sp, "ok")} error={param(sp, "error")} />
      <nav className="mb-3 flex gap-2" aria-label="Period">
        {VIEWS.map((v) => <Link key={v.key} href={`/staff/events${v.key && `?view=${v.key}`}`} aria-current={v.key === view ? "page" : undefined} className={v.key === view ? "btn-primary" : "btn-secondary"}>{v.label}</Link>)}
      </nav>
      <div className="table-wrap">
        {results.length ? (
          <div className="table-scroll">
            <table className="table">
              <thead><tr><th>Event</th><th>When</th><th>Where</th><th className="text-right">Volunteer jobs</th><th>Status</th></tr></thead>
              <tbody>
                {results.map((e) => (
                  <tr key={e.id}>
                    <td><Link href={`/staff/events/${e.id}`} className="font-medium hover:text-brand-700">{e.name}</Link></td>
                    <td className="whitespace-nowrap">{period(e.starts_at, e.ends_at)}</td>
                    <td>{e.location || "—"}</td>
                    <td className="num text-right">{e.jobs}</td>
                    <td>{e.is_published ? <Badge tone="green">Published</Badge> : <Badge>Draft</Badge>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty icon="calendar" title={view ? "No past events" : "No upcoming events"} />
        )}
      </div>
    </>
  );
}
