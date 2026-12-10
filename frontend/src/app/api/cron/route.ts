import { NextResponse } from "next/server";
import { chargeDuePlans } from "~/server/giving";
import { processOutbox } from "~/server/outbox";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const plans = await chargeDuePlans();
  const outbox = await processOutbox(200);
  return NextResponse.json({ plans, outbox });
}
