import type { Campaign, Event, Organization, VolunteerShift } from "@prisma/client";
import { saveCampaignAction, saveEventAction, saveOrganizationAction, saveShiftAction } from "~/app/actions/staff";
import { Field, Select } from "~/components/ui";
import { CATEGORY_LABEL } from "~/lib/format";

const local = (d?: Date | null) => (d ? new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16) : "");

function OrgPicker({ orgs, value, locked }: { orgs: Organization[]; value?: number; locked: boolean }) {
  if (locked) return null;
  return (
    <Select label="Organization" name="organizationId" defaultValue={value} required>
      {orgs.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
    </Select>
  );
}

export function EventForm({ event, orgs, locked }: { event?: Event; orgs: Organization[]; locked: boolean }) {
  return (
    <form action={saveEventAction} className="card card-pad grid gap-4 sm:grid-cols-2">
      {event && <input type="hidden" name="eventId" value={event.id} />}
      <Field label="Title" name="title" defaultValue={event?.title} required className="sm:col-span-2" />
      <OrgPicker orgs={orgs} value={event?.organizationId} locked={locked} />
      <Field label="Location" name="location" defaultValue={event?.location} required />
      <Field label="Starts" name="startsAt" type="datetime-local" defaultValue={local(event?.startsAt)} required />
      <Field label="Ends" name="endsAt" type="datetime-local" defaultValue={local(event?.endsAt)} required />
      <Field label="Capacity" name="capacity" type="number" min={1} defaultValue={event?.capacity ?? ""} hint="Leave empty for unlimited RSVPs." />
      <Select label="Status" name="status" defaultValue={event?.status ?? "DRAFT"}>
        <option value="DRAFT">Draft — hidden from donors</option>
        <option value="PUBLISHED">Published</option>
        <option value="CANCELLED">Cancelled</option>
      </Select>
      <div className="sm:col-span-2">
        <label htmlFor="description" className="label">Description</label>
        <textarea id="description" name="description" rows={4} defaultValue={event?.description} className="input" />
      </div>
      <div className="sm:col-span-2"><button className="btn-primary">{event ? "Save event" : "Create event"}</button></div>
    </form>
  );
}

export function ShiftForm({ shift, orgs, events, locked }: { shift?: VolunteerShift; orgs: Organization[]; events: Event[]; locked: boolean }) {
  return (
    <form action={saveShiftAction} className="card card-pad grid gap-4 sm:grid-cols-2">
      {shift && <input type="hidden" name="shiftId" value={shift.id} />}
      <Field label="Shift title" name="title" defaultValue={shift?.title} required placeholder="Pantry sorting" className="sm:col-span-2" />
      <OrgPicker orgs={orgs} value={shift?.organizationId} locked={locked} />
      <Select label="Linked event (optional)" name="eventId" defaultValue={shift?.eventId ?? ""}>
        <option value="">None</option>
        {events.map((e) => <option key={e.id} value={e.id}>{e.title}</option>)}
      </Select>
      <Field label="Starts" name="startsAt" type="datetime-local" defaultValue={local(shift?.startsAt)} required />
      <Field label="Ends" name="endsAt" type="datetime-local" defaultValue={local(shift?.endsAt)} required />
      <Field label="Location" name="location" defaultValue={shift?.location} required />
      <Field label="Volunteers needed" name="slots" type="number" min={1} defaultValue={shift?.slots ?? 6} required />
      <Select label="Status" name="status" defaultValue={shift?.status ?? "PUBLISHED"}>
        <option value="PUBLISHED">Published</option>
        <option value="DRAFT">Draft</option>
        <option value="CANCELLED">Cancelled</option>
      </Select>
      <div className="sm:col-span-2">
        <label htmlFor="description" className="label">What volunteers will do</label>
        <textarea id="description" name="description" rows={3} defaultValue={shift?.description} className="input" />
      </div>
      <div className="sm:col-span-2"><button className="btn-primary">{shift ? "Save shift" : "Publish shift"}</button></div>
    </form>
  );
}

const ORG_ICONS = ["heart", "food", "book", "medical", "lifebuoy", "roof", "droplet", "leaf", "tree", "hand", "users", "building"];

export function OrganizationForm({ org }: { org?: Organization }) {
  return (
    <form action={saveOrganizationAction} className="space-y-6">
      {org && <input type="hidden" name="organizationId" value={org.id} />}
      <section className="card card-pad grid gap-4 sm:grid-cols-2">
        <h2 className="text-[15px] font-semibold sm:col-span-2">Identity</h2>
        <Field label="Display name" name="name" defaultValue={org?.name} required />
        <Field label="Legal name" name="legalName" defaultValue={org?.legalName} required />
        <Field label="Tax ID (EIN)" name="taxId" defaultValue={org?.taxId} required placeholder="12-3456789" />
        <Field label="Website" name="website" type="url" defaultValue={org?.website ?? ""} placeholder="https://" />
        <div className="sm:col-span-2">
          <label htmlFor="org-description" className="label">About</label>
          <textarea id="org-description" name="description" rows={3} defaultValue={org?.description} className="input" />
        </div>
        <Field label="Brand color" name="color" type="color" defaultValue={org?.color ?? "#137A43"} className="[&_input]:h-11 [&_input]:p-1" />
        <Select label="Icon" name="icon" defaultValue={org?.icon ?? "heart"}>
          {ORG_ICONS.map((i) => <option key={i} value={i}>{i}</option>)}
        </Select>
      </section>
      <section className="card card-pad grid gap-4 sm:grid-cols-2">
        <h2 className="text-[15px] font-semibold sm:col-span-2">Contact & address</h2>
        <Field label="Contact email" name="email" type="email" defaultValue={org?.email} required />
        <Field label="Phone" name="phone" type="tel" defaultValue={org?.phone} />
        <Field label="Street address" name="addressLine1" defaultValue={org?.addressLine1} className="sm:col-span-2" />
        <Field label="City" name="city" defaultValue={org?.city} />
        <Field label="State / region" name="region" defaultValue={org?.region} />
        <Field label="Postal code" name="postalCode" defaultValue={org?.postalCode} />
        <Field label="Country" name="country" defaultValue={org?.country ?? "United States"} />
      </section>
      <section className="card card-pad grid gap-4 sm:grid-cols-2">
        <h2 className="text-[15px] font-semibold sm:col-span-2">Receipts & processing</h2>
        <div className="sm:col-span-2">
          <label htmlFor="receiptNote" className="label">Receipt acknowledgement</label>
          <textarea id="receiptNote" name="receiptNote" rows={3} defaultValue={org?.receiptNote ?? "No goods or services were provided in exchange for this contribution."} className="input" />
          <p className="hint">Printed on every tax receipt and annual statement.</p>
        </div>
        <Field label="Card fee (%)" name="feePercent" inputMode="decimal" defaultValue={org ? String(org.feePercent) : "2.9"} hint="Used when donors choose to cover fees." />
        <Field label="Card fee (fixed, cents)" name="feeFixedCents" type="number" min={0} max={500} defaultValue={org?.feeFixedCents ?? 30} />
        <label className="flex items-center gap-2 text-[13px] sm:col-span-2">
          <input type="checkbox" name="isActive" defaultChecked={org?.isActive ?? true} className="h-4 w-4 accent-brand-700" />
          Active — visible to donors and accepting gifts
        </label>
      </section>
      <button className="btn-primary">{org ? "Save organization" : "Onboard organization"}</button>
    </form>
  );
}

export function CampaignForm({ campaign, orgs, locked }: { campaign?: Campaign; orgs: Organization[]; locked: boolean }) {
  return (
    <form action={saveCampaignAction} className="card card-pad grid gap-4 sm:grid-cols-2">
      {campaign && <input type="hidden" name="campaignId" value={campaign.id} />}
      <Field label="Title" name="title" defaultValue={campaign?.title} required className="sm:col-span-2" />
      <OrgPicker orgs={orgs} value={campaign?.organizationId} locked={locked} />
      <Select label="Type" name="kind" defaultValue={campaign?.kind ?? "APPEAL"}>
        <option value="APPEAL">Appeal — time-bound, with a goal</option>
        <option value="PROGRAM">Program — ongoing</option>
      </Select>
      <Select label="Cause" name="category" defaultValue={campaign?.category ?? "COMMUNITY"}>
        {Object.entries(CATEGORY_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
      </Select>
      <Field label="Region" name="region" defaultValue={campaign?.region} placeholder="e.g. Ohio River Valley" />
      <Field label="Goal (USD)" name="goal" inputMode="decimal" defaultValue={campaign?.goalCents ? (campaign.goalCents / 100).toFixed(0) : ""} hint="Optional for programs." />
      <Select label="Status" name="status" defaultValue={campaign?.status ?? "DRAFT"}>
        <option value="DRAFT">Draft</option>
        <option value="ACTIVE">Active — accepting gifts</option>
        <option value="CLOSED">Closed</option>
      </Select>
      <Field label="Starts" name="startsAt" type="date" defaultValue={campaign?.startsAt.toISOString().slice(0, 10)} />
      <Field label="Ends" name="endsAt" type="date" defaultValue={campaign?.endsAt?.toISOString().slice(0, 10) ?? ""} />
      <Field label="Summary" name="summary" defaultValue={campaign?.summary} required maxLength={400} className="sm:col-span-2" />
      <div className="sm:col-span-2">
        <label htmlFor="story" className="label">Story</label>
        <textarea id="story" name="story" rows={8} defaultValue={campaign?.story} className="input" />
        <p className="hint">Separate paragraphs with a blank line.</p>
      </div>
      <label className="flex items-center gap-2 text-[13px] sm:col-span-2">
        <input type="checkbox" name="featured" defaultChecked={campaign?.featured} className="h-4 w-4 accent-brand-700" />
        Feature on the home page and donor dashboards
      </label>
      <div className="sm:col-span-2"><button className="btn-primary">{campaign ? "Save campaign" : "Create campaign"}</button></div>
    </form>
  );
}
