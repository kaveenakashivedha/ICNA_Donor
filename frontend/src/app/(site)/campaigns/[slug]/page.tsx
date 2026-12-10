import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { db } from "~/server/db";
import { campaignRaised } from "~/server/queries";
import { CATEGORY_ICON, Icon, OrgMark, Progress } from "~/components/ui";
import { CATEGORY_LABEL, date, money, percent, plural } from "~/lib/format";

export const dynamic = "force-dynamic";

async function load(slug: string) {
  return db.campaign.findFirst({
    where: { slug, status: { in: ["ACTIVE", "CLOSED"] } },
    include: { organization: true, updates: { orderBy: { postedAt: "desc" } } },
  });
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const campaign = await load((await params).slug);
  return { title: campaign?.title ?? "Campaign" };
}

export default async function CampaignPage({ params }: { params: Promise<{ slug: string }> }) {
  const campaign = await load((await params).slug);
  if (!campaign) notFound();
  const stats = (await campaignRaised([campaign.id])).get(campaign.id)!;
  const recent = await db.donation.findMany({
    where: { campaignId: campaign.id, status: "SUCCEEDED" },
    orderBy: { receivedAt: "desc" },
    take: 5,
    include: { donor: { select: { firstName: true } } },
  });
  const org = campaign.organization;
  const open = campaign.status === "ACTIVE";
  const paragraphs = campaign.story.split(/\n{2,}/);

  return (
    <>
      <section className="relative overflow-hidden text-white" style={{ backgroundColor: org.color }}>
        <div className="absolute inset-0 opacity-[0.12] [background-image:radial-gradient(circle_at_1px_1px,white_1px,transparent_0)] [background-size:18px_18px]" />
        <Icon name={CATEGORY_ICON[campaign.category] ?? "heart"} size={260} strokeWidth={0.8} className="absolute -bottom-16 right-0 text-white/15" />
        <div className="container-page relative py-12 sm:py-16">
          <Link href="/campaigns" className="inline-flex items-center gap-1 text-[13px] font-medium text-white/80 hover:text-white">
            <Icon name="chevronRight" size={14} className="rotate-180" /> All campaigns
          </Link>
          <p className="mt-6 inline-flex items-center gap-2 rounded-full bg-white/15 px-3 py-1 text-[12px] font-medium">
            {CATEGORY_LABEL[campaign.category]} · {campaign.kind === "PROGRAM" ? "Ongoing program" : "Appeal"} · {campaign.region}
          </p>
          <h1 className="mt-4 max-w-3xl text-[32px] font-bold leading-tight text-white sm:text-[42px]">{campaign.title}</h1>
          <p className="mt-3 max-w-2xl text-[16px] text-white/85">{campaign.summary}</p>
        </div>
      </section>

      <div className="container-page grid gap-10 py-12 lg:grid-cols-[1fr_360px]">
        <article>
          <div className="space-y-4 text-[15px] leading-relaxed text-ink-soft">
            {paragraphs.map((p, i) => (
              <p key={i}>{p}</p>
            ))}
          </div>
          {campaign.updates.length > 0 && (
            <section className="mt-12">
              <h2 className="text-[18px] font-semibold">Updates</h2>
              <ol className="mt-5 space-y-6 border-l-2 border-line pl-6">
                {campaign.updates.map((u) => (
                  <li key={u.id} className="relative">
                    <span className="absolute -left-[31px] top-1 h-3 w-3 rounded-full border-2 border-white bg-brand-600 ring-1 ring-brand-200" />
                    <p className="text-[12px] text-ink-muted">{date(u.postedAt, "long")}</p>
                    <h3 className="mt-1 font-semibold">{u.title}</h3>
                    <p className="mt-1 text-[14px] text-ink-soft">{u.body}</p>
                  </li>
                ))}
              </ol>
            </section>
          )}
        </article>

        <aside className="lg:sticky lg:top-24 lg:self-start">
          <div className="card card-pad">
            <p className="num text-[30px] font-bold leading-none">{money(stats.raised)}</p>
            <p className="mt-1.5 text-[13px] text-ink-muted">
              {campaign.goalCents ? `raised of ${money(campaign.goalCents)} goal` : "raised for this program"} · {plural(stats.donors, "donor")}
            </p>
            {campaign.goalCents && (
              <div className="mt-4">
                <Progress value={stats.raised} goal={campaign.goalCents} color={org.color} />
                <p className="num mt-2 text-[13px] font-medium">{percent(stats.raised, campaign.goalCents)}% funded</p>
              </div>
            )}
            {open ? (
              <div className="mt-5 grid gap-2">
                <Link href={`/give?org=${org.slug}&campaign=${campaign.slug}`} className="btn-primary h-11">
                  <Icon name="heart" size={16} />
                  Give to this campaign
                </Link>
                <Link href={`/give?org=${org.slug}&campaign=${campaign.slug}&frequency=MONTHLY`} className="btn-outline h-11">
                  <Icon name="repeat" size={16} />
                  Give monthly
                </Link>
              </div>
            ) : (
              <p className="mt-5 rounded-lg bg-mist px-3 py-2.5 text-[13px] text-ink-soft">This campaign has closed. Thank you to everyone who gave.</p>
            )}
            {campaign.endsAt && open && <p className="mt-3 text-center text-[12px] text-ink-muted">Closes {date(campaign.endsAt)}</p>}
          </div>

          <div className="card card-pad mt-4">
            <div className="flex items-center gap-3">
              <OrgMark org={org} size={40} />
              <div className="min-w-0">
                <p className="font-semibold">{org.name}</p>
                <p className="text-[12px] text-ink-muted">Tax ID {org.taxId}</p>
              </div>
            </div>
            <p className="mt-3 text-[13px] text-ink-muted">{org.description}</p>
          </div>

          {recent.length > 0 && (
            <div className="card card-pad mt-4">
              <p className="text-[13px] font-semibold">Recent gifts</p>
              <ul className="mt-3 divide-y divide-line">
                {recent.map((d) => (
                  <li key={d.id} className="flex items-center justify-between py-2.5 text-[13px]">
                    <span>{d.isAnonymous || !d.donor.firstName ? "Anonymous" : d.donor.firstName}</span>
                    <span className="num font-medium">{money(d.amountCents + d.feeCoveredCents)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </aside>
      </div>
    </>
  );
}
