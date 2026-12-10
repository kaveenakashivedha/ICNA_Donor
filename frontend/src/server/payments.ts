import { randomBytes } from "node:crypto";

export type CardInput = { number: string; expiry: string; cvc: string; name: string };

export type ChargeResult =
  | { ok: true; providerRef: string; brand: string; last4: string; feeCents: number }
  | { ok: false; reason: string; brand?: string; last4?: string };

const DECLINE_CARDS = new Set(["4000000000000002"]);

export function cardBrand(number: string) {
  if (/^4/.test(number)) return "Visa";
  if (/^(5[1-5]|2[2-7])/.test(number)) return "Mastercard";
  if (/^3[47]/.test(number)) return "Amex";
  if (/^6(011|5)/.test(number)) return "Discover";
  return "Card";
}

function luhn(number: string) {
  let sum = 0;
  let double = false;
  for (let i = number.length - 1; i >= 0; i--) {
    let d = Number(number[i]);
    if (double) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
    double = !double;
  }
  return sum % 10 === 0;
}

export function parseCard(card: CardInput) {
  const number = card.number.replace(/\D/g, "");
  const match = card.expiry.replace(/\s/g, "").match(/^(\d{1,2})\/(\d{2}|\d{4})$/);
  if (number.length < 13 || number.length > 19 || !luhn(number)) return { error: "Check the card number." } as const;
  if (!match) return { error: "Enter the expiry as MM/YY." } as const;
  const expMonth = Number(match[1]);
  const expYear = match[2]!.length === 2 ? 2000 + Number(match[2]) : Number(match[2]);
  const now = new Date();
  if (expMonth < 1 || expMonth > 12 || expYear < now.getFullYear() || (expYear === now.getFullYear() && expMonth < now.getMonth() + 1)) {
    return { error: "This card has expired." } as const;
  }
  if (!/^\d{3,4}$/.test(card.cvc)) return { error: "Enter the 3 or 4 digit security code." } as const;
  return { number, expMonth, expYear, brand: cardBrand(number), last4: number.slice(-4) } as const;
}

export function processingFee(amountCents: number, percent: number, fixedCents: number) {
  return Math.round((amountCents * percent) / 100) + fixedCents;
}

export function providerRef(prefix = "pi") {
  return `${prefix}_${randomBytes(9).toString("hex")}`;
}

export async function charge(opts: {
  amountCents: number;
  card: { number?: string; brand: string; last4: string };
  feePercent: number;
  feeFixedCents: number;
}): Promise<ChargeResult> {
  if (opts.card.number && DECLINE_CARDS.has(opts.card.number)) {
    return { ok: false, reason: "The card was declined by the issuing bank.", brand: opts.card.brand, last4: opts.card.last4 };
  }
  return {
    ok: true,
    providerRef: providerRef(),
    brand: opts.card.brand,
    last4: opts.card.last4,
    feeCents: processingFee(opts.amountCents, opts.feePercent, opts.feeFixedCents),
  };
}

export async function refund(providerReference: string | null) {
  return { ok: true as const, refundRef: providerRef("re"), original: providerReference };
}
