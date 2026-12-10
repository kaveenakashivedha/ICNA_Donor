import { createHash, randomInt } from "node:crypto";
import { db } from "~/server/db";
import { sendTemplate } from "~/server/messaging";

const TTL_MINUTES = 10;
const MAX_ATTEMPTS = 5;
const MAX_CODES_PER_HOUR = 5;

const hash = (email: string, code: string) =>
  createHash("sha256").update(`${email}:${code}:${process.env.SESSION_SECRET ?? "dev-only-session-secret"}`).digest("hex");

function demoCodeFor(email: string) {
  const demo = process.env.DEMO_DONOR_CODE;
  if (!demo || process.env.SEED_DEMO_DATA === "false") return null;
  return email.endsWith("@example.com") ? demo : null;
}

export async function requestCode(rawEmail: string) {
  const email = rawEmail.trim().toLowerCase();
  const recent = await db.loginCode.count({ where: { email, createdAt: { gte: new Date(Date.now() - 3_600_000) } } });
  if (recent >= MAX_CODES_PER_HOUR) return { ok: false as const, error: "Too many codes requested. Try again in an hour." };
  const code = demoCodeFor(email) ?? String(randomInt(0, 1_000_000)).padStart(6, "0");
  await db.loginCode.updateMany({ where: { email, usedAt: null }, data: { usedAt: new Date() } });
  await db.loginCode.create({ data: { email, codeHash: hash(email, code), expiresAt: new Date(Date.now() + TTL_MINUTES * 60_000) } });
  await sendTemplate("sign_in_code", email, { code, minutes: TTL_MINUTES });
  return { ok: true as const };
}

export async function verifyCode(rawEmail: string, rawCode: string) {
  const email = rawEmail.trim().toLowerCase();
  const code = rawCode.replace(/\D/g, "");
  const record = await db.loginCode.findFirst({ where: { email, usedAt: null }, orderBy: { createdAt: "desc" } });
  if (!record || record.expiresAt < new Date()) return { ok: false as const, error: "That code has expired. Request a new one." };
  if (record.attempts >= MAX_ATTEMPTS) return { ok: false as const, error: "Too many attempts. Request a new code." };
  if (record.codeHash !== hash(email, code)) {
    await db.loginCode.update({ where: { id: record.id }, data: { attempts: { increment: 1 } } });
    return { ok: false as const, error: "That code isn't right. Check the email and try again." };
  }
  await db.loginCode.update({ where: { id: record.id }, data: { usedAt: new Date() } });
  const donor = await db.donor.upsert({
    where: { email },
    update: { lastSignInAt: new Date() },
    create: { email, firstName: "", lastName: "", lastSignInAt: new Date() },
  });
  return { ok: true as const, donorId: donor.mergedIntoId ?? donor.id, isNew: !donor.firstName };
}
