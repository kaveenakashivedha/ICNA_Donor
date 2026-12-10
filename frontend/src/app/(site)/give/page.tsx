import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getDonor } from "~/server/auth";
import { giveOrgs } from "~/server/give-data";
import { GiveForm } from "~/components/give-form";
import { param, qs, type SearchParams } from "~/lib/form";

export const metadata: Metadata = { title: "Give" };
export const dynamic = "force-dynamic";

export default async function GivePage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const defaults = { org: param(sp, "org"), campaign: param(sp, "campaign"), frequency: param(sp, "frequency"), amount: param(sp, "amount") };
  if (await getDonor()) redirect(`/portal/give${qs(defaults)}`);
  const orgs = await giveOrgs();
  return (
    <div className="bg-canvas">
      <div className="container-page py-10 sm:py-12">
        <p className="eyebrow">Give</p>
        <h1 className="mt-2 text-[28px] font-bold sm:text-[32px]">Make a gift</h1>
        <p className="mt-2 max-w-2xl text-ink-muted">
          Already give through Kindred? <a href="/sign-in" className="link">Sign in</a> to use a saved card and keep all your receipts together.
        </p>
        <div className="mt-8">
          <GiveForm orgs={orgs} defaults={defaults} donor={null} cards={[]} />
        </div>
      </div>
    </div>
  );
}
