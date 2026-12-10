import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";

export const DONOR_COOKIE = "dp_donor";
export const STAFF_COOKIE = "dp_staff";

const MAX_AGE = 60 * 60 * 12;

function secret() {
  return process.env.SESSION_SECRET ?? "dev-only-session-secret";
}

function sign(value: string) {
  return createHmac("sha256", secret()).update(value).digest("base64url");
}

export function encodeSession(id: number) {
  const body = `${id}.${Math.floor(Date.now() / 1000) + MAX_AGE}`;
  return `${body}.${sign(body)}`;
}

export function decodeSession(token: string | undefined) {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [id, exp, mac] = parts as [string, string, string];
  const expected = Buffer.from(sign(`${id}.${exp}`));
  const given = Buffer.from(mac);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  if (Number(exp) < Date.now() / 1000) return null;
  const numeric = Number(id);
  return Number.isInteger(numeric) ? numeric : null;
}

export async function setSession(name: string, id: number) {
  const jar = await cookies();
  jar.set(name, encodeSession(id), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.COOKIE_SECURE === "true",
    path: "/",
    maxAge: MAX_AGE,
  });
}

export async function clearSession(name: string) {
  const jar = await cookies();
  jar.delete(name);
}

export async function readSession(name: string) {
  const jar = await cookies();
  return decodeSession(jar.get(name)?.value);
}
