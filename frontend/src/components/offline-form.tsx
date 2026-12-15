"use client";

import { startTransition, useActionState, useState } from "react";
import { saveMyOfflineAction, saveReviewAction } from "~/actions/offline";
import { Field, Flash, Select } from "~/components/ui";
import type { DesignationOptions } from "~/lib/giving";
import { OFFLINE_METHOD, PLEDGE_FREQUENCY, type Kind, type OfflineRecord, type OfflineStart } from "~/lib/offline";

const MAX_PROOF_BYTES = 10 * 1024 * 1024;

type Props = {
  options: DesignationOptions;
  today: string;
  /** The record being edited, if any */
  record?: OfflineRecord;
  /** What to fill in when the donor comes from the donation form */
  start?: OfflineStart;
  /** Set when Finance records giving for someone */
  donorId?: string;
  staff?: boolean;
};

export function OfflineForm({ options, today, record, start, donorId, staff = false }: Props) {
  const [state, action, pending] = useActionState(staff ? saveReviewAction : saveMyOfflineAction, {});
  const [kind, setKind] = useState<Kind>(record?.kind ?? "gifts");
  const [proofError, setProofError] = useState("");
  const gift = record?.kind === "gifts" ? record : undefined;
  const pledge = record?.kind === "pledges" ? record : undefined;

  // Submitting by hand keeps what was typed if the API refuses it
  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (proofError) return;
    const data = new FormData(event.currentTarget);
    startTransition(() => action(data));
  }

  // Keeps a saved choice selectable even if it has left the list
  const choices = (name: keyof DesignationOptions) => {
    const saved = record?.[name];
    return saved && !options[name].includes(saved) ? [saved, ...options[name]] : options[name];
  };
  const designation = (name: keyof DesignationOptions, label: string) => (
    <Select label={label} name={name} defaultValue={record?.[name] ?? (start && options[name].includes(start[name]) ? start[name] : "")}>
      <option value="">Not specified</option>
      {choices(name).map((o) => <option key={o}>{o}</option>)}
    </Select>
  );

  return (
    <form onSubmit={submit} className="card card-pad space-y-5">
      <Flash error={state.error} />
      {!record && (
        <div className="grid grid-cols-2 gap-1 rounded-lg bg-mist p-1" role="group" aria-label="What are you recording?">
          {(["gifts", "pledges"] as const).map((k) => (
            <button key={k} type="button" aria-pressed={kind === k} onClick={() => { setKind(k); setProofError(""); }} className={`h-9 rounded-md text-[13px] font-medium ${kind === k ? "bg-white text-brand-800 shadow-sm" : "text-ink-muted"}`}>
              {k === "gifts" ? "Offline donation" : "Pledge"}
            </button>
          ))}
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={kind === "gifts" ? "Donation amount (CAD)" : "Pledge amount (CAD)"} name="amount" inputMode="decimal" required pattern="[0-9,]+(\.[0-9]{1,2})?" title="An amount such as 25 or 25.50" placeholder="0.00" defaultValue={record ? (record.amount_cents / 100).toFixed(2) : start?.amount} />
        {kind === "gifts" ? (
          <>
            <Field label="Payment date" name="received_date" type="date" required min="2000-01-01" max={today} defaultValue={gift?.received_date ?? today} />
            <Select label="Payment method" name="method" required defaultValue={gift?.method ?? start?.method ?? ""}>
              <option value="" disabled>Choose payment method</option>
              {Object.entries(OFFLINE_METHOD).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </Select>
          </>
        ) : (
          <>
            <Select label="How often" name="frequency" required defaultValue={pledge?.frequency ?? "monthly"}>
              {Object.entries(PLEDGE_FREQUENCY).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </Select>
            <Field label="Next expected date" name="next_expected_date" type="date" required min={pledge ? undefined : today} defaultValue={pledge?.next_expected_date ?? ""} />
            <Field label="End date (optional)" name="end_date" type="date" defaultValue={pledge?.end_date ?? ""} />
          </>
        )}
        {designation("donate_to", "Donate to")}
        {designation("donation_type", "Donation type (optional)")}
        {designation("project", "Project (optional)")}
      </div>

      {kind === "gifts" && (
        <>
          <div>
            <label htmlFor="notes" className="label">Payment reference or note</label>
            <textarea id="notes" name="notes" rows={2} maxLength={1000} defaultValue={gift?.notes} placeholder="Cheque number, e-transfer reference, or email/phone confirmation" className="input" />
          </div>
          <div className="rounded-lg bg-brand-50 p-4">
            <label htmlFor="proof" className="label">Proof attachment (optional)</label>
            {gift?.proof_file_name && <p className="mb-2 text-[13px]">Current file: <span className="font-medium">{gift.proof_file_name}</span>. Choosing another file replaces it.</p>}
            <input
              id="proof" name="proof" type="file" accept=".pdf,.jpg,.jpeg,.png" aria-describedby="proof-hint"
              onChange={(e) => setProofError((e.target.files?.[0]?.size ?? 0) > MAX_PROOF_BYTES ? "This file is larger than 10 MB. Please choose a smaller one." : "")}
              className="block w-full text-[13px] file:mr-3 file:rounded-lg file:border-0 file:bg-brand-700 file:px-3 file:py-2 file:text-[13px] file:font-medium file:text-white"
            />
            {proofError && <p role="alert" className="mt-2 text-[13px] text-red-700">{proofError}</p>}
            <p id="proof-hint" className="hint">PDF, JPEG or PNG, up to 10 MB. Only you and Finance can open it.</p>
          </div>
        </>
      )}

      <div>
        <label htmlFor="message" className="label">Optional message</label>
        <textarea id="message" name="message" rows={2} maxLength={1000} defaultValue={record?.message ?? start?.message} className="input" />
      </div>

      {staff && !record && (
        <label className="flex items-start gap-3 rounded-lg bg-brand-50 p-4">
          <input type="checkbox" name="approve_now" value="true" className="mt-1 accent-brand-700" />
          <span>
            <span className="block font-medium">Approve now</span>
            <span className="block text-[13px] text-ink-muted">{kind === "gifts" ? "Marks the donation as tax eligible. " : ""}Leave unchecked for normal finance review.</span>
          </span>
        </label>
      )}

      <button type="submit" disabled={pending} className="btn-primary h-11 w-full">
        {pending ? "Saving…" : record ? "Save changes" : staff ? "Save record" : "Submit for review"}
      </button>
      <input type="hidden" name="kind" value={kind} />
      {record && <input type="hidden" name="id" value={record.id} />}
      {donorId && <input type="hidden" name="donor_id" value={donorId} />}
    </form>
  );
}
