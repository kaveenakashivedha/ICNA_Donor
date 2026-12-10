import { randomInt } from "node:crypto";
import type { Dedication, Frequency, PaymentMethod, Prisma } from "@prisma/client";
import { db } from "~/server/db";
import { publish, kickOutbox } from "~/server/outbox";
import { charge, refund as refundPayment, type CardInput, parseCard, processingFee, providerRef } from "~/server/payments";
import { addPeriod, money, date, FREQUENCY_UNIT } from "~/lib/format";

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export function code(length: number) {
  let out = "";
  for (let i = 0; i < length; i++) out += ALPHABET[randomInt(ALPHABET.length)];
  return out;
}

export const giftReference = () => `GFT-${new Date().getFullYear()}-${code(6)}`;
const receiptNumber = (orgSlug: string, year: number) => `${orgSlug.slice(0, 3).toUpperCase()}-${year}-${code(6)}`;
const statementNumber = (orgSlug: string, year: number) => `${orgSlug.slice(0, 3).toUpperCase()}-S${year}-${code(5)}`;

export type GiftInput = {
  email: string;
  firstName: string;
  lastName: string;
  organizationId: number;
  campaignId: number | null;
  designationId: number;
  amountCents: number;
  frequency: Frequency | "ONCE";
  coverFee: boolean;
  dedication: Dedication;
  dedicationName: string | null;
  isAnonymous: boolean;
  comment: string | null;
  savedCardId: number | null;
  card: CardInput | null;
  saveCard: boolean;
};

export type GiftResult = { ok: true; reference: string } | { ok: false; error: string };

export async function issueReceipt(tx: Prisma.TransactionClient, donationId: number) {
  const donation = await tx.donation.findUniqueOrThrow({
    where: { id: donationId },
    include: { organization: true, designation: true, donor: true, receipt: true },
  });
  if (donation.receipt || donation.status !== "SUCCEEDED" || !donation.designation.taxDeductible) return null;
  const receipt = await tx.taxReceipt.create({
    data: {
      number: receiptNumber(donation.organization.slug, donation.receivedAt.getFullYear()),
      donationId: donation.id,
      donorId: donation.donorId,
      organizationId: donation.organizationId,
      amountCents: donation.amountCents + donation.feeCoveredCents,
    },
  });
  await publish(tx, "TaxReceiptIssued", "TaxReceipt", receipt.number, {
    receipt: receipt.number,
    donation: donation.reference,
    email: donation.donor.email,
    template: "tax_receipt",
    vars: {
      name: donation.donor.firstName,
      organization: donation.organization.name,
      amount: money(receipt.amountCents, { cents: true }),
      receipt: receipt.number,
      date: date(donation.receivedAt),
    },
  }, ["DOCUMENTS", "EMAIL"]);
  return receipt;
}

