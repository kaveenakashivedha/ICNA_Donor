import Link from "next/link";
import { Icon, OrgMark } from "~/components/ui";
import { FREQUENCY_UNIT, date, money } from "~/lib/format";
import type { giftSummary } from "~/server/give-data";

type Gift = NonNullable<Awaited<ReturnType<typeof giftSummary>>>;

export function ThankYou({ gift, signedIn }: { gift: Gift; signedIn: boolean }) {
  const total = gift.amountCents + gift.feeCoveredCents;
  return (
    <div className="mx-auto max-w-xl">
      <div className="card overflow-hidden">
        <div className="bg-brand-700 px-6 py-8 text-center text-white">
          <span className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-white/15">
            <Icon name="heart" size={26} strokeWidth={2} />
          </span>
          <h1 className="mt-4 text-[24px] font-bold text-white">Thank you{gift.donor.firstName ? `, ${gift.donor.firstName}` : ""}!</h1>
          <p className="mt-1 text-brand-100">Your gift to {gift.organization.name} is complete.</p>
        </div>
        <dl className="num divide-y divide-line px-6 text-[14px]">
          <div className="flex justify-between py-3">
            <dt className="text-ink-muted">Amount</dt>
            <dd className="font-semibold">
              {money(total, { cents: true })} {gift.plan && <span className="font-normal text-ink-muted">{FREQUENCY_UNIT[gift.plan.frequency]}</span>}
            </dd>
          </div>
          <div className="flex items-center justify-between py-3">
            <dt className="text-ink-muted">Organization</dt>
            <dd className="flex items-center gap-2 font-medium">
              <OrgMark org={gift.organization} size={22} /> {gift.organization.name}
            </dd>
          </div>
          {gift.campaign && (
            <div className="flex justify-between gap-4 py-3">
              <dt className="text-ink-muted">Campaign</dt>
              <dd className="text-right">{gift.campaign.title}</dd>
            </div>
          )}
          <div className="flex justify-between py-3">
            <dt className="text-ink-muted">Designation</dt>
            <dd>{gift.designation.name}</dd>
          </div>
          <div className="flex justify-between py-3">
            <dt className="text-ink-muted">Reference</dt>
            <dd className="font-mono text-[13px]">{gift.reference}</dd>
          </div>
          {gift.plan?.nextChargeAt && (
            <div className="flex justify-between py-3">
              <dt className="text-ink-muted">Next gift</dt>
              <dd>{date(gift.plan.nextChargeAt)}</dd>
            </div>
          )}
          <div className="flex justify-between py-3">
            <dt className="text-ink-muted">Tax receipt</dt>
            <dd>{gift.receipt ? `${gift.receipt.number} · emailed to ${gift.donor.email}` : "Not tax-deductible"}</dd>
          </div>
        </dl>
        <div className="flex flex-col gap-2 border-t border-line p-6 sm:flex-row">
          {signedIn ? (
            <>
              <Link href="/portal" className="btn-primary flex-1">Back to dashboard</Link>
              {gift.receipt && <Link href={`/portal/receipts/${gift.receipt.number}`} className="btn-secondary flex-1">View receipt</Link>}
            </>
          ) : (
            <>
              <Link href="/sign-in" className="btn-primary flex-1">See all your gifts</Link>
              <Link href="/campaigns" className="btn-secondary flex-1">Explore campaigns</Link>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
