import nodemailer from "nodemailer";
import { db } from "~/server/db";

export const PLATFORM_NAME = process.env.PLATFORM_NAME ?? "Kindred Giving";

export function render(text: string, vars: Record<string, string | number>) {
  return text.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, key: string) => String(vars[key] ?? ""));
}

let transporter: nodemailer.Transporter | null = null;

function mailer() {
  if (!process.env.SMTP_HOST) return null;
  transporter ??= nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT ?? 587),
    secure: Number(process.env.SMTP_PORT) === 465,
    auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS ?? "" } : undefined,
  });
  return transporter;
}

export async function sendEmail(to: string, subject: string, body: string, templateKey: string) {
  const transport = mailer();
  let delivered = false;
  if (transport) {
    await transport.sendMail({
      from: process.env.SMTP_FROM ?? "giving@kindredrelief.example",
      to,
      subject,
      text: body,
    });
    delivered = true;
  } else {
    console.log(`[email] to=${to} subject="${subject}"\n${body}\n`);
    delivered = true;
  }
  await db.messageLog.create({ data: { to, subject, body, templateKey, delivered } });
  return delivered;
}

export async function sendTemplate(key: string, to: string, vars: Record<string, string | number>) {
  const template = await db.messageTemplate.findUnique({ where: { key } });
  if (!template) throw new Error(`Message template "${key}" is missing`);
  const all = { platform: PLATFORM_NAME, ...vars };
  return sendEmail(to, render(template.subject, all), render(template.body, all), key);
}
