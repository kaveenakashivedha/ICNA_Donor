import type { Metadata } from "next";
import { savePreferencesAction, saveProfileAction } from "~/actions/profile";
import { KeepForm } from "~/components/keep-form";
import { Field, Flash, PageHeader, Toggle } from "~/components/ui";
import { apiGet } from "~/lib/api";
import { accessToken, requireDonor } from "~/lib/auth";
import { param, type SearchParams } from "~/lib/form";
import { EMAIL_PREFERENCES, type Profile } from "~/lib/profile";

export const metadata: Metadata = { title: "My profile" };

export default async function ProfilePage({ searchParams }: { searchParams: SearchParams }) {
  await requireDonor();
  const sp = await searchParams;
  const token = await accessToken();
  const [profile, preferences] = await Promise.all([
    apiGet<Profile>("/api/v1/donor/profile/", token),
    apiGet<Record<string, boolean>>("/api/v1/donor/notification-preferences/", token),
  ]);

  return (
    <>
      <PageHeader title="My profile" description={`Signed in as ${profile.email}`} />
      <Flash ok={param(sp, "ok")} error={param(sp, "error")} />
      <div className="grid items-start gap-6 xl:grid-cols-[1.4fr_1fr]">
        <section className="card card-pad">
          <h2 className="text-[15px] font-semibold">Name and address</h2>
          <p className="mb-5 mt-1 text-[13px] text-ink-muted">Printed on your tax receipts. A receipt cannot be issued without them.</p>
          <KeepForm action={saveProfileAction} button="Save details">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="First name" name="first_name" defaultValue={profile.first_name} required maxLength={150} autoComplete="given-name" />
              <Field label="Last name" name="last_name" defaultValue={profile.last_name} required maxLength={150} autoComplete="family-name" />
              <Field label="Street address" name="street" defaultValue={profile.street} required maxLength={255} autoComplete="street-address" className="sm:col-span-2" />
              <Field label="City" name="city" defaultValue={profile.city} required maxLength={100} autoComplete="address-level2" />
              <Field label="Province" name="province" defaultValue={profile.province} required maxLength={100} autoComplete="address-level1" />
              <Field label="Postal code" name="postal_code" defaultValue={profile.postal_code} required maxLength={20} autoComplete="postal-code" />
              <Field label="Country" name="country" defaultValue={profile.country} required maxLength={100} autoComplete="country-name" />
            </div>
          </KeepForm>
        </section>
        <section className="card card-pad">
          <h2 className="text-[15px] font-semibold">Emails you receive</h2>
          <form action={savePreferencesAction} className="mt-2 divide-y divide-line">
            {EMAIL_PREFERENCES.map((p) => <Toggle key={p.name} {...p} defaultChecked={preferences[p.name]} />)}
            <div className="pt-4">
              <p className="mb-4 text-[13px] text-ink-muted">We always email you about refunds, cancelled receipts and records that need a change.</p>
              <button className="btn-secondary">Save choices</button>
            </div>
          </form>
        </section>
      </div>
    </>
  );
}
