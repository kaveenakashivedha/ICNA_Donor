"use server";

import bcrypt from "bcryptjs";
import { randomBytes } from "node:crypto";
import { redirect } from "next/navigation";
import type { CampaignKind, EventStatus, PaymentMethod, PublishStatus, SignupStatus, StaffRole } from "@prisma/client";
import { db } from "~/server/db";
import { ADMIN, FINANCE, VOLUNTEER, audit, canSeeOrg, requireStaff, type Staff } from "~/server/auth";
import { chargeDuePlans, generateStatements, issueReceipt, refundDonation, reviewOffline, submitOffline } from "~/server/giving";
import { kickOutbox, processOutbox, publish, retryEvent } from "~/server/outbox";
import { providerRef } from "~/server/payments";
import { money } from "~/lib/format";
import { bool, cents, int, isEmail, msg, optional, str } from "~/lib/form";

function back(path: string, text: string, kind: "ok" | "error" = "ok"): never {
  redirect(`${path}${path.includes("?") ? "&" : "?"}${kind}=${msg(text)}`);
}

function orgFor(staff: Staff, form: FormData, path: string) {
  const id = staff.organizationId ?? int(form, "organizationId");
  if (!id || !canSeeOrg(staff, id)) back(path, "Choose an organization you manage.", "error");
  return id;
}

function slugify(text: string) {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 80);
}

function when(form: FormData, key: string) {
  const raw = str(form, key, 40);
  const d = raw ? new Date(raw) : null;
  return d && !Number.isNaN(d.getTime()) ? d : null;
}

async function errorText(fn: () => Promise<unknown>) {
  try {
    await fn();
    return null;
  } catch (err) {
    return err instanceof Error ? err.message : "Something went wrong.";
  }
}

async function scopedDonation(staff: Staff, form: FormData, path: string) {
  const id = int(form, "donationId");
  const donation = id ? await db.donation.findUnique({ where: { id } }) : null;
  if (!donation || !canSeeOrg(staff, donation.organizationId)) back(path, "Donation not found.", "error");
  return donation;
}

export async function submitOfflineAction(form: FormData) {
  const staff = await requireStaff(FINANCE);
  const path = "/staff/donations/new";
  const designationId = int(form, "designationId");
  const designation = designationId ? await db.designation.findUnique({ where: { id: designationId } }) : null;
  if (!designation || !canSeeOrg(staff, designation.organizationId)) back(path, "Choose a designation for an organization you manage.", "error");
  const organizationId = designation.organizationId;
  const amountCents = cents(form, "amount");
  const email = str(form, "email", 255).toLowerCase();
  const receivedAt = when(form, "receivedAt");
  const method = str(form, "method") as PaymentMethod;
  if (!isEmail(email)) back(path, "Enter the donor's email address.", "error");
  if (!str(form, "firstName") || !str(form, "lastName")) back(path, "Enter the donor's name.", "error");
  if (!amountCents || amountCents < 100) back(path, "Enter the gift amount.", "error");
  if (!["CHECK", "CASH", "BANK_TRANSFER", "WIRE"].includes(method)) back(path, "Choose how the gift was received.", "error");
  if (!receivedAt || receivedAt > new Date()) back(path, "Enter the date the gift was received.", "error");
  const campaignId = int(form, "campaignId");
  const reference = await submitOffline(
    {
      email,
      firstName: str(form, "firstName", 120),
      lastName: str(form, "lastName", 120),
      organizationId,
      campaignId: campaignId && (await db.campaign.count({ where: { id: campaignId, organizationId } })) ? campaignId : null,
      designationId: designation.id,
      amountCents,
      method,
      checkNumber: optional(form, "checkNumber", 32),
      receivedAt,
      comment: optional(form, "comment", 500),
    },
    staff,
  );
  back("/staff/review", `${money(amountCents)} from ${email} submitted as ${reference}. A second finance administrator needs to approve it.`);
}

export async function reviewAction(form: FormData) {
  const staff = await requireStaff(FINANCE);
  const donation = await scopedDonation(staff, form, "/staff/review");
  const approve = str(form, "decision") === "approve";
  const note = optional(form, "note", 300);
  if (!approve && !note) back("/staff/review", "Add a note explaining why the gift is rejected.", "error");
  const error = await errorText(() => reviewOffline(donation.id, approve, note, staff));
  if (error) back("/staff/review", error, "error");
  back("/staff/review", `${donation.reference} ${approve ? "approved and receipted" : "rejected"}.`);
}

