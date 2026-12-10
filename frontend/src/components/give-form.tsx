"use client";

import { useActionState, useMemo, useState } from "react";
import { giveAction, type GiveState } from "~/app/actions/give";

export type GiveOrg = {
  id: number;
  slug: string;
  name: string;
  color: string;
  feePercent: number;
  feeFixedCents: number;
  designations: { id: number; name: string; description: string | null; taxDeductible: boolean }[];
  campaigns: { id: number; slug: string; title: string }[];
};

type Props = {
  orgs: GiveOrg[];
  defaults: { org?: string; campaign?: string; frequency?: string; amount?: string };
  donor: { firstName: string; lastName: string; email: string } | null;
  cards: { id: number; brand: string; last4: string; expMonth: number; expYear: number; isDefault: boolean }[];
};

const PRESETS = [25, 50, 100, 250, 500];
const FREQS = [
  { value: "ONCE", label: "One-time" },
  { value: "MONTHLY", label: "Monthly" },
  { value: "QUARTERLY", label: "Quarterly" },
  { value: "ANNUALLY", label: "Yearly" },
];

const usd = (cents: number) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(cents / 100);

function Section({ step, title, children }: { step: number; title: string; children: React.ReactNode }) {
  return (
    <fieldset className="card card-pad">
      <legend className="sr-only">{title}</legend>
      <p className="mb-4 flex items-center gap-2.5 text-[15px] font-semibold">
        <span className="grid h-6 w-6 place-items-center rounded-full bg-brand-700 text-[12px] font-bold text-white">{step}</span>
        {title}
      </p>
      {children}
    </fieldset>
  );
}

const pill = (active: boolean) =>
  `flex h-11 items-center justify-center rounded-lg border text-[14px] font-medium transition-colors cursor-pointer select-none ${
    active ? "border-brand-700 bg-brand-700 text-white" : "border-line bg-white text-ink hover:border-ink-faint"
  }`;

