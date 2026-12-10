import Link from "next/link";
import { db } from "~/server/db";
import { activeCampaigns } from "~/server/queries";
import { CampaignCard } from "~/components/campaign-card";
import { Icon, OrgMark, type IconName } from "~/components/ui";
import { date, money, plural, time } from "~/lib/format";

export const dynamic = "force-dynamic";

const STEPS: { icon: IconName; title: string; body: string }[] = [
  { icon: "user", title: "One donor account", body: "Sign in with a one-time code sent to your email. No password to remember, one profile across every organization." },
  { icon: "heart", title: "Give once or every month", body: "Support a campaign or an ongoing program, choose where your gift goes, and cover the processing fee if you like." },
  { icon: "file", title: "Receipts in one place", body: "Every gift gets a tax receipt from the organization, plus a yearly statement for each nonprofit you support." },
];

export default async function HomePage() {
  const [campaigns, organizations, totals, donorCount, events] = await Promise.all([
    activeCampaigns({ take: 3 }),
    db.organization.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, include: { _count: { select: { campaigns: { where: { status: "ACTIVE" } } } } } }),
    db.donation.aggregate({ where: { status: "SUCCEEDED" }, _sum: { amountCents: true, feeCoveredCents: true } }),
    db.donor.count({ where: { donations: { some: { status: "SUCCEEDED" } } } }),
    db.event.findMany({ where: { status: "PUBLISHED", startsAt: { gte: new Date() } }, orderBy: { startsAt: "asc" }, take: 3, include: { organization: true } }),
  ]);
  const raised = (totals._sum.amountCents ?? 0) + (totals._sum.feeCoveredCents ?? 0);

  return (
    <>
      <section className="relative overflow-hidden bg-brand-900 text-white">
        <div className="absolute inset-0 opacity-[0.08] [background-image:radial-gradient(circle_at_1px_1px,white_1px,transparent_0)] [background-size:22px_22px]" />
        <div className="container-page relative grid items-center gap-12 py-16 sm:py-20 lg:grid-cols-[1.1fr_1fr]">
          <div>
            <p className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-[12px] font-medium text-brand-100">
              <Icon name="shield" size={14} />
              {plural(organizations.length, "nonprofit")} · one donor account
            </p>
            <h1 className="mt-5 text-[36px] font-bold leading-[1.08] tracking-[-0.02em] text-white sm:text-[48px]">
              Every gift, every receipt, every cause — in one place.
            </h1>
            <p className="mt-5 max-w-xl text-[16px] leading-relaxed text-brand-100">
              Give to the organizations you care about, manage monthly giving, download tax receipts, and sign up for events and volunteer shifts — all from one portal.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link href="/give" className="btn h-11 bg-white px-5 text-brand-900 hover:bg-brand-50">
                <Icon name="heart" size={16} />
                Give now
              </Link>
              <Link href="/sign-in" className="btn h-11 border border-white/30 px-5 text-white hover:bg-white/10">
                Sign in to your portal
              </Link>
            </div>
            <dl className="num mt-10 grid max-w-md grid-cols-3 gap-6 border-t border-white/15 pt-6">
              <div>
                <dt className="text-[12px] text-brand-200">Raised</dt>
                <dd className="mt-1 text-[22px] font-bold">{money(raised)}</dd>
              </div>
              <div>
                <dt className="text-[12px] text-brand-200">Donors</dt>
                <dd className="mt-1 text-[22px] font-bold">{donorCount.toLocaleString("en-US")}</dd>
              </div>
              <div>
                <dt className="text-[12px] text-brand-200">Nonprofits</dt>
                <dd className="mt-1 text-[22px] font-bold">{organizations.length}</dd>
              </div>
            </dl>
          </div>
          <div className="relative hidden lg:block" aria-hidden="true">
            <div className="rounded-2xl bg-white p-5 text-ink shadow-lift">
              <p className="text-[13px] font-semibold">Your giving this year</p>
              <div className="mt-4 grid grid-cols-3 gap-3">
                {[
                  ["Year to date", "$2,350"],
                  ["Monthly", "$150"],
                  ["Last year", "$8,450"],
                ].map(([label, value]) => (
                  <div key={label} className="rounded-xl bg-canvas p-3">
                    <p className="text-[11px] text-ink-muted">{label}</p>
                    <p className="num mt-1 text-[18px] font-bold">{value}</p>
                  </div>
                ))}
              </div>
              <div className="mt-4 space-y-3">
                {organizations.slice(0, 3).map((o, i) => (
                  <div key={o.id} className="flex items-center gap-3 rounded-xl border border-line p-3">
                    <OrgMark org={o} size={32} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[13px] font-medium">{o.name}</p>
                      <p className="text-[11px] text-ink-muted">Receipt ready</p>
                    </div>
                    <span className="num text-[13px] font-semibold">{["$150.00", "$250.00", "$100.00"][i]}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="container-page py-16">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="eyebrow">Campaigns</p>
            <h2 className="mt-2 text-[26px] font-bold">Where help is needed now</h2>
          </div>
          <Link href="/campaigns" className="link inline-flex items-center gap-1 text-[14px]">
            All campaigns <Icon name="arrowRight" size={15} />
          </Link>
        </div>
        <div className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {campaigns.map((c) => (
            <CampaignCard key={c.id} campaign={c} />
          ))}
        </div>
      </section>

      <section id="organizations" className="scroll-mt-20 border-y border-line bg-canvas">
        <div className="container-page py-16">
          <p className="eyebrow">Member nonprofits</p>
          <h2 className="mt-2 text-[26px] font-bold">Organizations on Kindred</h2>
          <p className="mt-2 max-w-2xl text-ink-muted">Each organization runs its own campaigns, receipts and volunteer programs. You keep one account and one giving history across all of them.</p>
          <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {organizations.map((o) => (
              <Link key={o.id} href={`/campaigns?org=${o.slug}`} className="card flex flex-col gap-3 p-5 transition-shadow hover:shadow-lift">
                <OrgMark org={o} size={44} />
                <div>
                  <p className="font-semibold">{o.name}</p>
                  <p className="mt-1 line-clamp-2 text-[13px] text-ink-muted">{o.description}</p>
                </div>
                <p className="mt-auto text-[12px] font-medium text-brand-700">{plural(o._count.campaigns, "active campaign")}</p>
              </Link>
            ))}
          </div>
        </div>
      </section>

      <section id="how-it-works" className="container-page scroll-mt-20 py-16">
        <p className="eyebrow">How it works</p>
        <h2 className="mt-2 text-[26px] font-bold">Built around the donor</h2>
        <div className="mt-8 grid gap-6 md:grid-cols-3">
          {STEPS.map((s, i) => (
            <div key={s.title} className="card card-pad">
              <div className="flex items-center gap-3">
                <span className="grid h-10 w-10 place-items-center rounded-xl bg-brand-50 text-brand-700">
                  <Icon name={s.icon} size={19} />
                </span>
                <span className="text-[12px] font-semibold text-ink-faint">STEP {i + 1}</span>
              </div>
              <h3 className="mt-4 text-[16px] font-semibold">{s.title}</h3>
              <p className="mt-1.5 text-[13px] leading-relaxed text-ink-muted">{s.body}</p>
            </div>
          ))}
        </div>
      </section>

      {events.length > 0 && (
        <section className="border-t border-line bg-canvas">
          <div className="container-page py-16">
            <p className="eyebrow">Events</p>
            <h2 className="mt-2 text-[26px] font-bold">Join us in person</h2>
            <div className="mt-8 grid gap-4 md:grid-cols-3">
              {events.map((e) => (
                <div key={e.id} className="card flex gap-4 p-5">
                  <div className="num grid h-14 w-14 shrink-0 place-items-center rounded-xl bg-brand-50 text-center text-brand-800">
                    <span>
                      <span className="block text-[11px] font-semibold uppercase">{e.startsAt.toLocaleDateString("en-US", { month: "short" })}</span>
                      <span className="block text-[20px] font-bold leading-none">{e.startsAt.getDate()}</span>
                    </span>
                  </div>
                  <div className="min-w-0">
                    <p className="font-semibold">{e.title}</p>
                    <p className="mt-0.5 text-[13px] text-ink-muted">{e.organization.name}</p>
                    <p className="mt-2 flex items-center gap-1.5 text-[12px] text-ink-muted">
                      <Icon name="clock" size={13} /> {date(e.startsAt)} · {time(e.startsAt)}
                    </p>
                    <Link href="/sign-in" className="link mt-2 inline-block text-[13px]">
                      Sign in to RSVP
                    </Link>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}
    </>
  );
}