export async function refundAction(form: FormData) {
  const staff = await requireStaff(FINANCE);
  const donation = await scopedDonation(staff, form, "/staff/donations");
  const path = `/staff/donations/${donation.reference}`;
  const reason = str(form, "reason", 255);
  if (!reason) back(path, "Add a reason for the refund.", "error");
  const error = await errorText(() => refundDonation(donation.id, reason, staff));
  if (error) back(path, error, "error");
  back(path, "Refund completed. The receipt was voided and the donor notified.");
}

export async function issueReceiptAction(form: FormData) {
  const staff = await requireStaff(FINANCE);
  const donation = await scopedDonation(staff, form, "/staff/donations");
  const path = `/staff/donations/${donation.reference}`;
  const receipt = await db.$transaction(async (tx) => {
    const r = await issueReceipt(tx, donation.id);
    if (r) await audit(staff, "Issued tax receipt", "TaxReceipt", r.number, donation.reference, tx);
    return r;
  });
  kickOutbox();
  if (!receipt) back(path, "No receipt is due: the gift isn't completed, isn't tax-deductible, or already has one.", "error");
  back(path, `Receipt ${receipt.number} issued and emailed.`);
}

export async function voidReceiptAction(form: FormData) {
  const staff = await requireStaff(FINANCE);
  const donation = await scopedDonation(staff, form, "/staff/donations");
  const path = `/staff/donations/${donation.reference}`;
  const reason = str(form, "reason", 255);
  if (!reason) back(path, "Add a reason for voiding the receipt.", "error");
  const receipt = await db.taxReceipt.findUnique({ where: { donationId: donation.id } });
  if (!receipt || receipt.status === "VOIDED") back(path, "There's no active receipt to void.", "error");
  await db.$transaction(async (tx) => {
    await tx.taxReceipt.update({ where: { id: receipt.id }, data: { status: "VOIDED", voidedAt: new Date(), voidReason: reason } });
    await audit(staff, "Voided tax receipt", "TaxReceipt", receipt.number, reason, tx);
    await publish(tx, "TaxReceiptVoided", "TaxReceipt", receipt.number, { receipt: receipt.number, reason }, ["DOCUMENTS", "CRM"]);
  });
  kickOutbox();
  back(path, `Receipt ${receipt.number} voided.`);
}

export async function generateStatementsAction(form: FormData) {
  const staff = await requireStaff(FINANCE);
  const year = Number(str(form, "year"));
  if (!Number.isInteger(year) || year < 2000 || year > new Date().getFullYear()) back("/staff/receipts", "Choose a valid year.", "error");
  const organizationId = staff.organizationId ?? int(form, "organizationId") ?? undefined;
  const result = await generateStatements(year, organizationId);
  await audit(staff, "Generated annual statements", "AnnualStatement", year, `${result.created} new, ${result.updated} refreshed`);
  back("/staff/receipts", `${year} statements: ${result.created} issued, ${result.updated} refreshed. Donors were notified.`);
}

export async function chargeDuePlansAction() {
  const staff = await requireStaff(FINANCE);
  const result = await chargeDuePlans();
  await audit(staff, "Ran recurring charges", "RecurringPlan", undefined, `${result.charged} charged, ${result.failed} failed`);
  back("/staff/recurring", `Recurring run complete: ${result.charged} charged, ${result.failed} failed.`);
}

export async function staffCancelPlanAction(form: FormData) {
  const staff = await requireStaff(FINANCE);
  const id = int(form, "planId");
  const plan = id ? await db.recurringPlan.findUnique({ where: { id } }) : null;
  if (!plan || !canSeeOrg(staff, plan.organizationId)) back("/staff/recurring", "Plan not found.", "error");
  await db.$transaction(async (tx) => {
    await tx.recurringPlan.update({ where: { id: plan.id }, data: { status: "CANCELLED", cancelledAt: new Date(), nextChargeAt: null } });
    await audit(staff, "Cancelled recurring gift", "RecurringPlan", plan.id, optional(form, "reason") ?? undefined, tx);
    await publish(tx, "RecurringPlanCancelled", "RecurringPlan", plan.id, { by: "staff" }, ["CRM", "PAYMENTS"]);
  });
  kickOutbox();
  back("/staff/recurring", "Recurring gift cancelled.");
}

