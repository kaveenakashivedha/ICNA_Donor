import { PrismaClient, type Campaign, type Designation, type DonationStatus, type Frequency, type Organization, type PaymentMethod } from "@prisma/client";
import bcrypt from "bcryptjs";

const db = new PrismaClient();

let state = 20261208;
const rand = () => {
  state = (state + 0x6d2b79f5) | 0;
  let t = Math.imul(state ^ (state >>> 15), 1 | state);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const pick = <T,>(items: readonly T[]) => items[Math.floor(rand() * items.length)]!;
const between = (min: number, max: number) => Math.floor(min + rand() * (max - min + 1));
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const code = (n: number) => Array.from({ length: n }, () => pick(ALPHABET.split(""))).join("");

const now = new Date();
const DAY = 86_400_000;
const daysAgo = (d: number, hour = 10) => {
  const x = new Date(now.getTime() - d * DAY);
  x.setHours(hour, between(0, 59), 0, 0);
  return x;
};
const daysAhead = (d: number, hour = 10, minute = 0) => {
  const x = new Date(now.getTime() + d * DAY);
  x.setHours(hour, minute, 0, 0);
  return x;
};
const addHours = (d: Date, h: number) => new Date(d.getTime() + h * 3_600_000);
const fee = (cents: number, pct: number, fixed: number) => Math.round((cents * pct) / 100) + fixed;

const ORGS = [
  {
    slug: "riverbend-food-bank",
    name: "Riverbend Food Bank",
    legalName: "Riverbend Community Food Bank, Inc.",
    taxId: "31-4087215",
    description: "Riverbend sources, sorts and delivers groceries to 14,000 families across the river valley every month through partner pantries, school programs and a mobile market.",
    email: "hello@riverbend.example",
    phone: "(513) 555-0142",
    website: "https://riverbend.example",
    addressLine1: "220 Mill Street",
    city: "Cincinnati",
    region: "OH",
    postalCode: "45202",
    color: "#137A43",
    icon: "food",
    designations: [
      { name: "General fund", description: "Used where the need is greatest." },
      { name: "Weekend meal kits", description: "Backpacks of food for students over the weekend." },
      { name: "Holiday groceries", description: "Seasonal grocery boxes in November and December." },
    ],
  },
  {
    slug: "bright-futures",
    name: "Bright Futures Education Fund",
    legalName: "Bright Futures Education Fund",
    taxId: "84-2219034",
    description: "Scholarships, tutoring and school supplies for first-generation students, from middle school through their first year of college.",
    email: "team@brightfutures.example",
    phone: "(303) 555-0187",
    website: "https://brightfutures.example",
    addressLine1: "1550 Larimer Street, Suite 400",
    city: "Denver",
    region: "CO",
    postalCode: "80202",
    color: "#2563EB",
    icon: "book",
    designations: [
      { name: "General fund", description: "Used where the need is greatest." },
      { name: "Scholarships", description: "Tuition support for first-generation students." },
      { name: "Tutoring program", description: "Weekly tutoring for students in grades 6–12." },
    ],
  },
  {
    slug: "harbor-health",
    name: "Harbor Health Clinic",
    legalName: "Harbor Community Health Clinic",
    taxId: "26-1180457",
    description: "A free clinic offering primary care, dental screenings and prescriptions to uninsured neighbors, staffed by volunteer doctors and nurses.",
    email: "giving@harborhealth.example",
    phone: "(207) 555-0119",
    website: "https://harborhealth.example",
    addressLine1: "18 Wharf Road",
    city: "Portland",
    region: "ME",
    postalCode: "04101",
    color: "#0E7490",
    icon: "medical",
    designations: [
      { name: "General fund", description: "Used where the need is greatest." },
      { name: "Free clinic visits", description: "Covers a patient visit, lab work and follow-up." },
      { name: "Gala tickets", description: "Event admission. Not tax-deductible.", taxDeductible: false },
    ],
  },
  {
    slug: "open-shelter",
    name: "Open Shelter Relief",
    legalName: "Open Shelter Relief Foundation",
    taxId: "47-3301926",
    description: "Emergency shelter, rent assistance and disaster response for families who have lost their homes, with faith-based giving options.",
    email: "care@openshelter.example",
    phone: "(713) 555-0164",
    website: "https://openshelter.example",
    addressLine1: "900 Commerce Street",
    city: "Houston",
    region: "TX",
    postalCode: "77002",
    color: "#B45309",
    icon: "roof",
    designations: [
      { name: "General fund", description: "Used where the need is greatest." },
      { name: "Zakat", description: "Distributed only to eligible recipients." },
      { name: "Sadaqah", description: "Voluntary charity for any shelter program." },
      { name: "Emergency response", description: "Disaster relief and temporary housing." },
    ],
  },
] as const;

const CAMPAIGNS = [
  { org: 0, kind: "PROGRAM", title: "Feed a family every week", category: "FOOD", region: "Ohio River Valley", goal: null, featured: true, start: 900, end: null, summary: "$50 covers a week of fresh groceries for a family of four.", story: "Every week our trucks reach 60 partner pantries across the valley. Your gift buys fresh produce, milk and protein at wholesale prices — every dollar becomes about three meals.\n\nMonthly gifts let us plan deliveries months ahead and negotiate better prices with local farms." },
  { org: 0, kind: "APPEAL", title: "Winter pantry drive", category: "FOOD", region: "Ohio River Valley", goal: 2500000, featured: true, start: 40, end: -50, summary: "Stock 60 pantries before the coldest months, when visits double.", story: "From December to February pantry visits double while donations slow down. This drive stocks shelves with shelf-stable staples, baby formula and hygiene kits.\n\nWe will share a delivery report with every donor when the drive closes." },
  { org: 1, kind: "PROGRAM", title: "First-generation scholars", category: "EDUCATION", region: "Colorado Front Range", goal: null, featured: false, start: 900, end: null, summary: "Scholarships and mentoring for students who are first in their family to attend college.", story: "Our scholars receive tuition support, a laptop and a mentor who checks in every month of their first year. 91% are still enrolled a year later." },
  { org: 1, kind: "APPEAL", title: "Back-to-school supplies", category: "EDUCATION", region: "Denver Metro", goal: 2500000, featured: false, start: 200, end: 120, summary: "Backpacks, calculators and supplies for 2,000 students.", story: "Every August we pack backpacks for students across 14 partner schools. This appeal has closed — thank you to everyone who gave." },
  { org: 2, kind: "PROGRAM", title: "Keep the clinic open", category: "HEALTH", region: "Southern Maine", goal: null, featured: false, start: 900, end: null, summary: "Free primary care for 3,400 uninsured patients a year.", story: "Volunteer clinicians donate their time; your gift covers medicine, lab work and the lights. A $75 gift pays for one complete visit." },
  { org: 2, kind: "APPEAL", title: "Mobile health van", category: "HEALTH", region: "Rural Maine", goal: 6000000, featured: true, start: 75, end: -120, summary: "A clinic on wheels to reach rural towns with no doctor within 30 miles.", story: "The van will carry an exam room, a pharmacy cabinet and telehealth equipment, visiting eight towns on a two-week loop.\n\nWe have a matching pledge for the first $20,000 raised." },
  { org: 3, kind: "PROGRAM", title: "Emergency shelter nights", category: "SHELTER", region: "Gulf Coast", goal: null, featured: false, start: 900, end: null, summary: "A safe bed, a hot meal and a case manager for families in crisis.", story: "Each night costs $38 per person. Families stay an average of 21 days while our case managers help them find permanent housing." },
  { org: 3, kind: "APPEAL", title: "Flood recovery fund", category: "EMERGENCY", region: "Southeast Texas", goal: 5000000, featured: true, start: 30, end: -60, summary: "Clean water, temporary housing and rebuilding grants after the October floods.", story: "Floodwaters displaced more than 3,000 households. Your gift provides clean water and hygiene kits today, and rebuilding grants in the months ahead." },
  { org: 2, kind: "APPEAL", title: "Dental day 2027", category: "HEALTH", region: "Southern Maine", goal: 1800000, featured: false, start: -20, end: -90, summary: "A day of free cleanings and fillings for 300 patients.", story: "Draft — launching in the new year." },
] as const;

const FIRST = ["James", "Grace", "Omar", "Hannah", "Lucas", "Fatima", "Noah", "Chloe", "Ethan", "Leila", "Samuel", "Priya", "Isaac", "Zara", "Owen", "Nadia", "Caleb", "Ruth", "Mateo", "Ivy", "Elijah", "Sofia", "Jonah", "Mei", "Aaron", "Hiba", "Liam", "Ava", "Yusuf", "Nora"];
const LAST = ["Bennett", "Carter", "Haddad", "Nguyen", "Patel", "Rahman", "Brooks", "Kim", "Morales", "Ali", "Foster", "Shah", "Reyes", "Chen", "Ward", "Siddiqui", "Hughes", "Kaur", "Rivera", "Sato"];
const CITIES = [["Cincinnati", "OH"], ["Denver", "CO"], ["Portland", "ME"], ["Houston", "TX"], ["Chicago", "IL"], ["Columbus", "OH"], ["Austin", "TX"], ["Boulder", "CO"]] as const;

const TEMPLATES = [
  { key: "sign_in_code", name: "Sign-in code", subject: "{{code}} is your {{platform}} sign-in code", body: "Hi,\n\nUse this code to sign in to your donor portal:\n\n{{code}}\n\nIt expires in {{minutes}} minutes. If you didn't ask for it, you can ignore this email." },
  { key: "gift_thank_you", name: "Gift thank-you", subject: "Thank you for your gift to {{organization}}", body: "Dear {{name}},\n\nThank you for your gift of {{amount}} to {{organization}} ({{designation}}). Your reference is {{reference}}.\n\nYour tax receipt will follow in a separate email and is always available in your donor portal.\n\nWith gratitude,\n{{organization}}" },
  { key: "tax_receipt", name: "Tax receipt", subject: "Your tax receipt {{receipt}} from {{organization}}", body: "Dear {{name}},\n\nAttached is official receipt {{receipt}} for your contribution of {{amount}} on {{date}}.\n\nNo goods or services were provided in exchange for this contribution. Keep this receipt for your tax records.\n\n{{organization}}" },
  { key: "refund_completed", name: "Refund completed", subject: "Your refund from {{organization}}", body: "Dear {{name}},\n\nWe've refunded your gift {{reference}} of {{amount}}. Depending on your bank it can take 5–10 business days to appear.\n\nThe tax receipt for this gift has been voided.\n\n{{organization}}" },
  { key: "recurring_failed", name: "Recurring payment failed", subject: "We couldn't process your gift to {{organization}}", body: "Dear {{name}},\n\nYour recurring gift of {{amount}} to {{organization}} didn't go through. Please update your card in the donor portal so your support can continue.\n\nThank you,\n{{organization}}" },
  { key: "annual_statement", name: "Annual giving statement", subject: "Your {{year}} giving statement from {{organization}}", body: "Dear {{name}},\n\nThank you for giving {{amount}} to {{organization}} in {{year}}. Your consolidated statement is ready to download from your donor portal.\n\n{{organization}}" },
  { key: "event_rsvp", name: "Event RSVP confirmation", subject: "You're going to {{event}}", body: "Hi {{name}},\n\nYou're confirmed for {{event}} on {{date}} at {{location}}.\n\nSee you there!\n{{platform}}" },
  { key: "shift_confirmed", name: "Volunteer shift confirmation", subject: "You're signed up: {{shift}}", body: "Hi {{name}},\n\nThank you for volunteering with {{organization}}. You're signed up for {{shift}} on {{date}} at {{location}}.\n\nIf your plans change, cancel from your donor portal so someone else can take the spot." },
  { key: "support_request", name: "Support request (to staff)", subject: "Donor question: {{subject}}", body: "{{name}} ({{donorEmail}}) wrote:\n\n{{message}}" },
  { key: "staff_invite", name: "Staff invitation", subject: "You've been given access to {{platform}}", body: "Hi {{name}},\n\nYou now have staff access to {{platform}}. Sign in at /staff/sign-in with this temporary password:\n\n{{password}}\n\nPlease change it after your first sign-in." },
];

async function main() {
  if (await db.organization.count()) {
    console.log("Demo data already present — skipping seed.");
    return;
  }
  const password = await bcrypt.hash(process.env.DEMO_PASSWORD || "change-me-demo", 10);

  const orgs: (Organization & { designations: Designation[] })[] = [];
  for (const o of ORGS) {
    const { designations, ...rest } = o;
    orgs.push(
      await db.organization.create({
        data: {
          ...rest,
          country: "United States",
          receiptNote: "No goods or services were provided in exchange for this contribution.",
          designations: { create: designations.map((d, i) => ({ ...d, sortOrder: i })) },
        },
        include: { designations: { orderBy: { sortOrder: "asc" } } },
      }),
    );
  }

  const campaigns: Campaign[] = [];
  for (const c of CAMPAIGNS) {
    const status = c.start < 0 ? "DRAFT" : c.end !== null && c.end > 0 ? "CLOSED" : "ACTIVE";
    campaigns.push(
      await db.campaign.create({
        data: {
          organizationId: orgs[c.org]!.id,
          slug: c.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/-$/, ""),
          kind: c.kind,
          title: c.title,
          summary: c.summary,
          story: c.story,
          category: c.category,
          region: c.region,
          goalCents: c.goal,
          status,
          featured: c.featured,
          startsAt: c.start < 0 ? daysAhead(-c.start) : daysAgo(c.start),
          endsAt: c.end === null ? null : c.end > 0 ? daysAgo(c.end) : daysAhead(-c.end),
        },
      }),
    );
  }
  const programOf = (orgIndex: number) => campaigns.find((c, i) => CAMPAIGNS[i]!.org === orgIndex && c.kind === "PROGRAM")!;
  const activeAppeals = campaigns.filter((c) => c.kind === "APPEAL" && c.status === "ACTIVE");
  const closedAppeals = campaigns.filter((c) => c.kind === "APPEAL" && c.status === "CLOSED");

  await db.campaignUpdate.createMany({
    data: [
      { campaignId: campaigns[1]!.id, title: "Halfway there — 31 pantries stocked", body: "Thanks to you, 31 of our 60 partner pantries are fully stocked for winter. Next up: baby formula and hygiene kits for the rural sites.", postedAt: daysAgo(12) },
      { campaignId: campaigns[5]!.id, title: "The van has a name", body: "Students at Harbor Elementary voted to name the van “Lighthouse”. The build-out starts next month with exam room fittings.", postedAt: daysAgo(20) },
      { campaignId: campaigns[5]!.id, title: "Matching pledge unlocked", body: "We passed $20,000 — every gift up to that amount was matched by the Coastal Health Foundation. Thank you!", postedAt: daysAgo(6) },
      { campaignId: campaigns[7]!.id, title: "First 400 hygiene kits delivered", body: "Teams distributed clean water and hygiene kits to four shelters this week. Rebuilding grant applications open on Monday.", postedAt: daysAgo(9) },
      { campaignId: campaigns[3]!.id, title: "2,140 backpacks packed", body: "We beat our goal! Every student on the waiting list received a backpack before the first day of school.", postedAt: daysAgo(118) },
    ],
  });

  const [admin, finance, reviewer] = await Promise.all([
    db.staffUser.create({ data: { email: "admin@kindred.example", name: "Morgan Ellis", role: "PORTAL_ADMIN", passwordHash: password, lastLoginAt: daysAgo(1) } }),
    db.staffUser.create({ data: { email: "finance@kindred.example", name: "Priya Raman", role: "FINANCE_ADMIN", passwordHash: password, lastLoginAt: daysAgo(0, 8) } }),
    db.staffUser.create({ data: { email: "reviewer@kindred.example", name: "Daniel Mercer", role: "FINANCE_ADMIN", passwordHash: password, lastLoginAt: daysAgo(2) } }),
  ]);
  const coordinator = await db.staffUser.create({ data: { email: "volunteers@riverbend.example", name: "Tessa Grant", role: "VOLUNTEER_COORDINATOR", organizationId: orgs[0]!.id, passwordHash: password, lastLoginAt: daysAgo(3) } });

  await db.messageTemplate.createMany({ data: TEMPLATES });

  const amina = await db.donor.create({
    data: {
      email: "amina.yusuf@example.com",
      firstName: "Amina",
      lastName: "Yusuf",
      phone: "(513) 555-0198",
      addressLine1: "48 Linden Avenue",
      city: "Cincinnati",
      region: "OH",
      postalCode: "45219",
      country: "United States",
      smsUpdates: true,
      createdAt: daysAgo(820),
      lastSignInAt: daysAgo(4),
    },
  });
  const donors = [amina];
  for (let i = 0; i < 34; i++) {
    const first = FIRST[i % FIRST.length]!;
    const last = LAST[(i * 7) % LAST.length]!;
    const [city, region] = pick(CITIES);
    donors.push(
      await db.donor.create({
        data: {
          email: `${first}.${last}${i > 19 ? i : ""}@example.com`.toLowerCase(),
          firstName: first,
          lastName: last,
          phone: rand() > 0.3 ? `(${between(200, 989)}) 555-0${between(100, 199)}` : null,
          city,
          region,
          country: "United States",
          emailUpdates: rand() > 0.15,
          paperReceipts: rand() > 0.85,
          createdAt: daysAgo(between(30, 800)),
          lastSignInAt: rand() > 0.4 ? daysAgo(between(1, 90)) : null,
        },
      }),
    );
  }
  const dupes = [
    { email: "dan.okafor@example.com", firstName: "Daniel", lastName: "Okafor", phone: "(614) 555-0133", city: "Columbus", region: "OH", createdAt: daysAgo(500) },
    { email: "daniel.okafor@example.com", firstName: "Daniel", lastName: "Okafor", phone: "614-555-0133", city: null, region: null, createdAt: daysAgo(45) },
    { email: "maria.lopez@example.com", firstName: "Maria", lastName: "Lopez", phone: "(720) 555-0171", city: "Denver", region: "CO", createdAt: daysAgo(380) },
    { email: "mlopez.home@example.com", firstName: "Maria", lastName: "López", phone: "(720) 555-0171", city: "Denver", region: "CO", createdAt: daysAgo(60) },
  ];
  for (const d of dupes) donors.push(await db.donor.create({ data: { ...d, country: "United States" } }));

  const cards = new Map<number, { id: number; brand: string; last4: string }>();
  for (const d of donors) {
    if (d.id !== amina.id && rand() < 0.25) continue;
    const brand = pick(["Visa", "Mastercard", "Amex", "Discover"]);
    const card = await db.paymentCard.create({
      data: { donorId: d.id, brand, last4: String(between(1000, 9999)), expMonth: between(1, 12), expYear: now.getFullYear() + between(1, 4), isDefault: true, providerRef: `pm_${code(14).toLowerCase()}` },
    });
    cards.set(d.id, card);
  }
  const aminaCard = cards.get(amina.id)!;
  const aminaBackup = await db.paymentCard.create({ data: { donorId: amina.id, brand: "Mastercard", last4: "5100", expMonth: 3, expYear: now.getFullYear() + 2, providerRef: `pm_${code(14).toLowerCase()}` } });

  type Gift = {
    donorId: number;
    org: number;
    campaignId?: number | null;
    designation?: number;
    amount: number;
    at: Date;
    method?: PaymentMethod;
    source?: "ONLINE" | "OFFLINE" | "RECURRING";
    status?: DonationStatus;
    planId?: number;
    coverFee?: boolean;
    submittedById?: number;
    reviewedById?: number;
    checkNumber?: string;
    failureReason?: string;
    dedication?: "HONOR" | "MEMORY";
    dedicationName?: string;
    isAnonymous?: boolean;
    comment?: string;
  };
  const created: { id: number; org: number; method: PaymentMethod; status: DonationStatus; at: Date; gross: number; fee: number; reference: string; donorId: number; taxDeductible: boolean; amount: number }[] = [];

  async function gift(g: Gift) {
    const org = orgs[g.org]!;
    const designation = org.designations[g.designation ?? 0]!;
    const method = g.method ?? "CARD";
    const status = g.status ?? "SUCCEEDED";
    const covered = g.coverFee && method === "CARD" ? fee(g.amount, Number(org.feePercent), org.feeFixedCents) : 0;
    const card = method === "CARD" ? cards.get(g.donorId) ?? { brand: "Visa", last4: String(between(1000, 9999)) } : null;
    const processing = method === "CARD" && status !== "FAILED" ? fee(g.amount + covered, Number(org.feePercent), org.feeFixedCents) : 0;
    const reference = `GFT-${g.at.getFullYear()}-${code(6)}`;
    const d = await db.donation.create({
      data: {
        reference,
        donorId: g.donorId,
        organizationId: org.id,
        campaignId: g.campaignId === undefined ? programOf(g.org).id : g.campaignId,
        designationId: designation.id,
        planId: g.planId,
        amountCents: g.amount,
        feeCoveredCents: covered,
        processingFeeCents: processing,
        method,
        source: g.source ?? (method === "CARD" ? "ONLINE" : "OFFLINE"),
        status,
        cardBrand: card?.brand,
        cardLast4: card?.last4,
        checkNumber: g.checkNumber,
        providerRef: method === "CARD" ? `pi_${code(16).toLowerCase()}` : null,
        dedication: g.dedication ?? "NONE",
        dedicationName: g.dedicationName,
        isAnonymous: g.isAnonymous ?? false,
        comment: g.comment,
        failureReason: g.failureReason,
        receivedAt: g.at,
        submittedById: g.submittedById,
        reviewedById: g.reviewedById,
        reviewedAt: g.reviewedById ? addHours(g.at, 20) : null,
      },
    });
    created.push({ id: d.id, org: g.org, method, status, at: g.at, gross: g.amount + covered, fee: processing, reference, donorId: g.donorId, taxDeductible: designation.taxDeductible, amount: g.amount });
    return d;
  }

  const plan = async (donorId: number, org: number, amount: number, frequency: Frequency, startDays: number, opts: { status?: "ACTIVE" | "PAUSED" | "CANCELLED"; nextIn?: number; designation?: number; cardId?: number | null; stopAfter?: number } = {}) => {
    const step = frequency === "MONTHLY" ? 30 : frequency === "QUARTERLY" ? 91 : 365;
    const p = await db.recurringPlan.create({
      data: {
        donorId,
        organizationId: orgs[org]!.id,
        campaignId: programOf(org).id,
        designationId: orgs[org]!.designations[opts.designation ?? 0]!.id,
        cardId: opts.cardId === undefined ? cards.get(donorId)?.id ?? null : opts.cardId,
        amountCents: amount,
        frequency,
        status: opts.status ?? "ACTIVE",
        startedAt: daysAgo(startDays),
        nextChargeAt: opts.status === "CANCELLED" ? null : opts.nextIn === undefined ? null : opts.nextIn >= 0 ? daysAhead(opts.nextIn, 9) : daysAgo(-opts.nextIn, 9),
        pausedAt: opts.status === "PAUSED" ? daysAgo(20) : null,
        cancelledAt: opts.status === "CANCELLED" ? daysAgo(opts.stopAfter ?? 40) : null,
      },
    });
    const stop = opts.status === "CANCELLED" ? opts.stopAfter ?? 40 : opts.status === "PAUSED" ? 20 : 0;
    for (let d = startDays; d > stop; d -= step) {
      await gift({ donorId, org, amount, at: daysAgo(d, 9), source: "RECURRING", planId: p.id, designation: opts.designation });
    }
    return p;
  };

  await plan(amina.id, 0, 5000, "MONTHLY", 610, { nextIn: 6 });
  await plan(amina.id, 1, 15000, "QUARTERLY", 540, { nextIn: 38, designation: 1, cardId: aminaBackup.id });
  await gift({ donorId: amina.id, org: 3, designation: 1, campaignId: programOf(3).id, amount: 125000, at: daysAgo(250), coverFee: true, comment: "Zakat for this year." });
  await gift({ donorId: amina.id, org: 3, designation: 1, campaignId: programOf(3).id, amount: 110000, at: daysAgo(615), comment: "Zakat." });
  await gift({ donorId: amina.id, org: 3, designation: 3, campaignId: campaigns[7]!.id, amount: 30000, at: daysAgo(18), coverFee: true });
  await gift({ donorId: amina.id, org: 2, campaignId: campaigns[5]!.id, amount: 25000, at: daysAgo(44), dedication: "MEMORY", dedicationName: "Dr. Halima Yusuf" });
  await gift({ donorId: amina.id, org: 2, designation: 2, campaignId: null, amount: 15000, at: daysAgo(300), comment: "Two seats for the spring gala." });
  await gift({ donorId: amina.id, org: 0, campaignId: campaigns[1]!.id, amount: 10000, at: daysAgo(9), coverFee: true });
  await gift({ donorId: amina.id, org: 1, campaignId: campaigns[3]!.id, amount: 7500, at: daysAgo(150) });
  await gift({ donorId: amina.id, org: 0, designation: 2, amount: 20000, at: daysAgo(380), method: "CHECK", checkNumber: "2217", submittedById: finance.id, reviewedById: reviewer.id });
  await gift({ donorId: amina.id, org: 1, amount: 5000, at: daysAgo(70), status: "REFUNDED", comment: "Duplicate of an earlier gift." });

  for (const d of donors.slice(1)) {
    const favorite = between(0, 3);
    const count = between(1, 8);
    for (let i = 0; i < count; i++) {
      const org = rand() < 0.65 ? favorite : between(0, 3);
      const appeal = rand() < 0.4 ? pick(activeAppeals.filter((c) => c.organizationId === orgs[org]!.id)) : undefined;
      const at = daysAgo(between(appeal ? 1 : 3, appeal ? 35 : 760), between(7, 21));
      const method: PaymentMethod = rand() < 0.85 && cards.has(d.id) ? "CARD" : pick(["CHECK", "BANK_TRANSFER", "CASH"] as const);
      await gift({
        donorId: d.id,
        org,
        campaignId: appeal?.id,
        designation: org === 3 && rand() < 0.3 ? between(1, 2) : 0,
        amount: pick([2500, 5000, 5000, 7500, 10000, 10000, 15000, 25000, 50000, 100000]),
        at,
        method,
        coverFee: method === "CARD" && rand() < 0.45,
        isAnonymous: rand() < 0.08,
        submittedById: method === "CARD" ? undefined : finance.id,
        reviewedById: method === "CARD" ? undefined : reviewer.id,
        checkNumber: method === "CHECK" ? String(between(1000, 9999)) : undefined,
      });
    }
  }
  for (const c of activeAppeals) {
    const window = Math.max(1, Math.floor((now.getTime() - c.startsAt.getTime()) / DAY));
    for (let i = 0; i < 24; i++) {
      await gift({ donorId: pick(donors.slice(1, 34)).id, org: CAMPAIGNS[campaigns.indexOf(c)]!.org, campaignId: c.id, amount: pick([2500, 5000, 10000, 10000, 25000, 25000, 50000, 100000, 250000]), at: daysAgo(between(1, window), between(7, 21)), coverFee: rand() < 0.4 });
    }
  }
  for (const c of closedAppeals) {
    for (let i = 0; i < 14; i++) {
      await gift({ donorId: pick(donors.slice(1, 30)).id, org: CAMPAIGNS[campaigns.indexOf(c)]!.org, campaignId: c.id, amount: pick([5000, 10000, 25000, 50000, 150000]), at: daysAgo(between(125, 195)) });
    }
  }

  await plan(donors[3]!.id, 2, 7500, "MONTHLY", 200, { nextIn: -1 });
  await plan(donors[5]!.id, 0, 2500, "MONTHLY", 400, { nextIn: -2 });
  await plan(donors[8]!.id, 3, 10000, "MONTHLY", 160, { nextIn: 12, designation: 2 });
  await plan(donors[11]!.id, 1, 30000, "ANNUALLY", 700, { nextIn: 30 });
  await plan(donors[14]!.id, 0, 4000, "MONTHLY", 300, { status: "PAUSED" });
  await plan(donors[17]!.id, 2, 5000, "QUARTERLY", 500, { status: "CANCELLED", stopAfter: 60 });
  await plan(donors[20]!.id, 3, 20000, "MONTHLY", 90, { nextIn: 3 });

  await gift({ donorId: donors[6]!.id, org: 2, amount: 50000, at: daysAgo(2), status: "FAILED", failureReason: "Card declined by issuer (do_not_honor)." });
  await gift({ donorId: donors[9]!.id, org: 0, amount: 12000, at: daysAgo(1, 11), method: "CHECK", status: "PENDING_REVIEW", checkNumber: "4471", submittedById: finance.id, comment: "Mailed with a note for the weekend program." });
  await gift({ donorId: donors[12]!.id, org: 3, designation: 1, amount: 250000, at: daysAgo(2, 15), method: "BANK_TRANSFER", status: "PENDING_REVIEW", submittedById: finance.id });
  await gift({ donorId: donors[15]!.id, org: 1, designation: 1, amount: 40000, at: daysAgo(0, 9), method: "WIRE", status: "PENDING_REVIEW", submittedById: reviewer.id });
  await gift({ donorId: donors[19]!.id, org: 2, amount: 6000, at: daysAgo(3, 10), method: "CASH", status: "PENDING_REVIEW", submittedById: finance.id, comment: "Collected at the clinic open day." });
  await gift({ donorId: donors[22]!.id, org: 0, amount: 30000, at: daysAgo(26), method: "CHECK", status: "REJECTED", checkNumber: "1043", submittedById: finance.id, reviewedById: reviewer.id });

  const year = now.getFullYear();
  for (const d of created) {
    if (d.status === "REFUNDED") {
      await db.donation.update({ where: { id: d.id }, data: { refundedAt: addHours(d.at, 30), refundReason: "Donor requested — duplicate gift." } });
    }
    if ((d.status !== "SUCCEEDED" && d.status !== "REFUNDED") || !d.taxDeductible) continue;
    await db.taxReceipt.create({
      data: {
        number: `${orgs[d.org]!.slug.slice(0, 3).toUpperCase()}-${d.at.getFullYear()}-${code(6)}`,
        donationId: d.id,
        donorId: d.donorId,
        organizationId: orgs[d.org]!.id,
        amountCents: d.gross,
        issuedAt: addHours(d.at, 1),
        ...(d.status === "REFUNDED" ? { status: "VOIDED" as const, voidedAt: addHours(d.at, 30), voidReason: "Gift refunded" } : {}),
      },
    });
  }

  const lastYear = created.filter((d) => d.status === "SUCCEEDED" && d.at.getFullYear() === year - 1);
  const pairs = new Map<string, { donorId: number; org: number; total: number; count: number }>();
  for (const d of lastYear) {
    const key = `${d.donorId}:${d.org}`;
    const p = pairs.get(key) ?? { donorId: d.donorId, org: d.org, total: 0, count: 0 };
    p.total += d.gross;
    p.count++;
    pairs.set(key, p);
  }
  for (const p of pairs.values()) {
    await db.annualStatement.create({
      data: { number: `${orgs[p.org]!.slug.slice(0, 3).toUpperCase()}-S${year - 1}-${code(5)}`, donorId: p.donorId, organizationId: orgs[p.org]!.id, year: year - 1, totalCents: p.total, giftCount: p.count, issuedAt: new Date(year, 0, 20, 9) },
    });
  }

  for (const [orgIndex, org] of orgs.entries()) {
    const settled = created.filter((d) => d.org === orgIndex && d.method === "CARD" && (d.status === "SUCCEEDED" || d.status === "REFUNDED") && d.at < daysAgo(10));
    for (let m = 0; m < 3; m++) {
      const from = daysAgo(10 + (m + 1) * 30);
      const to = daysAgo(10 + m * 30);
      const batch = settled.filter((d) => d.at >= from && d.at < to);
      if (!batch.length) continue;
      const gross = batch.filter((d) => d.status === "SUCCEEDED").reduce((s, d) => s + d.gross, 0);
      const fees = batch.reduce((s, d) => s + d.fee, 0);
      const discrepancy = orgIndex === 2 && m === 1;
      const pending = m === 0;
      const reported = discrepancy ? gross - 2500 : gross;
      const payout = await db.payout.create({
        data: {
          reference: `po_${code(14).toLowerCase()}`,
          organizationId: org.id,
          arrivalDate: addHours(to, 48),
          grossCents: reported,
          feesCents: fees,
          netCents: reported - fees,
          status: pending ? "PENDING" : discrepancy ? "DISCREPANCY" : "RECONCILED",
          reconciledAt: pending ? null : addHours(to, 72),
          note: discrepancy ? "Provider payout is $25.00 short of the ledger. Ticket opened with the payment provider." : null,
        },
      });
      await db.donation.updateMany({ where: { id: { in: batch.map((d) => d.id) } }, data: { payoutId: payout.id } });
    }
  }

  const events = await Promise.all([
    db.event.create({ data: { organizationId: orgs[0]!.id, slug: "harvest-dinner", title: "Harvest community dinner", description: "A family-style dinner cooked with produce from our partner farms. Meet the pantry teams and hear how this year's deliveries went.", location: "Riverbend warehouse, 220 Mill Street", startsAt: daysAhead(12, 18), endsAt: daysAhead(12, 21), capacity: 120, status: "PUBLISHED" } }),
    db.event.create({ data: { organizationId: orgs[2]!.id, slug: "lighthouse-van-launch", title: "Lighthouse van launch", description: "Tour the new mobile health van, meet the clinicians and celebrate with the donors who made it possible.", location: "Harbor Health Clinic parking lot", startsAt: daysAhead(26, 11), endsAt: daysAhead(26, 14), capacity: 80, status: "PUBLISHED" } }),
    db.event.create({ data: { organizationId: orgs[1]!.id, slug: "scholars-night", title: "Scholars' night", description: "First-generation scholars share their stories from their first semester.", location: "Denver Central Library, Level 5", startsAt: daysAhead(40, 18, 30), endsAt: daysAhead(40, 20, 30), capacity: null, status: "DRAFT" } }),
    db.event.create({ data: { organizationId: orgs[3]!.id, slug: "shelter-open-house", title: "Shelter open house", description: "See the renovated family rooms and meet our case managers.", location: "Open Shelter, 900 Commerce Street", startsAt: daysAgo(35, 15), endsAt: addHours(daysAgo(35, 15), 3), capacity: 60, status: "PUBLISHED" } }),
  ]);
  const rsvps = [
    [0, amina.id, 1], [1, amina.id, 0], [0, donors[2]!.id, 2], [0, donors[4]!.id, 0], [0, donors[7]!.id, 1], [1, donors[10]!.id, 0], [1, donors[13]!.id, 3], [3, donors[16]!.id, 1], [3, amina.id, 0], [3, donors[21]!.id, 0],
  ] as const;
  for (const [e, donorId, guests] of rsvps) await db.eventRsvp.create({ data: { eventId: events[e]!.id, donorId, guests } });

  const shiftDefs = [
    { org: 0, title: "Pantry sorting", location: "Riverbend warehouse", day: -9, hour: 9, hours: 3, slots: 8, event: null },
    { org: 0, title: "Mobile market setup", location: "Eastside Community Center", day: -2, hour: 8, hours: 4, slots: 6, event: null },
    { org: 0, title: "Weekend kit packing", location: "Riverbend warehouse", day: 4, hour: 10, hours: 3, slots: 12, event: null },
    { org: 0, title: "Harvest dinner servers", location: "Riverbend warehouse", day: 12, hour: 17, hours: 4, slots: 10, event: 0 },
    { org: 2, title: "Clinic greeters", location: "Harbor Health Clinic", day: 7, hour: 8, hours: 4, slots: 4, event: null },
    { org: 3, title: "Hygiene kit assembly", location: "Open Shelter, Hall B", day: 9, hour: 13, hours: 3, slots: 15, event: null },
    { org: 3, title: "Donation intake", location: "Open Shelter loading dock", day: -16, hour: 9, hours: 5, slots: 5, event: null },
  ];
  const shifts = [];
  for (const s of shiftDefs) {
    const startsAt = daysAhead(s.day, s.hour);
    shifts.push(await db.volunteerShift.create({ data: { organizationId: orgs[s.org]!.id, eventId: s.event === null ? null : events[s.event]!.id, title: s.title, description: "Closed-toe shoes recommended. We'll provide gloves, aprons and snacks.", location: s.location, startsAt, endsAt: addHours(startsAt, s.hours), slots: s.slots, status: "PUBLISHED" } }));
  }
  const signups: [number, number, "SIGNED_UP" | "ATTENDED" | "NO_SHOW" | "CANCELLED"][] = [
    [0, amina.id, "ATTENDED"], [0, donors[2]!.id, "ATTENDED"], [0, donors[4]!.id, "ATTENDED"], [0, donors[7]!.id, "NO_SHOW"], [0, donors[24]!.id, "ATTENDED"],
    [1, donors[2]!.id, "SIGNED_UP"], [1, donors[10]!.id, "SIGNED_UP"], [1, donors[26]!.id, "SIGNED_UP"],
    [2, amina.id, "SIGNED_UP"], [2, donors[4]!.id, "SIGNED_UP"], [2, donors[13]!.id, "SIGNED_UP"], [2, donors[18]!.id, "CANCELLED"],
    [3, donors[7]!.id, "SIGNED_UP"], [3, donors[24]!.id, "SIGNED_UP"],
    [4, donors[16]!.id, "SIGNED_UP"],
    [5, amina.id, "SIGNED_UP"], [5, donors[21]!.id, "SIGNED_UP"],
    [6, amina.id, "ATTENDED"], [6, donors[21]!.id, "ATTENDED"],
  ];
  for (const [s, donorId, status] of signups) await db.shiftSignup.create({ data: { shiftId: shifts[s]!.id, donorId, status, createdAt: daysAgo(between(20, 40)) } });

  for (const o of [0, 2, 3]) await db.orgFollow.create({ data: { donorId: amina.id, organizationId: orgs[o]!.id } });
  for (const d of donors.slice(1, 25)) if (rand() < 0.6) await db.orgFollow.create({ data: { donorId: d.id, organizationId: orgs[between(0, 3)]!.id } }).catch(() => null);

  await db.notification.createMany({
    data: [
      { donorId: amina.id, title: "Update: Winter pantry drive", body: "Halfway there — 31 pantries stocked", href: `/campaigns/${campaigns[1]!.slug}`, createdAt: daysAgo(12) },
      { donorId: amina.id, title: "Update: Flood recovery fund", body: "First 400 hygiene kits delivered", href: `/campaigns/${campaigns[7]!.slug}`, createdAt: daysAgo(9) },
      { donorId: amina.id, title: "Your receipt is ready", body: "Your tax receipt for the Winter pantry drive gift is in your portal.", href: "/portal/receipts", createdAt: daysAgo(9), readAt: daysAgo(8) },
      { donorId: amina.id, title: `Your ${year - 1} statements are ready`, body: "Download a consolidated giving statement for each organization you supported.", href: "/portal/receipts", createdAt: new Date(year, 0, 20, 9), readAt: new Date(year, 0, 21, 9) },
      { donorId: amina.id, title: "You're signed up: Weekend kit packing", body: "Thank you for volunteering with Riverbend Food Bank.", href: "/portal/volunteer", createdAt: daysAgo(22), readAt: daysAgo(22) },
    ],
  });

  await db.donorNote.createMany({
    data: [
      { donorId: amina.id, staffId: finance.id, body: "Prefers Zakat gifts to be receipted separately from Sadaqah. Confirmed by phone.", createdAt: daysAgo(240) },
      { donorId: amina.id, staffId: admin.id, body: "Invited to join the Riverbend donor advisory circle next spring.", createdAt: daysAgo(30) },
    ],
  });

  const ref = (i: number) => created[created.length - 1 - i]!.reference;
  await db.outboxEvent.createMany({
    data: [
      ...Array.from({ length: 18 }, (_, i) => ({ type: i % 3 ? "DonationSucceeded" : "TaxReceiptIssued", target: ["EMAIL", "CRM", "DOCUMENTS"][i % 3]!, aggregate: i % 3 ? "Donation" : "TaxReceipt", aggregateId: ref(i + 8), payload: { reference: ref(i + 8) }, status: "DELIVERED" as const, attempts: 1, deliveredAt: daysAgo(between(1, 20)), createdAt: daysAgo(between(1, 20)) })),
      { type: "DonationSucceeded", target: "CRM", aggregate: "Donation", aggregateId: ref(3), payload: { reference: ref(3) }, status: "FAILED", attempts: 5, lastError: "CRM responded 503 Service Unavailable", createdAt: daysAgo(3), nextAttemptAt: daysAgo(2) },
      { type: "DonorsMerged", target: "CRM", aggregate: "Donor", aggregateId: String(donors[5]!.id), payload: { kept: donors[5]!.email }, status: "FAILED", attempts: 5, lastError: "Request timed out after 10000 ms", createdAt: daysAgo(5), nextAttemptAt: daysAgo(4) },
      { type: "TaxReceiptIssued", target: "DOCUMENTS", aggregate: "TaxReceipt", aggregateId: ref(1), payload: { reference: ref(1) }, status: "PENDING", attempts: 1, lastError: "Document store returned 502", createdAt: daysAgo(0, 8), nextAttemptAt: daysAhead(0, 23, 30) },
      { type: "DonationRefunded", target: "PAYMENTS", aggregate: "Donation", aggregateId: ref(2), payload: { reference: ref(2) }, status: "PENDING", attempts: 0, createdAt: daysAgo(0, 9), nextAttemptAt: daysAhead(1, 0, 5) },
    ],
  });

  await db.messageLog.createMany({
    data: [
      { to: amina.email, subject: "Thank you for your gift to Riverbend Food Bank", templateKey: "gift_thank_you", body: "Dear Amina, thank you for your gift…", delivered: false, createdAt: daysAgo(9) },
      { to: amina.email, subject: "Your tax receipt from Riverbend Food Bank", templateKey: "tax_receipt", body: "Dear Amina, attached is your receipt…", delivered: false, createdAt: daysAgo(9) },
      { to: donors[3]!.email, subject: "We couldn't process your gift to Harbor Health Clinic", templateKey: "recurring_failed", body: "Your recurring gift didn't go through…", delivered: false, createdAt: daysAgo(31) },
      { to: amina.email, subject: "You're signed up: Weekend kit packing", templateKey: "shift_confirmed", body: "Thank you for volunteering…", delivered: false, createdAt: daysAgo(22) },
    ],
  });

  await db.auditLog.createMany({
    data: [
      { staffId: admin.id, actor: admin.email, action: "Onboarded organization", entity: "Organization", entityId: String(orgs[3]!.id), detail: orgs[3]!.name, createdAt: daysAgo(400) },
      { staffId: admin.id, actor: admin.email, action: "Granted staff access", entity: "StaffUser", entityId: String(coordinator.id), detail: `${coordinator.email} as VOLUNTEER_COORDINATOR`, createdAt: daysAgo(380) },
      { staffId: finance.id, actor: finance.email, action: "Generated annual statements", entity: "AnnualStatement", detail: `${pairs.size} statements for ${year - 1}`, createdAt: new Date(year, 0, 20, 9) },
      { staffId: reviewer.id, actor: reviewer.email, action: "Rejected offline gift", entity: "Donation", detail: "Check returned unsigned", createdAt: daysAgo(25) },
      { staffId: finance.id, actor: finance.email, action: "Refunded gift", entity: "Donation", detail: "Donor requested — duplicate gift.", createdAt: daysAgo(69) },
      { staffId: finance.id, actor: finance.email, action: "Flagged payout discrepancy", entity: "Payout", detail: "Provider payout is $25.00 short of the ledger.", createdAt: daysAgo(37) },
      { staffId: admin.id, actor: admin.email, action: "Created campaign", entity: "Campaign", entityId: String(campaigns[7]!.id), detail: campaigns[7]!.title, createdAt: daysAgo(30) },
      { staffId: admin.id, actor: admin.email, action: "Posted campaign update", entity: "Campaign", entityId: String(campaigns[5]!.id), detail: "Matching pledge unlocked", createdAt: daysAgo(6) },
      { staffId: coordinator.id, actor: coordinator.email, action: "Marked attendance", entity: "VolunteerShift", entityId: String(shifts[0]!.id), detail: "Pantry sorting", createdAt: daysAgo(8) },
      { staffId: finance.id, actor: finance.email, action: "Recorded offline gift", entity: "Donation", detail: "Check #4471", createdAt: daysAgo(1, 11) },
    ],
  });

  console.log(`Seeded ${orgs.length} organizations, ${donors.length} donors and ${created.length} gifts.`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(() => db.$disconnect());
