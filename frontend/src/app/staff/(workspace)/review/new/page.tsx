import type { Metadata } from "next";
import Link from "next/link";
import { OfflineForm } from "~/components/offline-form";
import { Icon, PageHeader } from "~/components/ui";
import { apiGet } from "~/lib/api";
import { FINANCE, accessToken, requireStaff } from "~/lib/auth";
import { param, qs, type SearchParams } from "~/lib/form";
import type { DesignationOptions } from "~/lib/giving";
import { today } from "~/lib/offline";

export const metadata: Metadata = { title: "Add offline giving" };

type Donor = { id: string; name: string; email: string };

export default async function NewOfflineGivingPage({ searchParams }: { searchParams: SearchParams }) {
  await requireStaff(FINANCE);
  const sp = await searchParams;
  const q = param(sp, "q") ?? "";
  const token = await accessToken();
  const [options, found] = await Promise.all([
    apiGet<DesignationOptions>("/api/v1/donations/options/", token),
    q.trim() ? apiGet<{ results: Donor[] }>(`/api/v1/donor/search/${qs({ q })}`, token) : { results: [] },
  ]);
  const donor = found.results.find((d) => d.id === param(sp, "donor"));

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader back={{ href: "/staff/review", label: "Offline giving review" }} title="Add offline giving" description="Record a donation or pledge on behalf of a donor." />
      <section className="card card-pad mb-4">
        <h2 className="text-[15px] font-semibold">Select donor</h2>
        <p className="text-[13px] text-ink-muted">Finds donors who have signed in to the portal.</p>
        <form className="mt-3 flex gap-2">
          <input name="q" defaultValue={q} required placeholder="Name or email" aria-label="Name or email" className="input" />
          <button className="btn-secondary"><Icon name="search" size={16} /> Search</button>
        </form>
        {q && (
          <ul className="mt-3 space-y-2">
            {found.results.map((d) => (
              <li key={d.id}>
                <Link href={`/staff/review/new${qs({ q, donor: d.id })}`} aria-current={d.id === donor?.id ? "true" : undefined} className={`flex items-center justify-between rounded-lg border px-3 py-2 text-[13px] ${d.id === donor?.id ? "border-brand-700 bg-brand-50" : "border-line hover:bg-mist"}`}>
                  <span><span className="font-medium">{d.name || d.email}</span>{d.name && <span className="text-ink-muted"> · {d.email}</span>}</span>
                  {d.id === donor?.id && <Icon name="check" size={16} className="text-brand-700" />}
                </Link>
              </li>
            ))}
            {!found.results.length && <li className="text-[13px] text-ink-muted">No donors found.</li>}
          </ul>
        )}
      </section>
      {/* The key starts a clean form for each donor */}
      {donor && <OfflineForm key={donor.id} staff donorId={donor.id} options={options} today={today()} />}
    </div>
  );
}