export async function importPayoutAction(form: FormData) {
  const staff = await requireStaff(FINANCE);
  const organizationId = orgFor(staff, form, "/staff/reconciliation");
  const donations = await db.donation.findMany({ where: { organizationId, method: "CARD", status: "SUCCEEDED", payoutId: null }, select: { id: true, amountCents: true, feeCoveredCents: true, processingFeeCents: true } });
  if (!donations.length) back("/staff/reconciliation", "There are no settled card gifts waiting for a payout.", "error");
  const gross = donations.reduce((s, d) => s + d.amountCents + d.feeCoveredCents, 0);
  const fees = donations.reduce((s, d) => s + d.processingFeeCents, 0);
  const payout = await db.$transaction(async (tx) => {
    const p = await tx.payout.create({
      data: { reference: providerRef("po"), organizationId, arrivalDate: new Date(Date.now() + 2 * 86_400_000), grossCents: gross, feesCents: fees, netCents: gross - fees },
    });
    await tx.donation.updateMany({ where: { id: { in: donations.map((d) => d.id) } }, data: { payoutId: p.id } });
    await audit(staff, "Imported payout", "Payout", p.reference, money(gross - fees), tx);
    return p;
  });
  back("/staff/reconciliation", `Payout ${payout.reference} imported with ${donations.length} gifts.`);
}

export async function reconcilePayoutAction(form: FormData) {
  const staff = await requireStaff(FINANCE);
  const id = int(form, "payoutId");
  const payout = id ? await db.payout.findUnique({ where: { id }, include: { donations: { where: { status: "SUCCEEDED" } } } }) : null;
  if (!payout || !canSeeOrg(staff, payout.organizationId)) back("/staff/reconciliation", "Payout not found.", "error");
  const ledger = payout.donations.reduce((s, d) => s + d.amountCents + d.feeCoveredCents, 0);
  const matches = ledger === payout.grossCents;
  const note = optional(form, "note", 300);
  if (!matches && !note) back("/staff/reconciliation", `The ledger shows ${money(ledger, { cents: true })} but the payout is ${money(payout.grossCents, { cents: true })}. Add a note to record the discrepancy.`, "error");
  await db.$transaction(async (tx) => {
    await tx.payout.update({ where: { id: payout.id }, data: { status: matches ? "RECONCILED" : "DISCREPANCY", reconciledAt: new Date(), note } });
    await audit(staff, matches ? "Reconciled payout" : "Flagged payout discrepancy", "Payout", payout.reference, note ?? undefined, tx);
  });
  back("/staff/reconciliation", matches ? `${payout.reference} reconciled.` : `${payout.reference} flagged for follow-up.`);
}

export async function saveEventAction(form: FormData) {
  const staff = await requireStaff(VOLUNTEER);
  const id = int(form, "eventId");
  const path = id ? `/staff/events/${id}` : "/staff/events/new";
  const organizationId = orgFor(staff, form, path);
  const title = str(form, "title", 200);
  const startsAt = when(form, "startsAt");
  const endsAt = when(form, "endsAt");
  if (!title) back(path, "Give the event a title.", "error");
  if (!startsAt || !endsAt || endsAt <= startsAt) back(path, "Check the start and end times.", "error");
  const data = {
    organizationId,
    title,
    description: str(form, "description", 4000),
    location: str(form, "location", 255),
    startsAt,
    endsAt,
    capacity: int(form, "capacity"),
    status: (["DRAFT", "PUBLISHED", "CANCELLED"].includes(str(form, "status")) ? str(form, "status") : "DRAFT") as EventStatus,
  };
  if (id) {
    const existing = await db.event.findUnique({ where: { id } });
    if (!existing || !canSeeOrg(staff, existing.organizationId)) back("/staff/events", "Event not found.", "error");
    await db.event.update({ where: { id }, data });
    await audit(staff, "Updated event", "Event", id, title);
    back(path, "Event saved.");
  }
  const event = await db.event.create({ data: { ...data, slug: `${slugify(title)}-${randomBytes(2).toString("hex")}` } });
  await audit(staff, "Created event", "Event", event.id, title);
  back(`/staff/events/${event.id}`, data.status === "PUBLISHED" ? "Event published." : "Event saved as a draft.");
}

