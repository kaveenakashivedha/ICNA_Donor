import type { Metadata } from "next";
import { db } from "~/server/db";
import { requireDonor } from "~/server/auth";
import { supportRequestAction } from "~/app/actions/portal";
import { Flash, PageHeader } from "~/components/ui";
import { param, type SearchParams } from "~/lib/form";

export const metadata: Metadata = { title: "Help & support" };

const FAQ = [
  ["Where is my tax receipt?", "Every tax-deductible gift gets a receipt the moment it completes. Find them under My receipts, or in the email we sent. Yearly statements are added after each organization closes its year."],
  ["How do I change or stop a monthly gift?", "Go to Recurring giving. You can change the amount, switch cards, pause or cancel at any time. Changes apply from the next scheduled gift."],
  ["Why can't I edit a donation?", "Gift records belong to the organization that received them. If something is wrong, send them a message below and their finance team will correct it."],
  ["I gave by check or cash. Why isn't it showing yet?", "Offline gifts are reviewed by the organization's finance team before they're added. Once approved, the gift and its receipt appear automatically."],
  ["Is my card information safe?", "Card details go straight to the payment provider. Kindred only stores the card brand and the last four digits."],
];

export default async function HelpPage({ searchParams }: { searchParams: SearchParams }) {
  await requireDonor();
  const sp = await searchParams;
  const orgs = await db.organization.findMany({ where: { isActive: true }, orderBy: { name: "asc" } });
  return (
    <>
      <PageHeader title="Help & support" description="Answers to common questions, or send a message straight to an organization." />
      <Flash ok={param(sp, "ok")} error={param(sp, "error")} />
      <div className="grid gap-6 xl:grid-cols-[1.3fr_1fr]">
        <section className="card divide-y divide-line">
          {FAQ.map(([q, a]) => (
            <details key={q} className="group px-5 py-4">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-3 font-medium [&::-webkit-details-marker]:hidden">
                {q}
                <span className="text-ink-faint transition-transform group-open:rotate-45" aria-hidden="true">+</span>
              </summary>
              <p className="mt-2 text-[13px] leading-relaxed text-ink-muted">{a}</p>
            </details>
          ))}
        </section>
        <section className="card card-pad">
          <h2 className="text-[15px] font-semibold">Send a message</h2>
          <form action={supportRequestAction} className="mt-4 space-y-4">
            <div>
              <label htmlFor="organizationId" className="label">To</label>
              <select id="organizationId" name="organizationId" className="input">
                <option value="">Kindred support</option>
                {orgs.map((o) => (
                  <option key={o.id} value={o.id}>{o.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="subject" className="label">Subject</label>
              <input id="subject" name="subject" className="input" required maxLength={200} />
            </div>
            <div>
              <label htmlFor="message" className="label">Message</label>
              <textarea id="message" name="message" rows={5} className="input" required maxLength={2000} />
            </div>
            <button type="submit" className="btn-primary">Send message</button>
          </form>
        </section>
      </div>
    </>
  );
}
