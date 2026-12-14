import Link from "next/link";
import { signOutAction } from "~/actions/auth";
import { MobileNav, SideNav, type NavGroup } from "~/components/side-nav";
import { Avatar, Icon, Logo } from "~/components/ui";
import { getStaff, requireDonor } from "~/lib/auth";

export const dynamic = "force-dynamic";

export default async function PortalLayout({ children }: { children: React.ReactNode }) {
  const donor = await requireDonor();
  const isStaff = Boolean(await getStaff());
  const unread = 0; // TODO: GET from Django API /api/notifications/unread-count/
  const pendingSignups = 0; // TODO: GET from Django API /api/volunteer/pending-count/

  const groups: NavGroup[] = [
    {
      title: "Primary",
      items: [
        { href: "/portal", label: "Dashboard", icon: "home" },
        { href: "/portal/give", label: "Give now", icon: "heart" },
        { href: "/portal/donations", label: "My donations", icon: "card" },
        { href: "/portal/recurring", label: "Recurring giving", icon: "repeat" },
        { href: "/portal/offline", label: "Offline giving", icon: "inbox" },
        { href: "/portal/receipts", label: "My receipts", icon: "file" },
      ],
    },
    {
      title: "Engage",
      items: [
        { href: "/portal/campaigns", label: "Campaigns", icon: "megaphone" },
        { href: "/portal/impact", label: "Impact", icon: "leaf" },
        { href: "/portal/organizations", label: "My organizations", icon: "building" },
        { href: "/portal/events", label: "Events", icon: "calendar" },
        { href: "/portal/volunteer", label: "Volunteer", icon: "hand", badge: pendingSignups || undefined },
      ],
    },
    {
      title: "Account",
      items: [
        { href: "/portal/profile", label: "My profile", icon: "user" },
        { href: "/portal/notifications", label: "Notifications", icon: "bell", badge: unread || undefined },
        { href: "/portal/help", label: "Help & support", icon: "help" },
      ],
    },
  ];

  return (
    <div className="min-h-screen bg-canvas">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col border-r border-line bg-white lg:flex">
        <div className="flex h-16 items-center px-5">
          <Link href="/portal" aria-label="Dashboard">
            <Logo />
          </Link>
        </div>
        <div className="flex-1 overflow-y-auto px-3 py-4">
          <SideNav groups={groups} root="/portal" />
        </div>
        <div className="m-3 rounded-xl bg-brand-50 p-4">
          <p className="flex items-center gap-2 text-[13px] font-semibold text-brand-900">
            <Icon name="heart" size={16} className="text-brand-700" /> Your generosity creates change.
          </p>
          <p className="mt-1 text-[12px] text-brand-800/80">Thank you for giving through Kindred.</p>
        </div>
      </aside>

      <div className="lg:pl-64">
        <header className="sticky top-0 z-20 flex h-16 items-center gap-3 border-b border-line bg-white/95 px-4 backdrop-blur sm:px-6">
          <MobileNav groups={groups} root="/portal" />
          <Link href="/portal" className="lg:hidden" aria-label="Dashboard">
            <Logo compact />
          </Link>
          <div className="ml-auto flex items-center gap-1 sm:gap-2">
            <Link href="/portal/notifications" className="btn-ghost btn-sm relative px-2" aria-label={`Notifications${unread ? `, ${unread} unread` : ""}`}>
              <Icon name="bell" size={19} />
              {unread > 0 && <span className="num absolute right-0.5 top-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-brand-700 px-1 text-[10px] font-semibold text-white">{unread}</span>}
            </Link>
            {isStaff && (
              <Link href="/staff" className="btn-ghost btn-sm">
                <Icon name="shield" size={17} /> Staff workspace
              </Link>
            )}
            <Link href="/portal/help" className="btn-ghost btn-sm hidden sm:inline-flex">
              <Icon name="help" size={17} /> Help
            </Link>
            <details className="relative">
              <summary className="flex cursor-pointer list-none items-center gap-2 rounded-lg px-1.5 py-1 hover:bg-mist [&::-webkit-details-marker]:hidden">
                <Avatar name={donor.name} size={32} />
                <span className="hidden max-w-[160px] truncate text-[14px] font-medium sm:block">{donor.firstName || "Account"}</span>
                <Icon name="chevronRight" size={14} className="hidden rotate-90 text-ink-muted sm:block" />
              </summary>
              <div className="absolute right-0 mt-2 w-56 rounded-xl border border-line bg-white p-1.5 shadow-lift">
                <p className="truncate px-3 py-2 text-[12px] text-ink-muted">{donor.email}</p>
                <Link href="/portal/profile" className="flex h-9 items-center gap-2 rounded-lg px-3 text-[13px] hover:bg-mist">
                  <Icon name="user" size={15} /> Profile & settings
                </Link>
                <form action={signOutAction}>
                  <button type="submit" className="flex h-9 w-full items-center gap-2 rounded-lg px-3 text-[13px] hover:bg-mist">
                    <Icon name="logout" size={15} /> Sign out
                  </button>
                </form>
              </div>
            </details>
          </div>
        </header>
        <main className="mx-auto w-full max-w-[1200px] px-4 py-6 sm:px-6 sm:py-8">{children}</main>
      </div>
    </div>
  );
}