export async function saveShiftAction(form: FormData) {
  const staff = await requireStaff(VOLUNTEER);
  const id = int(form, "shiftId");
  const path = id ? `/staff/shifts/${id}` : "/staff/shifts";
  const organizationId = orgFor(staff, form, path);
  const title = str(form, "title", 200);
  const startsAt = when(form, "startsAt");
  const endsAt = when(form, "endsAt");
  const slots = int(form, "slots");
  if (!title || !slots) back(path, "Add a title and the number of volunteers needed.", "error");
  if (!startsAt || !endsAt || endsAt <= startsAt) back(path, "Check the start and end times.", "error");
  const eventId = int(form, "eventId");
  const data = {
    organizationId,
    title,
    description: str(form, "description", 2000),
    location: str(form, "location", 255),
    startsAt,
    endsAt,
    slots,
    eventId: eventId && (await db.event.count({ where: { id: eventId, organizationId } })) ? eventId : null,
    status: (["DRAFT", "PUBLISHED", "CANCELLED"].includes(str(form, "status")) ? str(form, "status") : "PUBLISHED") as EventStatus,
  };
  if (id) {
    const existing = await db.volunteerShift.findUnique({ where: { id } });
    if (!existing || !canSeeOrg(staff, existing.organizationId)) back("/staff/shifts", "Shift not found.", "error");
    await db.volunteerShift.update({ where: { id }, data });
    await audit(staff, "Updated shift", "VolunteerShift", id, title);
    back(path, "Shift saved.");
  }
  const shift = await db.volunteerShift.create({ data });
  await audit(staff, "Published shift", "VolunteerShift", shift.id, title);
  back(`/staff/shifts/${shift.id}`, "Shift created.");
}

export async function attendanceAction(form: FormData) {
  const staff = await requireStaff(VOLUNTEER);
  const id = int(form, "signupId");
  const status = str(form, "status") as SignupStatus;
  const signup = id ? await db.shiftSignup.findUnique({ where: { id }, include: { shift: true } }) : null;
  if (!signup || !canSeeOrg(staff, signup.shift.organizationId)) back("/staff/shifts", "Sign-up not found.", "error");
  if (!["ATTENDED", "NO_SHOW", "SIGNED_UP"].includes(status)) back(`/staff/shifts/${signup.shiftId}`, "Unknown status.", "error");
  await db.shiftSignup.update({ where: { id: signup.id }, data: { status } });
  await audit(staff, "Marked attendance", "ShiftSignup", signup.id, status);
  redirect(`/staff/shifts/${signup.shiftId}`);
}

export async function saveOrganizationAction(form: FormData) {
  const staff = await requireStaff(ADMIN);
  const id = int(form, "organizationId");
  const name = str(form, "name", 160);
  const path = id ? `/staff/organizations/${id}` : "/staff/organizations/new";
  if (!name || !str(form, "legalName") || !str(form, "taxId")) back(path, "Name, legal name and tax ID are required.", "error");
  const email = str(form, "email", 255);
  if (!isEmail(email)) back(path, "Enter a contact email.", "error");
  const color = /^#[0-9a-f]{6}$/i.test(str(form, "color")) ? str(form, "color") : "#137A43";
  const feePercent = Number(str(form, "feePercent"));
  const data = {
    name,
    legalName: str(form, "legalName", 200),
    taxId: str(form, "taxId", 64),
    description: str(form, "description", 2000),
    email,
    phone: str(form, "phone", 64),
    website: optional(form, "website", 255),
    addressLine1: str(form, "addressLine1", 255),
    city: str(form, "city", 120),
    region: str(form, "region", 120),
    postalCode: str(form, "postalCode", 32),
    country: str(form, "country", 80) || "United States",
    color,
    icon: str(form, "icon", 24) || "heart",
    receiptNote: str(form, "receiptNote", 2000),
    feePercent: Number.isFinite(feePercent) && feePercent >= 0 && feePercent < 20 ? feePercent : 2.9,
    feeFixedCents: Math.max(0, Math.min(500, Number(str(form, "feeFixedCents")) || 0)),
    isActive: bool(form, "isActive"),
  };
  if (id) {
    await db.organization.update({ where: { id }, data });
    await audit(staff, "Updated organization", "Organization", id, name);
    back(path, "Organization saved.");
  }
  const org = await db.organization.create({
    data: {
      ...data,
      slug: slugify(name),
      designations: { create: [{ name: "General fund", description: "Used where the need is greatest.", sortOrder: 0 }] },
    },
  });
  await audit(staff, "Onboarded organization", "Organization", org.id, name);
  back(`/staff/organizations/${org.id}`, `${name} onboarded. Add designations and campaigns next.`);
}

