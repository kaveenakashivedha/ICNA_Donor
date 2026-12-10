import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { requireDonor } from "~/server/auth";
import { giftSummary } from "~/server/give-data";
import { ThankYou } from "~/components/thank-you";
import { param, type SearchParams } from "~/lib/form";

export const metadata: Metadata = { title: "Thank you" };

export default async function PortalThankYouPage({ searchParams }: { searchParams: SearchParams }) {
  const donor = await requireDonor();
  const ref = param(await searchParams, "ref");
  const gift = ref ? await giftSummary(ref, donor.id) : null;
  if (!gift) notFound();
  return (
    <div className="py-4">
      <ThankYou gift={gift} signedIn />
    </div>
  );
}
