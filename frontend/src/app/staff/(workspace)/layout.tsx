import Link from "next/link";
import { signOutAction } from "~/actions/auth";
import { MobileNav, SideNav, type NavGroup } from "~/components/side-nav";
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

  return (
    <div className="min-h-screen bg-canvas">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col border-r border-white/10 bg-brand-950 lg:flex">
        <div className="flex h-16 items-center px-5">
          <Link href="/staff" aria-label="Staff overview">
            <Logo light label="Staff workspace" />
          </Link>
        </div>
        <div className="flex-1 overflow-y-auto px-3 py-4 [&_a]:text-brand-100 [&_a:hover]:bg-white/10 [&_a:hover]:text-white [&_a[aria-current=page]]:bg-white/15 [&_a[aria-current=page]]:text-white [&_p]:text-brand-300/80 [&_svg]:!text-current">
          <SideNav groups={groups} root="/staff" />
        </div>
        <div className="border-t border-white/10 p-4 text-[12px] text-brand-200">
          <p>{roles}</p>
        </div>
      </aside>
      <div className="lg:pl-64">
        <header className="sticky top-0 z-20 flex h-16 items-center gap-3 border-b border-line bg-white/95 px-4 backdrop-blur sm:px-6">
          <MobileNav groups={groups} root="/staff" />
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