export async function addDesignationAction(form: FormData) {
  const staff = await requireStaff(ADMIN);
  const organizationId = int(form, "organizationId");
  const name = str(form, "name", 120);
  if (!organizationId || !name) back(`/staff/organizations/${organizationId}`, "Name the designation.", "error");
  const count = await db.designation.count({ where: { organizationId } });
  await db.designation.create({ data: { organizationId, name, description: optional(form, "description", 300), taxDeductible: bool(form, "taxDeductible"), sortOrder: count } });
  await audit(staff, "Added designation", "Designation", undefined, name);
  back(`/staff/organizations/${organizationId}`, `Designation “${name}” added.`);
}

export async function toggleDesignationAction(form: FormData) {
  const staff = await requireStaff(ADMIN);
  const id = int(form, "designationId");
  const d = id ? await db.designation.findUnique({ where: { id } }) : null;
  if (!d) back("/staff/organizations", "Designation not found.", "error");
  await db.designation.update({ where: { id: d.id }, data: { isActive: !d.isActive } });
  await audit(staff, d.isActive ? "Retired designation" : "Restored designation", "Designation", d.id, d.name);
  redirect(`/staff/organizations/${d.organizationId}`);
}

export async function saveCampaignAction(form: FormData) {
  const staff = await requireStaff(ADMIN);
  const id = int(form, "campaignId");
  const path = id ? `/staff/campaigns/${id}` : "/staff/campaigns/new";
  const organizationId = orgFor(staff, form, path);
  const title = str(form, "title", 200);
  const startsAt = when(form, "startsAt") ?? new Date();
  if (!title || !str(form, "summary")) back(path, "Add a title and a short summary.", "error");
  const data = {
    organizationId,
    title,
    summary: str(form, "summary", 400),
    story: str(form, "story", 8000),
    category: str(form, "category", 40) || "COMMUNITY",
    region: str(form, "region", 120),
    kind: (str(form, "kind") === "PROGRAM" ? "PROGRAM" : "APPEAL") as CampaignKind,
    goalCents: cents(form, "goal"),
    status: (["DRAFT", "ACTIVE", "CLOSED"].includes(str(form, "status")) ? str(form, "status") : "DRAFT") as PublishStatus,
    featured: bool(form, "featured"),
    startsAt,
    endsAt: when(form, "endsAt"),
  };
  if (id) {
    await db.campaign.update({ where: { id }, data });
    await audit(staff, "Updated campaign", "Campaign", id, title);
    back(path, "Campaign saved.");
  }
  const campaign = await db.campaign.create({ data: { ...data, slug: `${slugify(title)}-${randomBytes(2).toString("hex")}` } });
  await audit(staff, "Created campaign", "Campaign", campaign.id, title);
  back(`/staff/campaigns/${campaign.id}`, "Campaign created.");
}

