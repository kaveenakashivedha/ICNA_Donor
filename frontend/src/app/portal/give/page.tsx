import type { Metadata } from "next";
import { GiveForm } from "~/components/give-form";
import { Flash, PageHeader } from "~/components/ui";
import { apiGet } from "~/lib/api";
import { accessToken, requireDonor } from "~/lib/auth";
import { param, type SearchParams } from "~/lib/form";
import type { DesignationOptions } from "~/lib/giving";

export const metadata: Metadata = { title: "Give now" };

export default async function GivePage({ searchParams }: { searchParams: SearchParams }) {
  const donor = await requireDonor();
  const sp = await searchParams;
  const options = await apiGet<DesignationOptions>("/api/v1/donations/options/", await accessToken());
  return (
    <>
      <PageHeader title="Make a donation" description="Your generosity helps ICNA serve communities across Canada." />
      {param(sp, "cancelled") && (
        <div className="mx-auto max-w-2xl"><Flash error="The payment was cancelled. You have not been charged." /></div>
      )}
      <GiveForm email={donor.email} options={options} defaultAmount={param(sp, "amount")} defaultFrequency={param(sp, "frequency")} />
    </>
  );
}
