import type { Metadata } from "next";
import { db } from "~/server/db";
import { requireDonor } from "~/server/auth";
import { addCardAction, defaultCardAction, removeCardAction, updatePreferencesAction, updateProfileAction } from "~/app/actions/portal";
import { Badge, Field, Flash, Icon, PageHeader, Toggle } from "~/components/ui";
import { date } from "~/lib/format";
import { param, type SearchParams } from "~/lib/form";

export const metadata: Metadata = { title: "My profile" };

export default async function ProfilePage({ searchParams }: { searchParams: SearchParams }) {
  const donor = await requireDonor();
  const sp = await searchParams;
  const cards = await db.paymentCard.findMany({ where: { donorId: donor.id }, orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }], include: { _count: { select: { plans: { where: { status: { not: "CANCELLED" } } } } } } });
  const welcome = param(sp, "welcome") === "1";

  return (
    <>
      <PageHeader title="My profile" description={`Signed in as ${donor.email}. Member since ${date(donor.createdAt)}.`} />
      {welcome && <Flash ok="Welcome to Kindred! Add your name and address so organizations can issue your tax receipts correctly." />}
      <Flash ok={param(sp, "ok")} error={param(sp, "error")} />

      <div className="grid gap-6 xl:grid-cols-[1.4fr_1fr]">
        <section className="card card-pad">
          <h2 className="text-[15px] font-semibold">Personal details</h2>
          <p className="mt-1 text-[13px] text-ink-muted">Used on every receipt. Organizations you support see these details.</p>
          <form action={updateProfileAction} className="mt-5 grid gap-4 sm:grid-cols-2">
            <Field label="First name" name="firstName" defaultValue={donor.firstName} required autoComplete="given-name" />
            <Field label="Last name" name="lastName" defaultValue={donor.lastName} required autoComplete="family-name" />
            <Field label="Email" name="emailDisplay" defaultValue={donor.email} disabled hint="Your email is how you sign in. Contact support to change it." className="sm:col-span-2" />
            <Field label="Phone" name="phone" defaultValue={donor.phone ?? ""} autoComplete="tel" />
            <Field label="Country" name="country" defaultValue={donor.country ?? ""} autoComplete="country-name" />
            <Field label="Street address" name="addressLine1" defaultValue={donor.addressLine1 ?? ""} autoComplete="address-line1" className="sm:col-span-2" />
            <Field label="City" name="city" defaultValue={donor.city ?? ""} autoComplete="address-level2" />
            <div className="grid grid-cols-2 gap-4">
              <Field label="State / region" name="region" defaultValue={donor.region ?? ""} autoComplete="address-level1" />
              <Field label="Postal code" name="postalCode" defaultValue={donor.postalCode ?? ""} autoComplete="postal-code" />
            </div>
            <div className="sm:col-span-2">
              <button type="submit" className="btn-primary">Save details</button>
            </div>
          </form>
        </section>

        <div className="space-y-6">
          <section id="preferences" className="card card-pad scroll-mt-24">
            <h2 className="text-[15px] font-semibold">Communication preferences</h2>
            <form action={updatePreferencesAction} className="mt-2 divide-y divide-line">
              <Toggle name="emailUpdates" label="Campaign updates by email" description="News from organizations you support." defaultChecked={donor.emailUpdates} />
              <Toggle name="giftReminders" label="Recurring gift reminders" description="A heads-up three days before a scheduled gift." defaultChecked={donor.giftReminders} />
              <Toggle name="smsUpdates" label="Text messages" description="Event and volunteer shift reminders." defaultChecked={donor.smsUpdates} />
              <Toggle name="paperReceipts" label="Paper receipts by mail" description="Receipts and statements are always in your portal." defaultChecked={donor.paperReceipts} />
              <div className="pt-4">
                <button type="submit" className="btn-secondary">Save preferences</button>
              </div>
            </form>
          </section>

          <section id="payment-methods" className="card card-pad scroll-mt-24">
            <h2 className="text-[15px] font-semibold">Payment methods</h2>
            <p className="mt-1 text-[13px] text-ink-muted">Cards are stored by the payment provider. Kindred keeps only the brand and last four digits.</p>
            <ul className="mt-4 space-y-2">
              {cards.map((c) => (
                <li key={c.id} className="flex flex-wrap items-center gap-3 rounded-lg border border-line p-3">
                  <span className="grid h-8 w-11 place-items-center rounded-md bg-mist text-ink-soft"><Icon name="card" size={18} /></span>
                  <div className="num min-w-0 flex-1 text-[13px]">
                    <p className="font-medium">{c.brand} •••• {c.last4}</p>
                    <p className="text-ink-muted">Expires {String(c.expMonth).padStart(2, "0")}/{c.expYear}{c._count.plans ? ` · pays ${c._count.plans} recurring gift${c._count.plans > 1 ? "s" : ""}` : ""}</p>
                  </div>
                  {c.isDefault ? (
                    <Badge tone="green">Default</Badge>
                  ) : (
                    <form action={defaultCardAction}>
                      <input type="hidden" name="cardId" value={c.id} />
                      <button type="submit" className="btn-ghost btn-sm">Make default</button>
                    </form>
                  )}
                  <form action={removeCardAction}>
                    <input type="hidden" name="cardId" value={c.id} />
                    <button type="submit" className="btn-ghost btn-sm text-red-700 hover:bg-red-50 hover:text-red-800" aria-label={`Remove ${c.brand} ending ${c.last4}`}>Remove</button>
                  </form>
                </li>
              ))}
              {!cards.length && <li className="text-[13px] text-ink-muted">No saved cards yet.</li>}
            </ul>
            <details className="mt-4 rounded-lg border border-dashed border-line p-3">
              <summary className="cursor-pointer text-[13px] font-medium text-brand-700">Add a card</summary>
              <form action={addCardAction} className="mt-3 grid gap-3 sm:grid-cols-[1fr_100px_80px]">
                <Field label="Card number" name="cardNumber" inputMode="numeric" autoComplete="cc-number" required placeholder="4242 4242 4242 4242" />
                <Field label="Expiry" name="cardExpiry" autoComplete="cc-exp" required placeholder="MM/YY" />
                <Field label="CVC" name="cardCvc" inputMode="numeric" autoComplete="cc-csc" required placeholder="123" />
                <div className="sm:col-span-3">
                  <button type="submit" className="btn-secondary">Save card</button>
                </div>
              </form>
            </details>
          </section>
        </div>
      </div>
    </>
  );
}
