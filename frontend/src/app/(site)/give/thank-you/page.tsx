import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { giftSummary } from "~/server/give-data";
import { ThankYou } from "~/components/thank-you";
import { param, type SearchParams } from "~/lib/form";

export const metadata: Metadata = { title: "Thank you" };
export const dynamic = "force-dynamic";

export default async function ThankYouPage({ searchParams }: { searchParams: SearchParams }) {
  const ref = param(await searchParams, "ref");
  const gift = ref ? await giftSummary(ref) : null;
  if (!gift || Date.now() - gift.receivedAt.getTime() > 60 * 60 * 1000) notFound();
  return (
    <div className="bg-canvas py-12">
      <div className="container-page">
        <ThankYou gift={gift} signedIn={false} />
      </div>
    </div>
  );
}
