import type { Metadata } from "next";
import { PreferenceList } from "~/components/preference-list";
import { PageHeader } from "~/components/ui";
import { apiGet } from "~/lib/api";
import { ADMIN, accessToken, requireStaff } from "~/lib/auth";
import type { PreferenceList as List } from "~/lib/giving";

export const metadata: Metadata = { title: "Donation preferences" };

const HINT: Record<List["field"], string> = {
  donate_to: "The organization a gift goes to. After adding one, ask Finance to check which charity issues its tax receipts.",
  donation_type: "The kind of gift, such as Zakat.",
  project: "A specific project or appeal.",
};

export default async function PreferencesPage() {
  await requireStaff(ADMIN);
  const { results } = await apiGet<{ results: List[] }>("/api/v1/donations/preferences/", await accessToken());
  return (
    <>
      <PageHeader title="Donation preferences" description="The choices donors see on the donation and offline giving forms. Changes show straight away. Gifts already made and recurring gifts keep the name they were given with." />
      <div className="grid items-start gap-6 xl:grid-cols-2">
        {results.map((list) => <PreferenceList key={list.field} list={list} hint={HINT[list.field]} />)}
      </div>
    </>
  );
}