export async function createGift(input: GiftInput): Promise<GiftResult> {
  const org = await db.organization.findFirst({ where: { id: input.organizationId, isActive: true } });
  if (!org) return { ok: false, error: "Choose an organization to support." };
  const designation = await db.designation.findFirst({ where: { id: input.designationId, organizationId: org.id, isActive: true } });
  if (!designation) return { ok: false, error: "Choose where your gift should go." };
  if (input.campaignId) {
    const campaign = await db.campaign.findFirst({ where: { id: input.campaignId, organizationId: org.id, status: "ACTIVE" } });
    if (!campaign) return { ok: false, error: "That campaign is no longer accepting gifts." };
  }
  if (input.amountCents < 500) return { ok: false, error: "The minimum gift is $5." };
  if (input.amountCents > 5_000_000) return { ok: false, error: "For gifts over $50,000 please contact the organization directly." };

  const email = input.email.trim().toLowerCase();
  const donor = await db.donor.upsert({
    where: { email },
    update: {},
    create: { email, firstName: input.firstName.trim(), lastName: input.lastName.trim() },
  });

  let cardInfo: { number?: string; brand: string; last4: string; expMonth: number; expYear: number; savedId: number | null };
  if (input.savedCardId) {
    const saved = await db.paymentCard.findFirst({ where: { id: input.savedCardId, donorId: donor.id } });
    if (!saved) return { ok: false, error: "Choose a saved card or enter a new one." };
    cardInfo = { brand: saved.brand, last4: saved.last4, expMonth: saved.expMonth, expYear: saved.expYear, savedId: saved.id };
  } else {
    if (!input.card) return { ok: false, error: "Enter your card details." };
    const parsed = parseCard(input.card);
    if ("error" in parsed) return { ok: false, error: parsed.error ?? "Check your card details." };
    cardInfo = { number: parsed.number, brand: parsed.brand, last4: parsed.last4, expMonth: parsed.expMonth, expYear: parsed.expYear, savedId: null };
  }

  const feePercent = Number(org.feePercent);
  const feeCoveredCents = input.coverFee ? processingFee(input.amountCents, feePercent, org.feeFixedCents) : 0;
  const total = input.amountCents + feeCoveredCents;
  const result = await charge({ amountCents: total, card: cardInfo, feePercent, feeFixedCents: org.feeFixedCents });
  const reference = giftReference();
  const recurring = input.frequency !== "ONCE";

  if (!result.ok) {
    await db.donation.create({
      data: {
        reference,
        donorId: donor.id,
        organizationId: org.id,
        campaignId: input.campaignId,
        designationId: designation.id,
        amountCents: input.amountCents,
        feeCoveredCents,
        method: "CARD",
        source: "ONLINE",
        status: "FAILED",
        cardBrand: cardInfo.brand,
        cardLast4: cardInfo.last4,
        failureReason: result.reason,
      },
    });
    return { ok: false, error: `${result.reason} No money was taken. Try another card.` };
  }

  await db.$transaction(async (tx) => {
    let cardId = cardInfo.savedId;
    if (!cardId && (input.saveCard || recurring)) {
      const hasDefault = await tx.paymentCard.count({ where: { donorId: donor.id, isDefault: true } });
      const card = await tx.paymentCard.create({
        data: {
          donorId: donor.id,
          brand: cardInfo.brand,
          last4: cardInfo.last4,
          expMonth: cardInfo.expMonth,
          expYear: cardInfo.expYear,
          isDefault: hasDefault === 0,
          providerRef: providerRef("pm"),
        },
      });
      cardId = card.id;
    }
    let planId: number | null = null;
    if (recurring) {
      const plan = await tx.recurringPlan.create({
        data: {
          donorId: donor.id,
          organizationId: org.id,
          campaignId: input.campaignId,
          designationId: designation.id,
          cardId,
          amountCents: input.amountCents,
          frequency: input.frequency as Frequency,
          nextChargeAt: addPeriod(new Date(), input.frequency),
        },
      });
      planId = plan.id;
    }
    const donation = await tx.donation.create({
      data: {
        reference,
        donorId: donor.id,
        organizationId: org.id,
        campaignId: input.campaignId,
        designationId: designation.id,
        planId,
        amountCents: input.amountCents,
        feeCoveredCents,
        processingFeeCents: result.feeCents,
        method: "CARD",
        source: recurring ? "RECURRING" : "ONLINE",
        status: "SUCCEEDED",
        cardBrand: result.brand,
        cardLast4: result.last4,
        providerRef: result.providerRef,
        dedication: input.dedication,
        dedicationName: input.dedication === "NONE" ? null : input.dedicationName,
        isAnonymous: input.isAnonymous,
        comment: input.comment,
      },
    });
    await tx.orgFollow.upsert({
      where: { donorId_organizationId: { donorId: donor.id, organizationId: org.id } },
      update: {},
      create: { donorId: donor.id, organizationId: org.id },
    });
    await tx.notification.create({
      data: {
        donorId: donor.id,
        title: `Thank you for your gift to ${org.name}`,
        body: `${money(total, { cents: true })}${recurring ? ` ${FREQUENCY_UNIT[input.frequency]}` : ""} · ${designation.name}`,
        href: `/portal/donations?ref=${reference}`,
      },
    });
    await publish(tx, "DonationConfirmed", "Donation", reference, {
      reference,
      organization: org.slug,
      donorEmail: donor.email,
      amountCents: total,
      email: donor.email,
      template: "gift_thank_you",
      vars: {
        name: donor.firstName,
        organization: org.name,
        amount: money(total, { cents: true }),
        reference,
        designation: designation.name,
      },
    }, ["CRM", "EMAIL"]);
    await issueReceipt(tx, donation.id);
  });
  kickOutbox();
  return { ok: true, reference };
}

export type OfflineInput = {
  email: string;
  firstName: string;
  lastName: string;
  organizationId: number;
  campaignId: number | null;
  designationId: number;
  amountCents: number;
  method: PaymentMethod;
  checkNumber: string | null;
  receivedAt: Date;
  comment: string | null;
};

