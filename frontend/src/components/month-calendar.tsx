import Link from "next/link";
import { Icon } from "~/components/ui";
import { today } from "~/lib/offline";
import { addMonths, lastDay, monthName, thisMonth } from "~/lib/volunteering";

export type CalendarItem = { key: string; starts_at: string; ends_at: string; href: string; title: string; note: string; tone: "green" | "amber" };

const TONES = { green: "bg-brand-50 text-brand-900 hover:bg-brand-100", amber: "bg-sun-50 text-sun-700 hover:bg-sun-100" };

/** A month grid. `path` is the page itself, opened again with another ?month=. */
export function MonthCalendar({ month, path, items }: { month: string; path: string; items: CalendarItem[] }) {
  const blanks = new Date(`${month}-01`).getUTCDay();
  const days = Array.from({ length: Number(lastDay(month).slice(8)) }, (_, i) => `${month}-${String(i + 1).padStart(2, "0")}`);
  const now = today();
  return (
    <section className="card" aria-label={monthName(month)}>
      <div className="flex items-center justify-between gap-3 px-5 py-4">
        <h2 className="text-[17px] font-semibold">{monthName(month)}</h2>
        <div className="flex gap-2">
          {month !== thisMonth() && <Link href={path} className="btn-ghost btn-sm">Today</Link>}
          <Link href={`${path}?month=${addMonths(month, -1)}`} aria-label="Previous month" className="btn-secondary btn-sm px-2"><Icon name="chevronRight" size={16} className="rotate-180" /></Link>
          <Link href={`${path}?month=${addMonths(month, 1)}`} aria-label="Next month" className="btn-secondary btn-sm px-2"><Icon name="chevronRight" size={16} /></Link>
        </div>
      </div>
      <div className="overflow-x-auto border-t border-line">
        <div className="grid min-w-[700px] grid-cols-7">
          {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => <div key={d} className="border-b border-line px-2 py-2 text-[12px] font-medium text-ink-muted">{d}</div>)}
          {blanks > 0 && <div className="border-b border-line bg-canvas" style={{ gridColumn: `span ${blanks}` }} />}
          {days.map((day) => (
            <div key={day} className="min-h-24 min-w-0 space-y-1 border-b border-l border-line p-1.5">
              <time dateTime={day} aria-current={day === now ? "date" : undefined} className={`num inline-grid h-6 min-w-6 place-items-center rounded-full text-[12px] ${day === now ? "bg-brand-700 font-semibold text-white" : "text-ink-soft"}`}>{Number(day.slice(8))}</time>
              {items.filter((i) => i.starts_at.slice(0, 10) <= day && i.ends_at.slice(0, 10) >= day).map((i) => (
                <Link key={i.key} href={i.href} title={`${i.title}, ${i.note}`} className={`block rounded-md px-1.5 py-1 text-[12px] leading-snug ${TONES[i.tone]}`}>
                  <span className="block truncate font-medium">{i.title}</span>
                  <span className="block truncate">{i.note}</span>
                </Link>
              ))}
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