export async function postCampaignUpdateAction(form: FormData) {
  const staff = await requireStaff(ADMIN);
  const campaignId = int(form, "campaignId");
  const title = str(form, "title", 200);
  const body = str(form, "body", 4000);
  if (!campaignId || !title || !body) back(`/staff/campaigns/${campaignId}`, "Add a title and the update text.", "error");
  const campaign = await db.campaign.findUniqueOrThrow({ where: { id: campaignId } });
  const donors = await db.donation.findMany({ where: { campaignId, status: "SUCCEEDED" }, distinct: ["donorId"], select: { donorId: true } });
  await db.$transaction(async (tx) => {
    await tx.campaignUpdate.create({ data: { campaignId, title, body } });
    if (donors.length) {
      await tx.notification.createMany({
        data: donors.map((d) => ({ donorId: d.donorId, title: `Update: ${campaign.title}`, body: title, href: `/campaigns/${campaign.slug}` })),
      });
    }
    await audit(staff, "Posted campaign update", "Campaign", campaignId, title, tx);
  });
  back(`/staff/campaigns/${campaignId}`, `Update posted and ${donors.length} donors notified.`);
}

export async function addDonorNoteAction(form: FormData) {
  const staff = await requireStaff([...FINANCE]);
  const donorId = int(form, "donorId");
  const body = str(form, "body", 2000);
  if (!donorId || !body) back(`/staff/donors/${donorId}`, "Write a note first.", "error");
  await db.donorNote.create({ data: { donorId, staffId: staff.id, body } });
  back(`/staff/donors/${donorId}`, "Note added.");
}

export async function mergeDonorsAction(form: FormData) {
  const staff = await requireStaff(ADMIN);
  const keepId = int(form, "keepId");
  const mergeId = int(form, "mergeId");
  if (!keepId || !mergeId || keepId === mergeId) back("/staff/matching", "Pick two different donor records.", "error");
  const [keep, merge] = await Promise.all([db.donor.findUnique({ where: { id: keepId } }), db.donor.findUnique({ where: { id: mergeId } })]);
  if (!keep || !merge || keep.mergedIntoId || merge.mergedIntoId) back("/staff/matching", "One of those records was already merged.", "error");
  await db.$transaction(async (tx) => {
    const move = { where: { donorId: merge.id }, data: { donorId: keep.id } };
    await tx.donation.updateMany(move);
    await tx.recurringPlan.updateMany(move);
    await tx.taxReceipt.updateMany(move);
    await tx.paymentCard.updateMany(move);
    await tx.notification.updateMany(move);
    await tx.donorNote.updateMany(move);
    const mergeStatements = await tx.annualStatement.findMany({ where: { donorId: merge.id } });
    for (const s of mergeStatements) {
      const clash = await tx.annualStatement.findUnique({ where: { donorId_organizationId_year: { donorId: keep.id, organizationId: s.organizationId, year: s.year } } });
      if (clash) await tx.annualStatement.delete({ where: { id: s.id } });
      else await tx.annualStatement.update({ where: { id: s.id }, data: { donorId: keep.id } });
    }
    for (const f of await tx.orgFollow.findMany({ where: { donorId: merge.id } })) {
      await tx.orgFollow.upsert({ where: { donorId_organizationId: { donorId: keep.id, organizationId: f.organizationId } }, update: {}, create: { donorId: keep.id, organizationId: f.organizationId } });
    }
    await tx.orgFollow.deleteMany({ where: { donorId: merge.id } });
    for (const r of await tx.eventRsvp.findMany({ where: { donorId: merge.id } })) {
      const clash = await tx.eventRsvp.findUnique({ where: { eventId_donorId: { eventId: r.eventId, donorId: keep.id } } });
      if (clash) await tx.eventRsvp.delete({ where: { id: r.id } });
      else await tx.eventRsvp.update({ where: { id: r.id }, data: { donorId: keep.id } });
    }
    for (const s of await tx.shiftSignup.findMany({ where: { donorId: merge.id } })) {
      const clash = await tx.shiftSignup.findUnique({ where: { shiftId_donorId: { shiftId: s.shiftId, donorId: keep.id } } });
      if (clash) await tx.shiftSignup.delete({ where: { id: s.id } });
      else await tx.shiftSignup.update({ where: { id: s.id }, data: { donorId: keep.id } });
    }
    await tx.donor.update({
      where: { id: keep.id },
      data: {
        phone: keep.phone ?? merge.phone,
        addressLine1: keep.addressLine1 ?? merge.addressLine1,
        city: keep.city ?? merge.city,
        region: keep.region ?? merge.region,
        postalCode: keep.postalCode ?? merge.postalCode,
        country: keep.country ?? merge.country,
      },
    });
    await tx.donor.update({ where: { id: merge.id }, data: { mergedIntoId: keep.id, email: `merged+${merge.id}+${merge.email}` } });
    await audit(staff, "Merged donor records", "Donor", keep.id, `${merge.email} → ${keep.email}`, tx);
    await publish(tx, "DonorsMerged", "Donor", keep.id, { kept: keep.email, merged: merge.email }, ["CRM"]);
  });
  kickOutbox();
  back(`/staff/donors/${keep.id}`, `${merge.email} was merged into this record.`);
}