export async function submitOffline(input: OfflineInput, staff: { id: number; email: string }) {
  const email = input.email.trim().toLowerCase();
  const donor = await db.donor.upsert({
    where: { email },
    update: {},
    create: { email, firstName: input.firstName.trim(), lastName: input.lastName.trim() },
  });
  const reference = giftReference();
  await db.$transaction(async (tx) => {
    await tx.donation.create({
      data: {
        reference,
        donorId: donor.id,
        organizationId: input.organizationId,
        campaignId: input.campaignId,
        designationId: input.designationId,
        amountCents: input.amountCents,
        method: input.method,
        source: "OFFLINE",
        status: "PENDING_REVIEW",
        checkNumber: input.checkNumber,
        receivedAt: input.receivedAt,
        comment: input.comment,
        submittedById: staff.id,
      },
    });
    await publish(tx, "OfflineDonationSubmitted", "Donation", reference, { reference, amountCents: input.amountCents, method: input.method }, ["CRM"]);
    await tx.auditLog.create({
      data: { staffId: staff.id, actor: staff.email, action: "Submitted offline gift", entity: "Donation", entityId: reference, detail: money(input.amountCents) },
    });
  });
  kickOutbox();
  return reference;
}

export async function reviewOffline(donationId: number, approve: boolean, note: string | null, staff: { id: number; email: string }) {
  await db.$transaction(async (tx) => {
    const donation = await tx.donation.findUniqueOrThrow({ where: { id: donationId }, include: { donor: true, organization: true } });
    if (donation.status !== "PENDING_REVIEW") throw new Error("This gift has already been reviewed.");
    if (approve && donation.submittedById === staff.id) throw new Error("A second finance administrator must approve gifts you submitted.");
    await tx.donation.update({
      where: { id: donationId },
      data: { status: approve ? "SUCCEEDED" : "REJECTED", reviewedById: staff.id, reviewedAt: new Date(), reviewNote: note },
    });
    await tx.auditLog.create({
      data: { staffId: staff.id, actor: staff.email, action: approve ? "Approved offline gift" : "Rejected offline gift", entity: "Donation", entityId: donation.reference, detail: note },
    });
    if (approve) {
      await tx.orgFollow.upsert({
        where: { donorId_organizationId: { donorId: donation.donorId, organizationId: donation.organizationId } },
        update: {},
        create: { donorId: donation.donorId, organizationId: donation.organizationId },
      });
      await tx.notification.create({
        data: {
          donorId: donation.donorId,
          title: `${donation.organization.name} recorded your gift`,
          body: `${money(donation.amountCents, { cents: true })} received on ${date(donation.receivedAt)}.`,
          href: `/portal/donations?ref=${donation.reference}`,
        },
      });
      await publish(tx, "DonationConfirmed", "Donation", donation.reference, { reference: donation.reference, amountCents: donation.amountCents }, ["CRM"]);
      await issueReceipt(tx, donation.id);
    }
  });
  kickOutbox();
}

export async function refundDonation(donationId: number, reason: string, staff: { id: number; email: string }) {
  await db.$transaction(async (tx) => {
    const donation = await tx.donation.findUniqueOrThrow({ where: { id: donationId }, include: { donor: true, organization: true, receipt: true } });
    if (donation.status !== "SUCCEEDED") throw new Error("Only completed gifts can be refunded.");
    if (donation.method === "CARD") await refundPayment(donation.providerRef);
    await tx.donation.update({ where: { id: donationId }, data: { status: "REFUNDED", refundedAt: new Date(), refundReason: reason } });
    if (donation.receipt?.status === "ISSUED") {
      await tx.taxReceipt.update({ where: { id: donation.receipt.id }, data: { status: "VOIDED", voidedAt: new Date(), voidReason: `Refunded: ${reason}` } });
    }
    await tx.auditLog.create({
      data: { staffId: staff.id, actor: staff.email, action: "Refunded gift", entity: "Donation", entityId: donation.reference, detail: reason },
    });
    await publish(tx, "RefundCompleted", "Donation", donation.reference, {
      reference: donation.reference,
      email: donation.donor.email,
      template: "refund_completed",
      vars: { name: donation.donor.firstName, organization: donation.organization.name, amount: money(donation.amountCents + donation.feeCoveredCents, { cents: true }), reference: donation.reference },
    }, donation.method === "CARD" ? ["PAYMENTS", "CRM", "EMAIL"] : ["CRM", "EMAIL"]);
  });
  kickOutbox();
}

