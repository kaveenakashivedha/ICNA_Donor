import Link from "next/link";
import { CATEGORY_ICON, Icon, OrgMark, Progress } from "~/components/ui";
import { CATEGORY_LABEL, money, percent } from "~/lib/format";

export type CampaignCardData = {
  slug: string;
  title: string;
  summary: string;
  category: string;
  kind: string;
  goalCents: number | null;
  raised: number;
  donors: number;
  organization: { name: string; color: string; icon: string };
};

export function CampaignCard({ campaign, href }: { campaign: CampaignCardData; href?: string }) {
  const icon = CATEGORY_ICON[campaign.category] ?? "heart";
  return (
    <Link href={href ?? `/campaigns/${campaign.slug}`} className="card group flex flex-col overflow-hidden transition-shadow hover:shadow-lift">
      <div className="relative h-28 overflow-hidden" style={{ backgroundColor: campaign.organization.color }}>
        <div className="absolute inset-0 opacity-[0.14] [background-image:radial-gradient(circle_at_1px_1px,white_1px,transparent_0)] [background-size:14px_14px]" />
        <Icon name={icon} size={88} strokeWidth={1.2} className="absolute -bottom-4 right-4 text-white/25" />
        <span className="absolute left-4 top-4 inline-flex items-center gap-1.5 rounded-full bg-white/95 px-2.5 py-1 text-[12px] font-medium text-ink">
          <Icon name={icon} size={13} />
          {CATEGORY_LABEL[campaign.category] ?? campaign.category}
        </span>
      </div>
      <div className="flex flex-1 flex-col p-5">
        <div className="flex items-center gap-2 text-[12px] text-ink-muted">
          <OrgMark org={campaign.organization} size={20} />
          <span className="truncate">{campaign.organization.name}</span>
        </div>
        <h3 className="mt-2 text-[16px] font-semibold leading-snug group-hover:text-brand-800">{campaign.title}</h3>
        <p className="mt-1 line-clamp-2 text-[13px] text-ink-muted">{campaign.summary}</p>
        <div className="mt-auto pt-5">
          {campaign.goalCents ? (
            <>
              <Progress value={campaign.raised} goal={campaign.goalCents} color={campaign.organization.color} />
              <div className="num mt-2 flex items-baseline justify-between text-[13px]">
                <span>
                  <span className="font-semibold">{money(campaign.raised)}</span>
                  <span className="text-ink-muted"> of {money(campaign.goalCents)}</span>
                </span>
                <span className="font-medium text-ink-soft">{percent(campaign.raised, campaign.goalCents)}%</span>
              </div>
            </>
          ) : (
            <p className="num text-[13px] text-ink-muted">
              <span className="font-semibold text-ink">{money(campaign.raised)}</span> raised · ongoing program
            </p>
          )}
        </div>
      </div>
    </Link>
  );
}
