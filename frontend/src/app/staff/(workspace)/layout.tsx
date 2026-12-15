import Link from "next/link";
import { signOutAction } from "~/actions/auth";
import { MobileNav, Sidebar, type NavGroup } from "~/components/side-nav";
import { Avatar, Icon, Logo } from "~/components/ui";
import { hasRole, requireStaff } from "~/lib/auth";
import { ROLE_LABEL } from "~/lib/format";
import { WORKSPACES } from "~/lib/workspaces";

export const dynamic = "force-dynamic";

export default async function WorkspaceLayout({ children }: { children: React.ReactNode }) {
  const staff = await requireStaff();
  const groups: NavGroup[] = [
    { title: "Workspace", items: [{ href: "/staff", label: "Overview", icon: "home" }] },
    ...WORKSPACES.filter((w) => hasRole(staff, w.roles)).map(({ title, items }) => ({ title, items })),
  ];
  const roles = staff.roles.filter((r) => r !== "donor").map((r) => ROLE_LABEL[r]).join(", ");

  const brand = (
    <Link href="/staff" aria-label="Staff overview" className="rounded-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-white/50">
      <Logo light label="Staff workspace" />
    </Link>
  );
  const footer = <p className="border-t border-white/10 px-2 pt-3 text-[12px] text-brand-200">{roles}</p>;

  return (
    <div className="min-h-screen bg-canvas">
      <Sidebar groups={groups} root="/staff" theme="dark" brand={brand} footer={footer} />
      <div className="lg:pl-64">
        <header className="sticky top-0 z-20 flex h-16 items-center gap-3 border-b border-line bg-white/95 px-4 backdrop-blur sm:px-6">
          <MobileNav groups={groups} root="/staff" theme="dark" brand={brand} footer={footer} />
          <span className="hidden text-[13px] text-ink-muted sm:block">
            Staff workspace
          </span>
          <div className="ml-auto flex items-center gap-2">
            {hasRole(staff, ["donor"]) && (
              <Link href="/portal" className="btn-ghost btn-sm hidden sm:inline-flex">
                <Icon name="heart" size={15} /> My giving
              </Link>
            )}
            <Link href="/" className="btn-ghost btn-sm hidden sm:inline-flex">
              <Icon name="external" size={15} /> Public site
            </Link>
            <details className="relative">
              <summary className="flex cursor-pointer list-none items-center gap-2 rounded-lg px-1.5 py-1 hover:bg-mist [&::-webkit-details-marker]:hidden">
                <Avatar name={staff.name} size={32} />
                <span className="hidden text-left sm:block">
                  <span className="block text-[13px] font-medium leading-tight">{staff.name}</span>
                  <span className="block text-[11px] text-ink-muted">{roles}</span>
                </span>
              </summary>
              <div className="absolute right-0 mt-2 w-56 rounded-xl border border-line bg-white p-1.5 shadow-lift">
                <p className="truncate px-3 py-2 text-[12px] text-ink-muted">{staff.email}</p>
                <form action={signOutAction}>
                  <button type="submit" className="flex h-9 w-full items-center gap-2 rounded-lg px-3 text-[13px] hover:bg-mist">
                    <Icon name="logout" size={15} /> Sign out
                  </button>
                </form>
              </div>
            </details>
          </div>
        </header>
        <main className="mx-auto w-full max-w-[1280px] px-4 py-6 sm:px-6 sm:py-8">{children}</main>
      </div>
    </div>
  );
}
