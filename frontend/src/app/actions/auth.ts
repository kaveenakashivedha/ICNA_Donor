"use server";

import bcrypt from "bcryptjs";
import { redirect } from "next/navigation";
import { db } from "~/server/db";
import { audit } from "~/server/auth";
import { requestCode, verifyCode } from "~/server/otp";
import { DONOR_COOKIE, STAFF_COOKIE, clearSession, setSession } from "~/server/session";
import { isEmail, msg, str } from "~/lib/form";

export async function requestCodeAction(form: FormData) {
  const email = str(form, "email", 255).toLowerCase();
  if (!isEmail(email)) redirect(`/sign-in?error=${msg("Enter a valid email address.")}`);
  const result = await requestCode(email);
  if (!result.ok) redirect(`/sign-in?error=${msg(result.error)}`);
  redirect(`/sign-in?email=${encodeURIComponent(email)}&sent=1`);
}

export async function verifyCodeAction(form: FormData) {
  const email = str(form, "email", 255).toLowerCase();
  const result = await verifyCode(email, str(form, "code", 12));
  if (!result.ok) redirect(`/sign-in?email=${encodeURIComponent(email)}&sent=1&error=${msg(result.error)}`);
  await setSession(DONOR_COOKIE, result.donorId);
  redirect(result.isNew ? "/portal/profile?welcome=1" : "/portal");
}

export async function donorSignOutAction() {
  await clearSession(DONOR_COOKIE);
  redirect("/");
}

export async function staffSignInAction(form: FormData) {
  const email = str(form, "email", 255).toLowerCase();
  const password = str(form, "password", 200);
  const staff = await db.staffUser.findUnique({ where: { email } });
  const valid = staff?.isActive ? await bcrypt.compare(password, staff.passwordHash) : false;
  if (!staff || !valid) redirect(`/staff/sign-in?email=${encodeURIComponent(email)}&error=${msg("That email and password don't match an active staff account.")}`);
  await db.staffUser.update({ where: { id: staff.id }, data: { lastLoginAt: new Date() } });
  await audit(staff, "Signed in", "StaffUser", staff.id);
  await setSession(STAFF_COOKIE, staff.id);
  redirect("/staff");
}

export async function staffSignOutAction() {
  await clearSession(STAFF_COOKIE);
  redirect("/staff/sign-in");
}
