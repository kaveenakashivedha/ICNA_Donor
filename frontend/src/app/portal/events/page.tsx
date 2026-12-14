import type { Metadata } from "next";
import Link from "next/link";
import { MonthCalendar } from "~/components/month-calendar";
import { Empty, Icon, PageHeader } from "~/components/ui";
import { apiGet } from "~/lib/api";
import { accessToken, requireDonor } from "~/lib/auth";
import { param, type SearchParams } from "~/lib/form";
import { date, time } from "~/lib/format";
import { monthName, period, thisMonth, validMonth, type PortalEvent } from "~/lib/volunteering";

export const metadata: Metadata = { title: "Events" };

export default async function EventsPage({ searchParams }: { searchParams: SearchParams }) {
  await requireDonor();
  const month = validMonth(param(await searchParams, "month"));
  const { results } = await apiGet<{ results: (PortalEvent & { needs_volunteers: boolean })[] }>(`/api/v1/events/?month=${month}`, await accessToken());
  return (
    <>
      <PageHeader title="Upcoming events" description="Explore active event campaigns and their scheduled dates." />
      <MonthCalendar month={month} path="/portal/events" items={results.map((e) => ({ ...e, key: e.id, href: `#event-${e.id}`, title: e.name, note: e.starts_at.slice(0, 10) === e.ends_at.slice(0, 10) ? time(e.starts_at) : `${date(e.starts_at, "day")} – ${date(e.ends_at, "day")}`, tone: "green" }))} />
      <section className="mt-6">
        <h2 className="mb-3 text-[15px] font-semibold">{month === thisMonth() ? "This month" : monthName(month)}</h2>
        {results.length ? (
          <div className="space-y-3">
            {results.map((e) => (
              <article key={e.id} id={`event-${e.id}`} className="card card-pad scroll-mt-24 target:ring-2 target:ring-brand-500">
                <h3 className="text-[17px] font-semibold">{e.name}</h3>
                <p className="mt-1 flex flex-wrap gap-x-5 gap-y-1 text-[13px] text-ink-soft">
                  <span className="inline-flex items-center gap-1.5"><Icon name="calendar" size={14} /> {period(e.starts_at, e.ends_at)}</span>
                  {e.location && <span className="inline-flex items-center gap-1.5"><Icon name="pin" size={14} /> {e.location}</span>}
                </p>
                {e.description && <p className="mt-3 whitespace-pre-line">{e.description}</p>}
                {e.needs_volunteers && <Link href="/portal/volunteer" className="btn-secondary btn-sm mt-4"><Icon name="hand" size={15} /> Volunteer at this event</Link>}
              </article>
            ))}
          </div>
        ) : (
          <div className="card"><Empty icon="calendar" title={`No events in ${monthName(month)}`}>Use the arrows to look at other months.</Empty></div>
        )}
      </section>
    </>
  );
}
