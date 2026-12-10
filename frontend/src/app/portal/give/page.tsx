import type { Metadata } from "next";
import { db } from "~/server/db";
import { requireDonor } from "~/server/auth";
import { giveOrgs } from "~/server/give-data";
import { GiveForm } from "~/components/give-form";
import { PageHeader } from "~/components/ui";
import { param, type SearchParams } from "~/lib/form";

export const metadata: Metadata = { title: "Give now" };

export default async function PortalGivePage({ searchParams }: { searchParams: SearchParams }) {
  const donor = await requireDonor();
  const sp = await searchParams;
  const [orgs, cards] = await Promise.all([
    giveOrgs(),
    db.paymentCard.findMany({ where: { donorId: donor.id }, orderBy: [{ isDefault: "desc" }, { createdAt: "desc" }] }),
  ]);
  return (
    <>
      <PageHeader title="Give now" description="Choose an organization and a cause. Your receipt goes to your portal and your email." />
      <GiveForm
        orgs={orgs}
        defaults={{ org: param(sp, "org"), campaign: param(sp, "campaign"), frequency: param(sp, "frequency"), amount: param(sp, "amount") }}
        donor={{ firstName: donor.firstName, lastName: donor.lastName, email: donor.email }}
        cards={cards.map((c) => ({ id: c.id, brand: c.brand, last4: c.last4, expMonth: c.expMonth, expYear: c.expYear, isDefault: c.isDefault }))}
      />
    </>
  );
}
