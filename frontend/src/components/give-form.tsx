"use client";

import { useActionState, useState } from "react";
import { giveAction } from "~/actions/give";
import { Flash, Icon, type IconName } from "~/components/ui";
import { QUICK_CHOICES, type DesignationOptions, type PaymentMethod } from "~/lib/giving";
import { GIVE_OFFLINE, OFFLINE_METHOD } from "~/lib/offline";

const PRESETS = ["25", "50", "100", "250"];
const FREQUENCIES = [
  { value: "", label: "One time", every: "" },
  { value: "weekly", label: "Weekly", every: "every week" },
  { value: "monthly", label: "Monthly", every: "every month" },
  { value: "annually", label: "Yearly", every: "every year" },
];
// In the order donors see them. E-Transfer and bank deposit happen at the donor's own bank.
const SERVICES: { id: string; name: string; icon: IconName }[] = [
  { id: "stripe", name: "Stripe", icon: "card" },
  { id: "moneris", name: "Moneris", icon: "bank" },
  { id: "zeffy", name: "Zeffy", icon: "wallet" },
  { id: "paypal", name: "PayPal", icon: "wallet" },
  { id: "e_transfer", name: "E-Transfer", icon: "mail" },
  { id: "bank_deposit", name: "Bank deposit", icon: "building" },
];

function Choice({ label, name, options }: { label: string; name: string; options: string[] }) {
  const [value, setValue] = useState("");
  const rest = options.slice(QUICK_CHOICES);
  if (!options.length) return null; // Every choice is hidden
  return (
    <fieldset className="rounded-lg border border-line p-3">
      <legend className="px-1 text-[13px] font-medium">{label}</legend>
      <input type="hidden" name={name} value={value} />
      <div className="space-y-2">
        {options.slice(0, QUICK_CHOICES).map((o) => (
          <button
            key={o}
            type="button"
            aria-pressed={value === o}
            onClick={() => setValue(value === o ? "" : o)}
            className={`block w-full rounded-lg border px-3 py-2 text-left text-[13px] ${value === o ? "border-brand-700 bg-brand-50 font-medium text-brand-800" : "border-line hover:bg-mist"}`}
          >
            {o}
          </button>
        ))}
        {rest.length > 0 && (
          <select aria-label={`More options for ${label}`} value={rest.includes(value) ? value : ""} onChange={(e) => setValue(e.target.value)} className="input">
            <option value="">More options</option>
            {rest.map((o) => <option key={o}>{o}</option>)}
          </select>
        )}
      </div>
    </fieldset>
  );
}

