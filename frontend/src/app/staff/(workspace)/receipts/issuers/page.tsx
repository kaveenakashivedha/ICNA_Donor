import type { Metadata } from "next";
import { issuerAction } from "~/actions/receipts";
import { KeepForm } from "~/components/keep-form";
import { Badge, Field, Flash, PageHeader } from "~/components/ui";
import { apiGet } from "~/lib/api";
import { FINANCE, accessToken, requireStaff } from "~/lib/auth";
import { param, type SearchParams } from "~/lib/form";
import { plural } from "~/lib/format";
import type { DesignationOptions } from "~/lib/giving";
import type { Issuer } from "~/lib/receipts";

export const metadata: Metadata = { title: "Receipt issuers" };

export default async function IssuersPage({ searchParams }: { searchParams: SearchParams }) {
  await requireStaff(FINANCE);
  const sp = await searchParams;
  const token = await accessToken();
  const [{ results: issuers }, options] = await Promise.all([
    apiGet<{ results: Issuer[] }>("/api/v1/receipts/issuers/", token),
    apiGet<DesignationOptions>("/api/v1/donations/options/", token),
  ]);

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader back={{ href: "/staff/receipts", label: "Tax receipts" }} title="Receipt issuers" description="The registered charities printed on receipts. Changes apply to new receipts only." />
      <Flash ok={param(sp, "ok")} error={param(sp, "error")} />
      <div className="space-y-4">
        {issuers.map((i) => (
          <details key={`${i.id}-${JSON.stringify(i)}`} className="card card-pad">
            <summary className="cursor-pointer">
              <span className="font-semibold">{i.legal_name}</span> {!i.is_active && <Badge>Not in use</Badge>}
              <span className="mt-1 block text-[13px] text-ink-muted">{i.registration_number} · {i.covers.length ? i.covers.join(", ") : "Everything no other issuer covers"} · {plural(i.receipt_count, "receipt")}</span>
            </summary>
            <IssuerForm issuer={i} choices={options.donate_to} />
          </details>
        ))}
        <details key={`new-${issuers.length}`} className="card card-pad" open={!issuers.length}>
          <summary className="cursor-pointer font-semibold">Add an issuer</summary>
          <IssuerForm choices={options.donate_to} />
        </details>
      </div>
    </div>
  );
}

function IssuerForm({ issuer, choices }: { issuer?: Issuer; choices: string[] }) {
  const id = (name: string) => `${issuer?.id ?? "new"}-${name}`;
  const field = (name: keyof Issuer, label: string, rest: Omit<React.ComponentProps<typeof Field>, "name" | "label"> = {}) => (
    <TextField id={id(name)} name={name} label={label} defaultValue={String(issuer?.[name] ?? "")} {...rest} />
  );
  return (
    <KeepForm action={issuerAction} button={issuer ? "Save changes" : "Add issuer"} className="mt-5">
      <div className="grid gap-4 sm:grid-cols-2">
        {field("legal_name", "Legal name", { required: true, maxLength: 255 })}
        {field("registration_number", "CRA registration number", { required: true, placeholder: "123456789RR0001", maxLength: 15 })}
        <div className="sm:col-span-2">
          <label htmlFor={id("address")} className="label">Address, as registered with the CRA</label>
          <textarea id={id("address")} name="address" rows={2} required maxLength={500} defaultValue={issuer?.address} className="input" />
        </div>
        {field("place_of_issue", "Place receipts are issued", { required: true, placeholder: "Toronto, ON", maxLength: 255 })}
        {field("receipt_prefix", "Number starts with", { required: true, placeholder: "ICNA", pattern: "[A-Z0-9]{2,10}", title: "2 to 10 capital letters or digits", hint: "For example, ICNA gives ICNA-2026-000001." })}
        {field("signatory_name", "Who signs", { required: true, maxLength: 255 })}
        {field("signatory_title", "Their title", { maxLength: 255 })}
        <fieldset className="sm:col-span-2">
          <legend className="label">Issues receipts for gifts to</legend>
          <div className="flex flex-wrap gap-x-5 gap-y-2 text-[13px]">
            {choices.map((c) => <label key={c} className="flex items-center gap-2"><input type="checkbox" name="covers" value={c} defaultChecked={issuer?.covers.includes(c)} className="accent-brand-700" /> {c}</label>)}
          </div>
          <p className="hint">Choose none to cover everything that no other issuer covers.</p>
        </fieldset>
        <label className="flex items-center gap-2 text-[13px]"><input type="checkbox" name="is_active" defaultChecked={issuer?.is_active ?? true} className="accent-brand-700" /> In use</label>
      </div>
      <input type="hidden" name="id" value={issuer?.id ?? ""} />
    </KeepForm>
  );
}

// Like Field, but with its own id because this page repeats the form
function TextField({ id, label, hint, ...rest }: { id: string; label: string; hint?: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  return <div><label htmlFor={id} className="label">{label}</label><input id={id} className="input" {...rest} />{hint && <p className="hint">{hint}</p>}</div>;
}