export function GiveForm({ orgs, defaults, donor, cards }: Props) {
  const [state, action, pending] = useActionState<GiveState, FormData>(giveAction, {});
  const initialOrg = orgs.find((o) => o.slug === defaults.org) ?? orgs[0]!;
  const [orgId, setOrgId] = useState(initialOrg.id);
  const org = orgs.find((o) => o.id === orgId) ?? orgs[0]!;
  const initialCampaign = initialOrg.campaigns.find((c) => c.slug === defaults.campaign);
  const [campaignId, setCampaignId] = useState<number | "">(initialCampaign?.id ?? "");
  const [designationId, setDesignationId] = useState(org.designations[0]?.id ?? 0);
  const [frequency, setFrequency] = useState(FREQS.some((f) => f.value === defaults.frequency) ? defaults.frequency! : "ONCE");
  const defaultAmount = Number(defaults.amount);
  const [preset, setPreset] = useState<number | "other">(PRESETS.includes(defaultAmount) ? defaultAmount : defaultAmount > 0 ? "other" : 100);
  const [other, setOther] = useState(defaultAmount > 0 && !PRESETS.includes(defaultAmount) ? String(defaultAmount) : "");
  const [coverFee, setCoverFee] = useState(true);
  const [dedication, setDedication] = useState("NONE");
  const [savedCard, setSavedCard] = useState(String(cards.find((c) => c.isDefault)?.id ?? cards[0]?.id ?? "new"));

  const amountCents = preset === "other" ? Math.round((Number(other.replace(/[$,]/g, "")) || 0) * 100) : preset * 100;
  const fee = useMemo(
    () => (amountCents > 0 ? Math.round((amountCents * org.feePercent) / 100) + org.feeFixedCents : 0),
    [amountCents, org.feePercent, org.feeFixedCents],
  );
  const total = amountCents + (coverFee ? fee : 0);
  const designation = org.designations.find((d) => d.id === designationId);
  const newCard = !donor || savedCard === "new";

  const chooseOrg = (id: number) => {
    const next = orgs.find((o) => o.id === id)!;
    setOrgId(id);
    setCampaignId("");
    setDesignationId(next.designations[0]?.id ?? 0);
  };

  return (
    <form action={action} className="grid gap-6 lg:grid-cols-[1fr_340px]">
      <div className="space-y-5">
        <Section step={1} title="Choose a cause">
          <input type="hidden" name="organizationId" value={org.id} />
          <div className="grid gap-2 sm:grid-cols-2">
            {orgs.map((o) => (
              <label key={o.id} className={`flex cursor-pointer items-center gap-3 rounded-lg border p-3 transition-colors ${o.id === org.id ? "border-brand-700 bg-brand-50/60 ring-1 ring-brand-700" : "border-line hover:border-ink-faint"}`}>
                <input type="radio" name="org" className="sr-only" checked={o.id === org.id} onChange={() => chooseOrg(o.id)} />
                <span className="h-8 w-8 shrink-0 rounded-lg" style={{ backgroundColor: o.color }} aria-hidden="true" />
                <span className="text-[14px] font-medium">{o.name}</span>
              </label>
            ))}
          </div>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="campaignId" className="label">Campaign or program</label>
              <select id="campaignId" name="campaignId" className="input" value={campaignId} onChange={(e) => setCampaignId(e.target.value ? Number(e.target.value) : "")}>
                <option value="">Where it's needed most</option>
                {org.campaigns.map((c) => (
                  <option key={c.id} value={c.id}>{c.title}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="designationId" className="label">Gift designation</label>
              <select id="designationId" name="designationId" className="input" value={designationId} onChange={(e) => setDesignationId(Number(e.target.value))}>
                {org.designations.map((d) => (
                  <option key={d.id} value={d.id}>{d.name}</option>
                ))}
              </select>
              {designation?.description && <p className="hint">{designation.description}</p>}
            </div>
          </div>
        </Section>

        <Section step={2} title="Your gift">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" role="radiogroup" aria-label="How often">
            {FREQS.map((f) => (
              <label key={f.value} className={pill(frequency === f.value)}>
                <input type="radio" name="frequency" value={f.value} checked={frequency === f.value} onChange={() => setFrequency(f.value)} className="sr-only" />
                {f.label}
              </label>
            ))}
          </div>
          <div className="mt-4 grid grid-cols-3 gap-2 sm:grid-cols-6" role="radiogroup" aria-label="Amount">
            {PRESETS.map((p) => (
              <label key={p} className={pill(preset === p)}>
                <input type="radio" name="amount" value={p} checked={preset === p} onChange={() => setPreset(p)} className="sr-only" />
                ${p}
              </label>
            ))}
            <label className={pill(preset === "other")}>
              <input type="radio" name="amount" value="other" checked={preset === "other"} onChange={() => setPreset("other")} className="sr-only" />
              Other
            </label>
          </div>
          {preset === "other" && (
            <div className="relative mt-3 max-w-xs">
              <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-muted">$</span>
              <input name="otherAmount" inputMode="decimal" autoFocus value={other} onChange={(e) => setOther(e.target.value)} className="input pl-7" placeholder="Amount" aria-label="Other amount" />
            </div>
          )}
          <label className="mt-4 flex cursor-pointer items-start gap-3 rounded-lg bg-canvas p-3">
            <input type="checkbox" name="coverFee" checked={coverFee} onChange={(e) => setCoverFee(e.target.checked)} className="mt-0.5 h-4 w-4 accent-brand-700" />
            <span className="text-[13px]">
              <span className="font-medium">Add {usd(fee)} to cover processing fees</span>
              <span className="block text-ink-muted">So {org.name} receives the full {amountCents ? usd(amountCents) : "amount"}.</span>
            </span>
          </label>
          <div className="mt-4 grid gap-4 sm:grid-cols-[180px_1fr]">
            <div>
              <label htmlFor="dedication" className="label">Dedicate this gift</label>
              <select id="dedication" name="dedication" className="input" value={dedication} onChange={(e) => setDedication(e.target.value)}>
                <option value="NONE">No dedication</option>
                <option value="HONOR">In honor of</option>
                <option value="MEMORY">In memory of</option>
              </select>
            </div>
            {dedication !== "NONE" && (
              <div>
                <label htmlFor="dedicationName" className="label">Name</label>
                <input id="dedicationName" name="dedicationName" className="input" required maxLength={200} />
              </div>
            )}
          </div>
          <div className="mt-4">
            <label htmlFor="comment" className="label">Message to the organization <span className="font-normal text-ink-faint">(optional)</span></label>
            <textarea id="comment" name="comment" rows={2} maxLength={500} className="input" />
          </div>
          <label className="mt-3 flex items-center gap-2 text-[13px]">
            <input type="checkbox" name="anonymous" className="h-4 w-4 accent-brand-700" />
            Don't show my name on the campaign page
          </label>
        </Section>

        <Section step={3} title={donor ? "Payment" : "Your details & payment"}>
          {!donor && (
            <div className="mb-5 grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="firstName" className="label">First name</label>
                <input id="firstName" name="firstName" className="input" required autoComplete="given-name" />
              </div>
              <div>
                <label htmlFor="lastName" className="label">Last name</label>
                <input id="lastName" name="lastName" className="input" required autoComplete="family-name" />
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="email" className="label">Email for your receipt</label>
                <input id="email" name="email" type="email" className="input" required autoComplete="email" />
                <p className="hint">Use this email to sign in later and see every gift and receipt.</p>
              </div>
            </div>
          )}
          {donor && cards.length > 0 && (
            <div className="mb-4 space-y-2">
              {cards.map((c) => (
                <label key={c.id} className={`flex cursor-pointer items-center gap-3 rounded-lg border p-3 ${savedCard === String(c.id) ? "border-brand-700 ring-1 ring-brand-700" : "border-line"}`}>
                  <input type="radio" name="savedCard" value={c.id} checked={savedCard === String(c.id)} onChange={() => setSavedCard(String(c.id))} className="h-4 w-4 accent-brand-700" />
                  <span className="text-[14px] font-medium">{c.brand} •••• {c.last4}</span>
                  <span className="ml-auto text-[12px] text-ink-muted">Expires {String(c.expMonth).padStart(2, "0")}/{String(c.expYear).slice(-2)}</span>
                </label>
              ))}
              <label className={`flex cursor-pointer items-center gap-3 rounded-lg border p-3 ${savedCard === "new" ? "border-brand-700 ring-1 ring-brand-700" : "border-line"}`}>
                <input type="radio" name="savedCard" value="new" checked={savedCard === "new"} onChange={() => setSavedCard("new")} className="h-4 w-4 accent-brand-700" />
                <span className="text-[14px] font-medium">Use a new card</span>
              </label>
            </div>
          )}
          {newCard && (
            <div className="grid gap-4 sm:grid-cols-[1fr_110px_90px]">
              <div className="sm:col-span-3">
                <label htmlFor="cardName" className="label">Name on card</label>
                <input id="cardName" name="cardName" className="input" required autoComplete="cc-name" />
              </div>
              <div>
                <label htmlFor="cardNumber" className="label">Card number</label>
                <input id="cardNumber" name="cardNumber" inputMode="numeric" className="input num" required autoComplete="cc-number" placeholder="4242 4242 4242 4242" />
              </div>
              <div>
                <label htmlFor="cardExpiry" className="label">Expiry</label>
                <input id="cardExpiry" name="cardExpiry" className="input num" required autoComplete="cc-exp" placeholder="MM/YY" />
              </div>
              <div>
                <label htmlFor="cardCvc" className="label">CVC</label>
                <input id="cardCvc" name="cardCvc" inputMode="numeric" className="input num" required autoComplete="cc-csc" placeholder="123" />
              </div>
              {donor && (
                <label className="flex items-center gap-2 text-[13px] sm:col-span-3">
                  <input type="checkbox" name="saveCard" defaultChecked className="h-4 w-4 accent-brand-700" />
                  Save this card for future gifts
                </label>
              )}
            </div>
          )}
          <p className="mt-4 text-[12px] text-ink-muted">Test mode: any valid card number works. Use 4000 0000 0000 0002 to see a declined payment.</p>
        </Section>
      </div>

      <aside className="lg:sticky lg:top-24 lg:self-start">
        <div className="card card-pad">
          <p className="text-[13px] font-semibold text-ink-soft">Summary</p>
          <dl className="num mt-4 space-y-2.5 text-[13px]">
            <div className="flex justify-between gap-3">
              <dt className="text-ink-muted">Organization</dt>
              <dd className="text-right font-medium">{org.name}</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-ink-muted">Designation</dt>
              <dd className="text-right">{designation?.name}</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-ink-muted">Gift</dt>
              <dd>{usd(amountCents)}</dd>
            </div>
            {coverFee && (
              <div className="flex justify-between gap-3">
                <dt className="text-ink-muted">Processing fee</dt>
                <dd>{usd(fee)}</dd>
              </div>
            )}
            <div className="flex justify-between gap-3 border-t border-line pt-3 text-[15px]">
              <dt className="font-semibold">Total {frequency !== "ONCE" && <span className="font-normal text-ink-muted">{FREQS.find((f) => f.value === frequency)?.label.toLowerCase()}</span>}</dt>
              <dd className="font-bold">{usd(total)}</dd>
            </div>
          </dl>
          {designation && !designation.taxDeductible && (
            <p className="mt-3 rounded-lg bg-sun-50 px-3 py-2 text-[12px] text-sun-700">Gifts to this designation are not tax-deductible, so no tax receipt is issued.</p>
          )}
          {state.error && (
            <p role="alert" className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-[13px] text-red-800">
              {state.error}
            </p>
          )}
          <button type="submit" disabled={pending || amountCents <= 0} className="btn-primary mt-5 h-11 w-full">
            {pending ? "Processing…" : `Give ${usd(total)}${frequency !== "ONCE" ? ` ${FREQS.find((f) => f.value === frequency)?.label.toLowerCase()}` : ""}`}
          </button>
          <p className="mt-3 text-center text-[12px] text-ink-muted">You'll get an email receipt right away.</p>
        </div>
      </aside>
    </form>
  );
}
