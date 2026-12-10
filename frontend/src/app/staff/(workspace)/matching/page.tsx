import Link from "next/link";
import type { Metadata } from "next";
import type { Donor } from "@prisma/client";
import { db } from "~/server/db";
import { ADMIN, requireStaff } from "~/server/auth";
import { mergeDonorsAction } from "~/app/actions/staff";
import { Badge, Empty, Field, Flash, PageHeader } from "~/components/ui";
import { date } from "~/lib/format";
import { param, type SearchParams } from "~/lib/form";

export const metadata: Metadata = { title: "Donor matching" };

type Candidate = { reason: string; donors: (Donor & { _count: { donations: number } })[] };

const digits = (p?: string | null) => (p ?? "").replace(/\D/g, "").slice(-10);
const plain = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();

export default async function MatchingPage({ searchParams }: { searchParams: SearchParams }) {
  await requireStaff(ADMIN);
  const sp = await searchParams;
  const donors = await db.donor.findMany({ where: { mergedIntoId: null }, include: { _count: { select: { donations: true } } }, orderBy: { createdAt: "asc" } });

  const groups = new Map<string, Candidate>();
  const add = (key: string, reason: string, d: Candidate["donors"][number]) => {
    const g = groups.get(key) ?? { reason, donors: [] };
    if (!g.donors.some((x) => x.id === d.id)) g.donors.push(d);
    groups.set(key, g);
  };
  for (const d of donors) {
    add(`n:${plain(d.firstName)} ${plain(d.lastName)}`, "Same name", d);
    if (digits(d.phone).length >= 7) add(`p:${digits(d.phone)}`, "Same phone number", d);
    const local = plain(d.email.split("@")[0]!.replace(/\+.*$/, "")).replace(/[^a-z]/g, "");
    if (local.length >= 6) add(`e:${local}`, "Similar email", d);
  }
  const seen = new Set<string>();
  const candidates = [...groups.values()].filter((g) => {
    if (g.donors.length < 2) return false;
    const sig = g.donors.map((d) => d.id).sort().join("-");
    if (seen.has(sig)) return false;
    seen.add(sig);
    return true;
  });

  return (
    <>
      <PageHeader title="Donor matching" description="Find donors who signed up more than once and merge them so their giving history, receipts and statements live on one record." />
      <Flash ok={param(sp, "ok")} error={param(sp, "error")} />
      {candidates.length ? (
        <div className="space-y-4">
          {candidates.map((g) => {
            const [keep, ...rest] = [...g.donors].sort((a, b) => b._count.donations - a._count.donations);
            return (
              <section key={g.donors.map((d) => d.id).join("-")} className="card overflow-hidden">
                <div className="flex items-center justify-between border-b border-line bg-mist/60 px-5 py-3">
                  <p className="text-[13px] font-medium">{g.donors.length} possible duplicates</p>
                  <Badge tone="amber">{g.reason}</Badge>
                </div>
                <div className="grid gap-px bg-line sm:grid-cols-2">
                  {g.donors.map((d) => (
                    <div key={d.id} className="bg-white p-5">
                      <div className="flex items-center justify-between gap-2">
                        <Link href={`/staff/donors/${d.id}`} className="font-semibold hover:text-brand-700">{d.firstName} {d.lastName}</Link>
                        {d.id === keep!.id && <Badge tone="green">Suggested to keep</Badge>}
                      </div>
                      <dl className="mt-2 space-y-1 text-[13px] text-ink-soft">
                        <div>{d.email}</div>
                        <div>{d.phone ?? "No phone"} · {[d.city, d.region].filter(Boolean).join(", ") || "No address"}</div>
                        <div className="text-ink-muted">{d._count.donations} gifts · joined {date(d.createdAt)}</div>
                      </dl>
                    </div>
                  ))}
                </div>
                {rest.map((m) => (
                  <form key={m.id} action={mergeDonorsAction} className="flex flex-wrap items-center gap-3 border-t border-line px-5 py-3 text-[13px]">
                    <input type="hidden" name="keepId" value={keep!.id} />
                    <input type="hidden" name="mergeId" value={m.id} />
                    <span className="text-ink-soft">Merge <strong className="font-medium text-ink">{m.email}</strong> into <strong className="font-medium text-ink">{keep!.email}</strong></span>
                    <button className="btn-primary btn-sm ml-auto">Merge records</button>
                  </form>
                ))}
              </section>
            );
          })}
        </div>
      ) : (
        <Empty icon="merge" title="No likely duplicates">Every donor record looks unique right now.</Empty>
      )}
      <section className="card card-pad mt-8 max-w-2xl">
        <h2 className="text-[15px] font-semibold">Merge by record number</h2>
        <p className="mt-1 text-[13px] text-ink-muted">Gifts, plans, receipts, cards and RSVPs move to the record you keep. The other record is retired and can no longer sign in.</p>
        <form action={mergeDonorsAction} className="mt-4 grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
          <Field label="Keep donor #" name="keepId" type="number" min={1} required />
          <Field label="Merge donor #" name="mergeId" type="number" min={1} required />
          <button className="btn-secondary">Merge</button>
        </form>
      </section>
    </>
  );
}
