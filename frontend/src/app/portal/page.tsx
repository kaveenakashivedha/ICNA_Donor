import type { Metadata } from "next";
import Link from "next/link";
import { Icon, PageHeader, type IconName } from "~/components/ui";
import { requireDonor } from "~/lib/auth";

export const metadata: Metadata = { title: "Dashboard" };

// Giving totals, causes and recent activity are added in phase 3, when donations exist.
const QUICK: { href: string; label: string; icon: IconName }[] = [
  { href: "/portal/give", label: "Give now", icon: "heart" },
  { href: "/portal/donations", label: "My donations", icon: "card" },
  { href: "/portal/recurring", label: "Recurring giving", icon: "repeat" },
  { href: "/portal/receipts", label: "Tax receipts", icon: "file" },
];

export default async function DashboardPage() {
  const donor = await requireDonor();
  return (
    <>
      <PageHeader title={`Welcome, ${donor.firstName || "friend"}!`} description="Thank you for making a difference in the lives of so many." />
      <section className="card card-pad">
        <h2 className="text-[15px] font-semibold">Quick actions</h2>
        <div className="mt-4 flex flex-wrap gap-3">
          {QUICK.map((q, i) => (
            <Link key={q.href} href={q.href} className={i ? "btn-secondary" : "btn-primary"}>
              <Icon name={q.icon} size={16} /> {q.label}
            </Link>
          ))}
        </div>
      </section>
    </>
  );
}