export async function inviteStaffAction(form: FormData) {
  const staff = await requireStaff(ADMIN);
  const email = str(form, "email", 255).toLowerCase();
  const name = str(form, "name", 120);
  const role = str(form, "role") as StaffRole;
  if (!isEmail(email) || !name) back("/staff/team", "Enter a name and a valid email.", "error");
  if (!["PORTAL_ADMIN", "FINANCE_ADMIN", "VOLUNTEER_COORDINATOR"].includes(role)) back("/staff/team", "Choose a role.", "error");
  if (await db.staffUser.findUnique({ where: { email } })) back("/staff/team", "Someone with that email already has access.", "error");
  const tempPassword = randomBytes(6).toString("base64url");
  await db.$transaction(async (tx) => {
    const user = await tx.staffUser.create({
      data: { email, name, role, organizationId: int(form, "organizationId"), passwordHash: await bcrypt.hash(tempPassword, 10) },
    });
    await audit(staff, "Granted staff access", "StaffUser", user.id, `${email} as ${role}`, tx);
    await publish(tx, "StaffInvited", "StaffUser", user.id, {
      email,
      template: "staff_invite",
      vars: { name, password: tempPassword },
    }, ["EMAIL"]);
  });
  kickOutbox();
  back("/staff/team", `${name} was invited. Their temporary password was emailed to ${email}.`);
}

export async function updateStaffAction(form: FormData) {
  const staff = await requireStaff(ADMIN);
  const id = int(form, "staffId");
  const target = id ? await db.staffUser.findUnique({ where: { id } }) : null;
  if (!target) back("/staff/team", "Staff member not found.", "error");
  if (target.id === staff.id) back("/staff/team", "You can't change your own access.", "error");
  const role = str(form, "role") as StaffRole;
  const data = {
    role: ["PORTAL_ADMIN", "FINANCE_ADMIN", "VOLUNTEER_COORDINATOR"].includes(role) ? role : target.role,
    organizationId: int(form, "organizationId"),
    isActive: str(form, "intent") === "toggle" ? !target.isActive : target.isActive,
  };
  await db.staffUser.update({ where: { id: target.id }, data });
  await audit(staff, "Changed staff access", "StaffUser", target.id, `${data.role}${data.isActive ? "" : " (deactivated)"}`);
  back("/staff/team", `${target.name}'s access was updated.`);
}

export async function saveTemplateAction(form: FormData) {
  const staff = await requireStaff(ADMIN);
  const id = int(form, "templateId");
  const subject = str(form, "subject", 200);
  const body = str(form, "body", 8000);
  if (!id || !subject || !body) back("/staff/templates", "Subject and body are required.", "error");
  const t = await db.messageTemplate.update({ where: { id }, data: { subject, body } });
  await audit(staff, "Edited message template", "MessageTemplate", t.key);
  back(`/staff/templates?key=${t.key}`, `“${t.name}” saved.`);
}

export async function processOutboxAction() {
  const staff = await requireStaff(ADMIN);
  const result = await processOutbox(100);
  await audit(staff, "Ran integration worker", "OutboxEvent", undefined, `${result.delivered} delivered, ${result.failed} failed`);
  back("/staff/integrations", `Worker run: ${result.processed} events processed, ${result.delivered} delivered, ${result.failed} failed.`);
}

export async function retryEventAction(form: FormData) {
  const staff = await requireStaff(ADMIN);
  const id = int(form, "eventId");
  if (!id) back("/staff/integrations", "Event not found.", "error");
  await retryEvent(id);
  await audit(staff, "Retried integration event", "OutboxEvent", id);
  back("/staff/integrations", "Event queued for another attempt.");
}