export async function chargeDuePlans(now = new Date()) {
  const due = await db.recurringPlan.findMany({
    where: { status: "ACTIVE", nextChargeAt: { lte: now } },
    include: { card: true, organization: true, donor: true, designation: true },
    take: 200,
  });
  let charged = 0;
  let failed = 0;
  for (const plan of due) {
    const reference = giftReference();
    const result = plan.card
      ? await charge({ amountCents: plan.amountCents, card: plan.card, feePercent: Number(plan.organization.feePercent), feeFixedCents: plan.organization.feeFixedCents })
      : ({ ok: false, reason: "No card on file." } as const);
    await db.$transaction(async (tx) => {
      const donation = await tx.donation.create({
        data: {
          reference,
          donorId: plan.donorId,
          organizationId: plan.organizationId,
          campaignId: plan.campaignId,
          designationId: plan.designationId,
          planId: plan.id,
          amountCents: plan.amountCents,
          processingFeeCents: result.ok ? result.feeCents : 0,
          method: "CARD",
          source: "RECURRING",
          status: result.ok ? "SUCCEEDED" : "FAILED",
          cardBrand: plan.card?.brand,
          cardLast4: plan.card?.last4,
          providerRef: result.ok ? result.providerRef : null,
          failureReason: result.ok ? null : result.reason,
        },
      });
      await tx.recurringPlan.update({ where: { id: plan.id }, data: { nextChargeAt: addPeriod(plan.nextChargeAt ?? now, plan.frequency) } });
      if (result.ok) {
        await publish(tx, "DonationConfirmed", "Donation", reference, { reference, amountCents: plan.amountCents, recurring: true }, ["CRM"]);
        await issueReceipt(tx, donation.id);
      } else {
        await tx.notification.create({
          data: {
            donorId: plan.donorId,
            title: "Your recurring gift didn't go through",
            body: `We couldn't charge ${money(plan.amountCents)} for ${plan.organization.name}. Update your card to keep it going.`,
            href: "/portal/recurring",
          },
        });
        await publish(tx, "RecurringPaymentFailed", "RecurringPlan", plan.id, {
          email: plan.donor.email,
          template: "recurring_failed",
          vars: { name: plan.donor.firstName, organization: plan.organization.name, amount: money(plan.amountCents) },
        }, ["EMAIL"]);
      }
    });
    if (result.ok) charged++;
    else failed++;
  }
  kickOutbox();
  return { charged, failed };
}

export async function generateStatements(year: number, organizationId: number | undefined) {
  const start = new Date(year, 0, 1);
  const end = new Date(year + 1, 0, 1);
  const groups = await db.donation.groupBy({
    by: ["donorId", "organizationId"],
    where: {
      status: "SUCCEEDED",
      receivedAt: { gte: start, lt: end },
      designation: { taxDeductible: true },
      ...(organizationId ? { organizationId } : {}),
    },
    _sum: { amountCents: true, feeCoveredCents: true },
    _count: { _all: true },
  });
  const orgs = new Map((await db.organization.findMany()).map((o) => [o.id, o]));
  let created = 0;
  let updated = 0;
  for (const g of groups) {
    const total = (g._sum.amountCents ?? 0) + (g._sum.feeCoveredCents ?? 0);
    const org = orgs.get(g.organizationId)!;
    const existing = await db.annualStatement.findUnique({
      where: { donorId_organizationId_year: { donorId: g.donorId, organizationId: g.organizationId, year } },
    });
    await db.$transaction(async (tx) => {
      const statement = existing
        ? await tx.annualStatement.update({ where: { id: existing.id }, data: { totalCents: total, giftCount: g._count._all, issuedAt: new Date() } })
        : await tx.annualStatement.create({
            data: { number: statementNumber(org.slug, year), donorId: g.donorId, organizationId: g.organizationId, year, totalCents: total, giftCount: g._count._all },
          });
      const donor = await tx.donor.findUniqueOrThrow({ where: { id: g.donorId } });
      await tx.notification.create({
        data: { donorId: g.donorId, title: `Your ${year} giving statement from ${org.name} is ready`, body: `${money(total)} across ${g._count._all} gifts.`, href: "/portal/receipts" },
      });
      await publish(tx, "AnnualStatementIssued", "AnnualStatement", statement.number, {
        email: donor.email,
        template: "annual_statement",
        vars: { name: donor.firstName, organization: org.name, year, amount: money(total, { cents: true }) },
      }, ["DOCUMENTS", "EMAIL"]);
    });
    if (existing) updated++;
    else created++;
  }
  kickOutbox();
  return { created, updated };
}