export function GiveForm({ email, options, methods, defaultAmount, defaultFrequency }: { email: string; options: DesignationOptions; methods: PaymentMethod[]; defaultAmount?: string; defaultFrequency?: string }) {
  const [state, action, pending] = useActionState(giveAction, {});
  const [amount, setAmount] = useState(defaultAmount ?? "");
  const [frequency, setFrequency] = useState(FREQUENCIES.some((f) => f.value === defaultFrequency) ? defaultFrequency! : "");
  const [message, setMessage] = useState("");
  const [chosen, setChosen] = useState("");
  // Why a service cannot be chosen, or "" when it can
  const blocked = (id: string) => {
    if (GIVE_OFFLINE.includes(id)) return frequency ? "One-time only" : "";
    const service = methods.find((m) => m.id === id);
    if (!service?.available) return "Not available yet";
    return frequency && !service.recurring ? "One-time only" : "";
  };
  // The donor's choice, or the first service that works for this kind of gift
  const method = (SERVICES.find((s) => s.id === chosen && !blocked(s.id)) ?? SERVICES.find((s) => !blocked(s.id)))?.id ?? "";
  const offline = GIVE_OFFLINE.includes(method) ? OFFLINE_METHOD[method].replace("Bank", "bank") : "";
  const paypal = method === "paypal";

  return (
    <form action={action} className="card card-pad mx-auto max-w-2xl space-y-5">
      <Flash error={state.error} />
      <p className="text-[13px] text-ink-muted">Giving as <span className="font-medium text-ink">{email}</span></p>

      <section>
        <h2 className="text-[15px] font-semibold">How often?</h2>
        <input type="hidden" name="frequency" value={frequency} />
        <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4" role="group" aria-label="How often?">
          {FREQUENCIES.map((f) => (
            <button key={f.value} type="button" aria-pressed={frequency === f.value} onClick={() => setFrequency(f.value)} className={`h-10 rounded-lg border text-[14px] ${frequency === f.value ? "border-brand-700 bg-brand-50 font-medium text-brand-800" : "border-line hover:bg-mist"}`}>
              {f.label}
            </button>
          ))}
        </div>
        {frequency && (
          <p className="mt-2 text-[13px] text-ink-muted">
            Your card is charged today and then {FREQUENCIES.find((f) => f.value === frequency)?.every}. You can change, pause or cancel at any time.
          </p>
        )}
      </section>

      <section>
        <label htmlFor="amount" className="text-[15px] font-semibold">Donation amount (CAD)</label>
        <p className="text-[13px] text-ink-muted">Type any amount, or choose one below.</p>
        <div className="relative mt-3">
          <span className="absolute inset-y-0 left-3 grid place-items-center text-ink-muted">$</span>
          <input id="amount" name="amount" inputMode="decimal" required pattern="[0-9,]+(\.[0-9]{1,2})?" title="An amount such as 25 or 25.50" value={amount} onChange={(e) => setAmount(e.target.value)} className="input num h-12 pl-7 text-[18px] font-semibold" />
        </div>
        <div className="mt-2 grid grid-cols-4 gap-2">
          {PRESETS.map((p) => (
            <button key={p} type="button" aria-pressed={amount === p} onClick={() => setAmount(p)} className={`h-10 rounded-lg border text-[14px] ${amount === p ? "border-brand-700 bg-brand-50 font-medium text-brand-800" : "border-line hover:bg-mist"}`}>
              ${p}
            </button>
          ))}
        </div>
      </section>

      <section>
        <h2 className="text-[15px] font-semibold">Donation preferences</h2>
        <p className="text-[13px] text-ink-muted">Optional. Helps direct and report your gift.</p>
        <div className="mt-3 grid gap-3 sm:grid-cols-3">
          <Choice label="Donate to" name="donate_to" options={options.donate_to} />
          <Choice label="Donation type" name="donation_type" options={options.donation_type} />
          <Choice label="Project" name="project" options={options.project} />
        </div>
        <label htmlFor="message" className="label mt-4">Message or special instruction (optional)</label>
        <textarea id="message" name="message" rows={2} maxLength={1000} value={message} onChange={(e) => setMessage(e.target.value)} className="input" />
      </section>

      <section role="radiogroup" aria-labelledby="services-title" className="rounded-xl border border-line bg-canvas p-4">
        <h2 id="services-title" className="text-[15px] font-semibold">Payment services</h2>
        <p className="text-[13px] text-ink-muted">{frequency ? "Recurring gifts are paid by card, through Stripe." : "Choose a service to complete your donation."}</p>
        <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
          {SERVICES.map((s) => {
            const reason = blocked(s.id);
            const selected = method === s.id;
            return (
              <label key={s.id} className={`flex h-14 items-center gap-2 rounded-lg border px-2.5 text-[14px] font-medium has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-brand-700 ${selected ? "border-brand-700 bg-brand-50 text-brand-800" : reason ? "cursor-not-allowed border-line text-ink-muted" : "cursor-pointer border-line bg-white hover:bg-mist"}`}>
                <input type="radio" name="payment_service" value={s.id} checked={selected} disabled={!!reason} onChange={() => setChosen(s.id)} className="sr-only" />
                <Icon name={s.icon} size={18} />
                <span className="leading-tight">
                  {s.name.replace("-", "\u2011")}{/* Keeps E-Transfer on one line */}
                  {reason && <span className="block text-[11px] font-normal">{reason}</span>}
                </span>
              </label>
            );
          })}
        </div>
        {offline && <p className="mt-3 text-[13px] text-ink-muted">You make the {offline} through your own bank. Next, you record it here so Finance can confirm it.</p>}
      </section>
      <input type="hidden" name="gateway" value={method} />

      <button type="submit" disabled={pending || !method} className="btn-primary h-12 w-full">
        <Icon name={offline ? "file" : paypal ? "external" : "card"} size={17} /> {pending ? (offline ? "Opening…" : "Opening secure payment…") : offline ? `Continue to record your ${offline}` : paypal ? "Continue to PayPal" : "Continue to secure payment"}
      </button>
      <p className="text-center text-[12px] text-ink-muted">{offline ? "No money is taken in this portal for this kind of gift." : `Secure payment processing by ${paypal ? "PayPal" : "Stripe"}. Card details are never stored in this portal.`}</p>
    </form>
  );
}
