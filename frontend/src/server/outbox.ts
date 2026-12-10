import type { Prisma } from "@prisma/client";
import { db } from "~/server/db";
import { sendTemplate } from "~/server/messaging";

export type Target = "EMAIL" | "CRM" | "DOCUMENTS" | "PAYMENTS";

export const TARGET_LABEL: Record<Target, string> = {
  EMAIL: "Email",
  CRM: "CRM",
  DOCUMENTS: "Document store",
  PAYMENTS: "Payment provider",
};

const TARGET_URL: Record<Exclude<Target, "EMAIL">, string | undefined> = {
  CRM: process.env.CRM_WEBHOOK_URL,
  DOCUMENTS: process.env.DOCUMENTS_WEBHOOK_URL,
  PAYMENTS: process.env.PAYMENTS_WEBHOOK_URL,
};

const MAX_ATTEMPTS = 5;

export async function publish(
  tx: Prisma.TransactionClient,
  type: string,
  aggregate: string,
  aggregateId: string | number,
  payload: Prisma.InputJsonObject,
  targets: Target[],
) {
  await tx.outboxEvent.createMany({
    data: targets.map((target) => ({
      type,
      target,
      aggregate,
      aggregateId: String(aggregateId),
      payload,
    })),
  });
}

async function deliver(event: { type: string; target: string; payload: Prisma.JsonValue }) {
  const payload = (event.payload ?? {}) as Record<string, unknown>;
  if (event.target === "EMAIL") {
    const to = String(payload.email ?? "");
    const template = String(payload.template ?? "");
    if (!to || !template) throw new Error("Email event is missing a recipient or template");
    const vars = (payload.vars ?? {}) as Record<string, string | number>;
    await sendTemplate(template, to, vars);
    return;
  }
  const url = TARGET_URL[event.target as Exclude<Target, "EMAIL">];
  if (!url) return;
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ type: event.type, payload }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`${event.target} responded ${res.status}`);
}

export async function processOutbox(limit = 25) {
  const due = await db.outboxEvent.findMany({
    where: { status: "PENDING", nextAttemptAt: { lte: new Date() } },
    orderBy: { createdAt: "asc" },
    take: limit,
  });
  let delivered = 0;
  let failed = 0;
  for (const event of due) {
    const claimed = await db.outboxEvent.updateMany({
      where: { id: event.id, status: "PENDING", attempts: event.attempts },
      data: { attempts: { increment: 1 } },
    });
    if (!claimed.count) continue;
    try {
      await deliver(event);
      await db.outboxEvent.update({
        where: { id: event.id },
        data: { status: "DELIVERED", deliveredAt: new Date(), lastError: null },
      });
      delivered++;
    } catch (err) {
      const attempts = event.attempts + 1;
      const giveUp = attempts >= MAX_ATTEMPTS;
      await db.outboxEvent.update({
        where: { id: event.id },
        data: {
          status: giveUp ? "FAILED" : "PENDING",
          lastError: (err instanceof Error ? err.message : String(err)).slice(0, 500),
          nextAttemptAt: new Date(Date.now() + 2 ** attempts * 30_000),
        },
      });
      failed++;
    }
  }
  return { processed: due.length, delivered, failed };
}

export function kickOutbox() {
  void processOutbox().catch((err) => console.error("Outbox processing failed:", err));
}

export async function retryEvent(id: number) {
  await db.outboxEvent.update({
    where: { id },
    data: { status: "PENDING", nextAttemptAt: new Date(), attempts: 0, lastError: null },
  });
  kickOutbox();
}
