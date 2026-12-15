"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Icon, type IconName } from "~/components/ui";

export type NavItem = { href: string; label: string; icon: IconName; badge?: number };
export type NavGroup = { title: string; items: NavItem[] };
export type NavTheme = "light" | "dark";

const THEME = {
  light: {
    panel: "bg-white",
    title: "text-ink-faint",
    item: "text-ink-soft hover:bg-mist hover:text-ink",
    active: "bg-brand-50 font-semibold text-brand-900",
    bar: "bg-brand-700",
    icon: "text-ink-muted group-hover:text-ink-soft",
    activeIcon: "text-brand-700",
    ring: "focus-visible:ring-brand-500/50",
    scroll: "scroll-thin",
    close: "text-ink-muted hover:bg-mist hover:text-ink",
  },
  dark: {
    panel: "bg-brand-950",
    title: "text-brand-300/70",
    item: "text-brand-100/85 hover:bg-white/[0.07] hover:text-white",
    active: "bg-white/[0.12] font-semibold text-white",
    bar: "bg-brand-300",
    icon: "text-brand-300/70 group-hover:text-brand-100",
    activeIcon: "text-brand-200",
    ring: "focus-visible:ring-white/50",
    scroll: "scroll-thin scroll-dark",
    close: "text-brand-200 hover:bg-white/10 hover:text-white",
  },
} as const;

function useIsActive(root: string) {
  const pathname = usePathname();
  return (href: string) => (href === root ? pathname === root : pathname === href || pathname.startsWith(`${href}/`));
}

export function SideNav({ groups, root, theme = "light", onNavigate }: { groups: NavGroup[]; root: string; theme?: NavTheme; onNavigate?: () => void }) {
  const isActive = useIsActive(root);
  const t = THEME[theme];
  return (
    <nav aria-label="Main" className="space-y-5">
      {groups.map((g) => (
        <div key={g.title}>
          <p className={`px-3 pb-1.5 text-[12px] font-medium ${t.title}`}>{g.title}</p>
          <ul className="space-y-px">
            {g.items.map((item) => {
              const active = isActive(item.href);
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    onClick={onNavigate}
                    aria-current={active ? "page" : undefined}
                    className={`group relative flex h-9 items-center gap-3 rounded-lg px-3 text-[14px] transition-colors focus:outline-none focus-visible:ring-2 ${t.ring} ${active ? t.active : `font-medium ${t.item}`}`}
                  >
                    {active && <span aria-hidden="true" className={`absolute -left-3 top-1.5 bottom-1.5 w-[3px] rounded-r-full ${t.bar}`} />}
                    <Icon name={item.icon} size={18} className={active ? t.activeIcon : t.icon} />
                    <span className="min-w-0 flex-1 truncate">{item.label}</span>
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

/** The fixed sidebar on wide screens. */
export function Sidebar({ groups, root, theme = "light", brand, footer }: { groups: NavGroup[]; root: string; theme?: NavTheme; brand: ReactNode; footer?: ReactNode }) {
  const t = THEME[theme];
  return (
    <aside className={`fixed inset-y-0 left-0 z-30 hidden w-64 flex-col border-r lg:flex ${t.panel} ${theme === "dark" ? "border-white/10" : "border-line"}`}>
      <div className="flex h-16 shrink-0 items-center px-5">{brand}</div>
      <div className={`flex-1 overflow-y-auto overscroll-contain px-3 pb-4 pt-2 ${t.scroll}`}>
        <SideNav groups={groups} root={root} theme={theme} />
      </div>
      {footer && <div className="shrink-0 px-3 pb-3">{footer}</div>}
    </aside>
  );
}

/** The menu button and slide-in drawer on narrow screens. */
export function MobileNav({ groups, root, theme = "light", brand, footer }: { groups: NavGroup[]; root: string; theme?: NavTheme; brand?: ReactNode; footer?: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const pathname = usePathname();
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const closeBtn = useRef<HTMLButtonElement>(null);
  const t = THEME[theme];

  useEffect(() => setMounted(true), []);

  // Close after navigating, including the browser's back button
  useEffect(() => setOpen(false), [pathname]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    const onResize = () => window.matchMedia("(min-width: 1024px)").matches && setOpen(false);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", onKey);
    window.addEventListener("resize", onResize);
    closeBtn.current?.focus();
    const back = trigger.current;
    return () => {
      document.body.style.overflow = overflow;
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", onResize);
      back?.focus();
    };
  }, [open]);

  return (
    <div className="lg:hidden">
      <button ref={trigger} type="button" onClick={() => setOpen(true)} aria-expanded={open} aria-controls={id} aria-label="Open menu" className="btn-ghost btn-sm px-2">
        <Icon name="menu" size={20} />
      </button>

      {mounted &&
        createPortal(
        <div className={`fixed inset-0 z-50 lg:hidden ${open ? "" : "pointer-events-none"}`} aria-hidden={!open}>
          <div
            onClick={() => setOpen(false)}
            className={`absolute inset-0 bg-brand-950/40 backdrop-blur-[2px] transition-opacity duration-200 motion-reduce:transition-none ${open ? "opacity-100" : "opacity-0"}`}
          />
          <div
            id={id}
            role="dialog"
            aria-modal="true"
            aria-label="Menu"
            inert={!open}
            className={`absolute inset-y-0 left-0 flex w-[18rem] max-w-[85vw] flex-col shadow-lift transition-transform duration-200 ease-out motion-reduce:transition-none ${t.panel} ${open ? "translate-x-0" : "-translate-x-full"}`}
          >
            <div className="flex h-16 shrink-0 items-center justify-between gap-2 pl-5 pr-3">
              {brand}
              <button ref={closeBtn} type="button" onClick={() => setOpen(false)} aria-label="Close menu" className={`grid h-9 w-9 place-items-center rounded-lg transition-colors focus:outline-none focus-visible:ring-2 ${t.ring} ${t.close}`}>
                <Icon name="x" size={18} />
              </button>
            </div>
            <div className={`flex-1 overflow-y-auto overscroll-contain px-3 pb-4 pt-2 ${t.scroll}`}>
              <SideNav groups={groups} root={root} theme={theme} onNavigate={() => setOpen(false)} />
            </div>
            {footer && <div className="shrink-0 px-3 pb-3">{footer}</div>}
          </div>
        </div>,
          document.body,
        )}
    </div>
  );
}
