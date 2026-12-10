"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Icon, type IconName } from "~/components/ui";

export type NavItem = { href: string; label: string; icon: IconName; badge?: number };
export type NavGroup = { title: string; items: NavItem[] };

export function SideNav({ groups, root }: { groups: NavGroup[]; root: string }) {
  const pathname = usePathname();
  const isActive = (href: string) => (href === root ? pathname === root : pathname === href || pathname.startsWith(`${href}/`));
  return (
    <nav aria-label="Workspace" className="space-y-6">
      {groups.map((g) => (
        <div key={g.title}>
          <p className="px-3 text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-faint">{g.title}</p>
          <ul className="mt-2 space-y-0.5">
            {g.items.map((item) => {
              const active = isActive(item.href);
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    aria-current={active ? "page" : undefined}
                    className={`flex h-10 items-center gap-3 rounded-lg px-3 text-[14px] font-medium transition-colors ${
                      active ? "bg-brand-50 text-brand-800" : "text-ink-soft hover:bg-mist hover:text-ink"
                    }`}
                  >
                    <Icon name={item.icon} size={18} className={active ? "text-brand-700" : "text-ink-muted"} />
                    <span className="flex-1">{item.label}</span>
                    {item.badge ? (
                      <span className="num grid h-5 min-w-5 place-items-center rounded-full bg-sun-500 px-1.5 text-[11px] font-semibold text-white">{item.badge}</span>
                    ) : null}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}

export function MobileNav({ groups, root }: { groups: NavGroup[]; root: string }) {
  return (
    <details className="group relative lg:hidden">
      <summary className="btn-ghost btn-sm list-none px-2 [&::-webkit-details-marker]:hidden" aria-label="Open menu">
        <Icon name="menu" size={20} />
      </summary>
      <div className="fixed inset-x-0 top-16 z-40 max-h-[calc(100vh-4rem)] overflow-y-auto border-b border-line bg-white p-4 shadow-lift">
        <SideNav groups={groups} root={root} />
      </div>
    </details>
  );
}
