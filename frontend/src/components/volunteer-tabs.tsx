import Link from "next/link";

const TABS = [
  { href: "/staff/shifts", label: "Jobs and shifts" },
  { href: "/staff/shifts/calendar", label: "Calendar" },
  { href: "/staff/shifts/report", label: "Coverage and attendance" },
];

export function VolunteerTabs({ current }: { current: string }) {
  return (
    <nav className="mb-5 flex flex-wrap gap-2" aria-label="Volunteer administration">
      {TABS.map((t) => <Link key={t.href} href={t.href} aria-current={t.href === current ? "page" : undefined} className={t.href === current ? "btn-primary" : "btn-secondary"}>{t.label}</Link>)}
    </nav>
  );
}
