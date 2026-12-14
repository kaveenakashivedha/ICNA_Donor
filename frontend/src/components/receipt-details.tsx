import { Field } from "~/components/ui";

/** The parts of a receipt Finance can fill in or correct. */
export function ReceiptDetails({ name, address, description, inKind, amountCents }: { name: string; address: string; description?: string; inKind: boolean; amountCents: number }) {
  return (
    <div className="space-y-4">
      <Field label="Donor's full name" name="name" defaultValue={name} required maxLength={255} />
      <div>
        <label htmlFor="address" className="label">Donor&apos;s address</label>
        <textarea id="address" name="address" rows={3} defaultValue={address} required maxLength={500} className="input" />
        <p className="hint">A change here only affects this receipt. Donors update their own profile.</p>
      </div>
      {inKind && (
        <div>
          <label htmlFor="description" className="label">What was given</label>
          <textarea id="description" name="description" rows={3} defaultValue={description} required maxLength={1000} className="input" />
          <p className="hint">If it was appraised, add the appraiser&apos;s name and address. The amount must be the fair market value.</p>
        </div>
      )}
      <input type="hidden" name="amount_cents" value={amountCents} />
    </div>
  );
}
