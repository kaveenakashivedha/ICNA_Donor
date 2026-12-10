import type { Metadata } from "next";
import { db } from "~/server/db";
import { requireDonor } from "~/server/auth";
import { rsvpAction } from "~/app/actions/portal";
import { Badge, Empty, Flash, Icon, OrgMark, PageHeader } from "~/components/ui";
import { date, time } from "~/lib/format";
import { param, type SearchParams } from "~/lib/form";

export const metadata: Metadata = { title: "Events" };

export default async function EventsPage({ searchParams }: { searchParams: SearchParams }) {
  const donor = await requireDonor();
  const sp = await searchParams;
  const events = await db.event.findMany({
    where: { status: "PUBLISHED", endsAt: { gte: new Date() } },
    orderBy: { startsAt: "asc" },
    include: { organization: true, rsvps: { select: { donorId: true, guests: true } } },
  });

  return (
    <>
      <PageHeader title="Events" description="Fundraisers, community days and gatherings from the organizations on Kindred." />
      <Flash ok={param(sp, "ok")} error={param(sp, "error")} />
      {events.length ? (
        <div className="space-y-4">
          {events.map((e) => {
            const mine = e.rsvps.find((r) => r.donorId === donor.id);
            const taken = e.rsvps.reduce((s, r) => s + 1 + r.guests, 0);
            const left = e.capacity ? Math.max(0, e.capacity - taken) : null;
            return (
              <article key={e.id} id={`event-${e.id}`} className="card flex scroll-mt-24 flex-col gap-5 p-5 md:flex-row">
                <div className="num grid h-20 w-20 shrink-0 place-items-center rounded-xl text-center text-white" style={{ backgroundColor: e.organization.color }}>
                  <span>
                    <span className="block text-[12px] font-semibold uppercase">{e.startsAt.toLocaleDateString("en-US", { month: "short" })}</span>
                    <span className="block text-[28px] font-bold leading-none">{e.startsAt.getDate()}</span>
                  </span>
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 text-[12px] text-ink-muted">
                    <OrgMark org={e.organization} size={18} /> {e.organization.name}
                  </div>
                  <h2 className="mt-1 text-[17px] font-semibold">{e.title}</h2>
                  <p className="mt-1 text-[13px] text-ink-muted">{e.description}</p>
                  <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-[13px] text-ink-soft">
                    <span className="inline-flex items-center gap-1.5"><Icon name="calendar" size={14} /> {date(e.startsAt, "long")}</span>
                    <span className="inline-flex items-center gap-1.5"><Icon name="clock" size={14} /> {time(e.startsAt)} – {time(e.endsAt)}</span>
                    <span className="inline-flex items-center gap-1.5"><Icon name="pin" size={14} /> {e.location}</span>
                  </div>
                </div>
                <div className="flex shrink-0 flex-col items-start gap-2 md:w-48 md:items-end">
                  {mine ? (
                    <>
                      <Badge tone="green" icon="check">You're going{mine.guests ? ` +${mine.guests}` : ""}</Badge>
                      <form action={rsvpAction}>
                        <input type="hidden" name="eventId" value={e.id} />
                        <input type="hidden" name="intent" value="cancel" />
                        <button type="submit" className="btn-ghost btn-sm">Can't make it</button>
                      </form>
                    </>
                  ) : left === 0 ? (
                    <Badge tone="gray">Fully booked</Badge>
                  ) : (
                    <form action={rsvpAction} className="flex items-end gap-2">
                      <input type="hidden" name="eventId" value={e.id} />
                      <div>
                        <label htmlFor={`guests-${e.id}`} className="label">Guests</label>
                        <select id={`guests-${e.id}`} name="guests" className="input w-20">
                          {[0, 1, 2, 3, 4].map((g) => (
                            <option key={g} value={g}>{g}</option>
                          ))}
                        </select>
                      </div>
                      <button type="submit" className="btn-primary">RSVP</button>
                    </form>
                  )}
                  {left !== null && left > 0 && <p className="text-[12px] text-ink-muted">{left} places left</p>}
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <div className="card">
          <Empty icon="calendar" title="No upcoming events">Check back soon — organizations post new events here.</Empty>
        </div>
      )}
    </>
  );
}
