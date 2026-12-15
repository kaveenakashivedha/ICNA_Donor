// @ts-nocheck
import { getDonor } from "~/lib/auth";
import Link from "next/link";
import { Icon, Logo } from "~/components/ui";

export default async function SiteLayout({ children }: { children: React.ReactNode }) {
  const donor = await getDonor();
  return (
    <div className="flex min-h-screen flex-col bg-white">
      <header className="sticky top-0 z-30 border-b border-line bg-white/90 backdrop-blur">
        <div className="container-page flex h-16 items-center gap-6">
          <Link href="/" aria-label="ICNA Donor Portal home">
            <Logo />
          </Link>
          <nav className="hidden items-center gap-1 md:flex" aria-label="Main">
            <Link href="/campaigns" className="btn-ghost btn-sm">
              Campaigns
            </Link>
            <Link href="/#organizations" className="btn-ghost btn-sm">
              Organizations
            </Link>
            <Link href="/#how-it-works" className="btn-ghost btn-sm">
              How it works
            </Link>
          </nav>
          <div className="ml-auto flex items-center gap-2">
            {donor ? (
              <Link href="/portal" className="btn-secondary btn-sm">
                My portal
              </Link>
            ) : (
              <Link href="/sign-in" className="btn-ghost btn-sm">
                Sign in
              </Link>
            )}
            <Link href="/give" className="btn-primary btn-sm">
              <Icon name="heart" size={15} />
              Give now
            </Link>
          </div>
        </div>
      </header>
      <main className="flex-1">{children}</main>
      <footer className="border-t border-line bg-canvas">
        <div className="container-page grid gap-8 py-10 sm:grid-cols-[1.5fr_1fr_1fr]">
          <div>
            <Logo />
            <p className="mt-3 max-w-sm text-[13px] text-ink-muted">
              One donor account for every nonprofit you support. Each organization keeps its own records, receipts and teams.
            </p>
          </div>
          <div>
            <p className="text-[13px] font-semibold">Donors</p>
            <ul className="mt-3 space-y-2 text-[13px] text-ink-muted">
              <li><Link href="/give" className="hover:text-ink">Give now</Link></li>
              <li><Link href="/campaigns" className="hover:text-ink">Campaigns</Link></li>
              <li><Link href="/sign-in" className="hover:text-ink">Sign in to your portal</Link></li>
            </ul>
          </div>
          <div>
            <p className="text-[13px] font-semibold">Organizations</p>
            <ul className="mt-3 space-y-2 text-[13px] text-ink-muted">
              <li><Link href="/staff/sign-in" className="hover:text-ink">Staff sign in</Link></li>
              <li><Link href="/#organizations" className="hover:text-ink">Member nonprofits</Link></li>
            </ul>
          </div>
        </div>
        <div className="container-page border-t border-line py-5 text-[12px] text-ink-faint">
          Gifts are processed securely. Card details are handled by the payment provider and never stored by the portal.
        </div>
      </footer>
    </div>
  );
}
