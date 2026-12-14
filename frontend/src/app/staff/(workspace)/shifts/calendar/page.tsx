import type { Metadata } from "next";
import { MonthCalendar } from "~/components/month-calendar";
import { PageHeader } from "~/components/ui";
import { VolunteerTabs } from "~/components/volunteer-tabs";
import { apiGet } from "~/lib/api";
import { VOLUNTEER, accessToken, requireStaff } from "~/lib/auth";
import { param, type SearchParams } from "~/lib/form";
import { time } from "~/lib/format";
import { validMonth, type CountedShift } from "~/lib/volunteering";

export const metadata: Metadata = { title: "Volunteer calendar" };

export default async function ShiftCalendarPage({ searchParams }: { searchParams: SearchParams }) {
  await requireStaff(VOLUNTEER);
  const month = validMonth(param(await searchParams, "month"));
  const { results } = await apiGet<{ results: CountedShift[] }>(`/api/v1/volunteer/manage/calendar/?month=${month}`, await accessToken());
  return (
    <>
      <PageHeader title="Volunteer calendar" description="Choose a shift to open its roster." />
      <VolunteerTabs current="/staff/shifts/calendar" />
      <MonthCalendar
        month={month}
        path="/staff/shifts/calendar"
        items={results.map((s) => ({
          key: s.id, starts_at: s.starts_at, ends_at: s.ends_at, href: `/staff/shifts/${s.id}`,
          title: `${time(s.starts_at)} ${s.job}`, note: s.open ? `${s.open} open` : "Full", tone: s.open ? "amber" : "green",
        }))}
      />
    </>
  );
}
