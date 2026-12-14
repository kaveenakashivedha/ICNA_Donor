import { saveEventAction, saveJobAction, saveShiftAction } from "~/actions/volunteering";
import { KeepForm } from "~/components/keep-form";
import { Field, Select, Toggle } from "~/components/ui";
import { inputTime, type Job, type PortalEvent, type Shift } from "~/lib/volunteering";

function Description({ value, hint }: { value?: string; hint?: string }) {
  return (
    <div className="sm:col-span-2">
      <label htmlFor="description" className="label">Description</label>
      <textarea id="description" name="description" rows={4} maxLength={5000} defaultValue={value} className="input" />
      {hint && <p className="hint">{hint}</p>}
    </div>
  );
}

export function EventForm({ event }: { event?: PortalEvent }) {
  return (
    <KeepForm action={saveEventAction} button={event ? "Save event" : "Create event"} className="card card-pad">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Name" name="name" defaultValue={event?.name} required maxLength={80} className="sm:col-span-2" />
        <Field label="Starts" name="starts_at" type="datetime-local" defaultValue={inputTime(event?.starts_at)} required />
        <Field label="Ends" name="ends_at" type="datetime-local" defaultValue={inputTime(event?.ends_at)} required />
        <Field label="Location" name="location" defaultValue={event?.location} maxLength={255} className="sm:col-span-2" />
        <Description value={event?.description} />
      </div>
      <Toggle name="is_published" label="Publish to donors" description="Shows the event on the donor calendar. Volunteer jobs need this too." defaultChecked={event?.is_published} />
      {event && <input type="hidden" name="id" value={event.id} />}
    </KeepForm>
  );
}

export function JobForm({ job, events, eventId }: { job?: Job; events: { id: string; name: string }[]; eventId?: string }) {
  return (
    <KeepForm action={saveJobAction} button={job ? "Save job" : "Create job"} className="card card-pad">
      <div className="grid gap-4 sm:grid-cols-2">
        <Select label="Event" name="campaign" defaultValue={job?.event_id ?? eventId ?? ""} required>
          <option value="" disabled>Choose an event</option>
          {events.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
        </Select>
        <Field label="Job name" name="name" defaultValue={job?.name} required maxLength={80} placeholder="Registration desk" />
        <Field label="Location" name="location" defaultValue={job?.location} maxLength={255} hint="Leave empty if it is the same place as the event." className="sm:col-span-2" />
        <Description value={job?.description} hint="What volunteers will do." />
      </div>
      <Toggle name="is_published" label="Publish to donors" description="Donors can see the job and join its shifts." defaultChecked={job?.is_published} />
      {job && <input type="hidden" name="id" value={job.id} />}
    </KeepForm>
  );
}

export function ShiftForm({ jobId, shift }: { jobId: string; shift?: Shift }) {
  return (
    <KeepForm action={saveShiftAction} button={shift ? "Save shift" : "Add shift"}>
      <div className="grid max-w-md grid-cols-2 gap-4">
        <Field label="Starts" name="starts_at" type="datetime-local" defaultValue={inputTime(shift?.starts_at)} required className="col-span-2" />
        <Field label="Length in hours" name="hours" type="number" step="0.25" min="0.25" max="24" defaultValue={shift?.hours ?? 3} required />
        <Field label="Volunteers needed" name="places" type="number" min="1" max="10000" defaultValue={shift?.places ?? 5} required />
      </div>
      <input type="hidden" name="job" value={jobId} />
      {shift && <input type="hidden" name="id" value={shift.id} />}
    </KeepForm>
  );
}
