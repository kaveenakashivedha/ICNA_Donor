import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { RefreshWhileWaiting } from "~/components/refresh-while-waiting";
import { Icon } from "~/components/ui";
import { ApiError, apiGet } from "~/lib/api";
import { accessToken, requireDonor } from "~/lib/auth";
import { param, type SearchParams } from "~/lib/form";
import { money } from "~/lib/format";
import type { Payment } from "~/lib/giving";

export const metadata: Metadata = { title: "Your donation" };

export default async function ThankYouPage({ searchParams }: { searchParams: SearchParams }) {
  const donor = await requireDonor();
  const id = param(await searchParams, "payment") ?? "";
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const payment = await apiGet<Payment>(`/api/v1/payments/${id}/`, await accessToken()).catch((error) => {
    if (error instanceof ApiError && error.status === 404) notFound();
    throw error;
  });

  if (payment.status === "pending") {
    return (
      <section className="card card-pad mx-auto max-w-xl text-center">
        <RefreshWhileWaiting />
        <h1 className="text-[22px] font-bold">Confirming your payment…</h1>
        <p className="mt-2 text-ink-muted">This usually takes a few seconds. You can leave this page: a completed gift will appear in My Donations.</p>
        <Link href="/portal/donations" className="btn-secondary mt-5">My donations</Link>
      </section>
    );
  }
  if (payment.status === "failed" || payment.status === "cancelled") {
    return (
      <section className="card card-pad mx-auto max-w-xl text-center">
        <h1 className="text-[22px] font-bold">The payment did not go through</h1>
        <p className="mt-2 text-ink-muted">No donation was recorded.</p>
        <Link href="/portal/give" className="btn-primary mt-5">Try again</Link>
      </section>
    );
  }

  const details = [
    ["Amount", money(payment.amount_cents, { cents: true })],
    ["Donate to", payment.donate_to],
    ["Donation type", payment.donation_type],
    ["Project", payment.project],
  ].filter(([, value]) => value);
  return (
    <section className="card mx-auto max-w-xl overflow-hidden">
      <div className="bg-brand-700 px-6 py-8 text-center text-white">
        <span className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-white/15"><Icon name="heart" size={26} /></span>
        <h1 className="mt-4 text-[24px] font-bold text-white">Thank you{donor.firstName ? `, ${donor.firstName}` : ""}!</h1>
        <p className="mt-1 text-brand-100">Your donation is complete.</p>
      </div>
      <dl className="num divide-y divide-line px-6">
        {details.map(([label, value]) => (
          <div key={label} className="flex justify-between gap-4 py-3"><dt className="text-ink-muted">{label}</dt><dd className="text-right font-medium">{value}</dd></div>
        ))}
      </dl>
      <div className="flex flex-col gap-2 border-t border-line p-6 sm:flex-row">
        <Link href="/portal/donations" className="btn-primary flex-1">My donations</Link>
        <Link href="/portal" className="btn-secondary flex-1">Dashboard</Link>
      </div>
    </section>
  );
}
