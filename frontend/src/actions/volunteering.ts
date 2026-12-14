"use server";

import { redirect } from "next/navigation";
import type { FormState } from "~/components/keep-form";
import { ApiError, apiDelete, apiGet, apiPatch, apiPost, apiPut } from "~/lib/api";
import { VOLUNTEER, accessToken, requireDonor, requireStaff } from "~/lib/auth";
import { bool, msg, str } from "~/lib/form";
import type { Job } from "~/lib/volunteering";

const EVENTS = "/api/v1/events/manage";
const MANAGE = "/api/v1/volunteer/manage";
const id = (form: FormData, key = "id") => encodeURIComponent(str(form, key));

/** Runs a request. Returns Django's message if it was refused. */
async function refusal(work: (token?: string) => Promise<unknown>): Promise<string | undefined> {
  try {
    await work(await accessToken());
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    return error.message;
  }
}

/** For one-button forms: back to a page that says how it went. */
function report(path: string, error: string | undefined, ok: string): never {
  redirect(`${path}${path.includes("?") ? "&" : "?"}${error ? `error=${msg(error)}` : `ok=${msg(ok)}`}`);
}

// Donors

export async function joinShiftAction(form: FormData) {
  await requireDonor();
  const error = await refusal((t) => apiPost(`/api/v1/volunteer/shifts/${id(form)}/signup/`, {}, t));
  report("/portal/volunteer", error, "You are signed up. Thank you for volunteering!");
}

export async function leaveShiftAction(form: FormData) {
  await requireDonor();
  const error = await refusal((t) => apiDelete(`/api/v1/volunteer/shifts/${id(form)}/signup/`, t));
  report("/portal/volunteer", error, "You left the shift. Thank you for letting us know.");
}

// Events

export async function saveEventAction(_: FormState, form: FormData): Promise<FormState> {
  await requireStaff(VOLUNTEER);
  const data = {
    name: str(form, "name"), description: str(form, "description", 5000), location: str(form, "location"),
    starts_at: str(form, "starts_at"), ends_at: str(form, "ends_at"), is_published: bool(form, "is_published"),
  };
  const error = await refusal((t) => (str(form, "id") ? apiPut(`${EVENTS}/${id(form)}/`, data, t) : apiPost(`${EVENTS}/`, data, t)));
  if (error) return { error };
  redirect(`/staff/events?ok=${msg(`${data.name} is saved.`)}`);
}

export async function deleteEventAction(form: FormData) {
  await requireStaff(VOLUNTEER);
  const error = await refusal((t) => apiDelete(`${EVENTS}/${id(form)}/`, t));
  report(error ? `/staff/events/${id(form)}` : "/staff/events", error, "The event is deleted.");
}

// Jobs

export async function saveJobAction(_: FormState, form: FormData): Promise<FormState> {
  await requireStaff(VOLUNTEER);
  const data = {
    campaign: str(form, "campaign"), name: str(form, "name"), description: str(form, "description", 5000),
    location: str(form, "location"), is_published: bool(form, "is_published"),
  };
  let job = str(form, "id");
  const error = await refusal(async (t) => {
    if (job) await apiPut(`${MANAGE}/jobs/${id(form)}/`, data, t);
    else job = (await apiPost<{ id: string }>(`${MANAGE}/`, data, t)).id;
  });
  if (error) return { error };
  redirect(`/staff/shifts?job=${job}&ok=${msg(`${data.name} is saved.`)}`);
}

export async function publishJobAction(form: FormData) {
  await requireStaff(VOLUNTEER);
  const publish = bool(form, "publish");
  const error = await refusal(async (t) => {
    const job = (await apiGet<{ results: Job[] }>(`${MANAGE}/`, t)).results.find((j) => j.id === str(form, "id"));
    if (!job) throw new ApiError(404, "This job no longer exists.");
    await apiPut(`${MANAGE}/jobs/${job.id}/`, { campaign: job.event_id, name: job.name, description: job.description, location: job.location, is_published: publish }, t);
  });
  report(`/staff/shifts?job=${id(form)}`, error, publish ? "The job is published." : "The job is hidden from donors. People already signed up keep their shifts.");
}

export async function deleteJobAction(form: FormData) {
  await requireStaff(VOLUNTEER);
  const error = await refusal((t) => apiDelete(`${MANAGE}/jobs/${id(form)}/`, t));
  report(error ? `/staff/shifts/jobs/${id(form)}` : "/staff/shifts", error, "The job is deleted.");
}

// Shifts and rosters

export async function saveShiftAction(_: FormState, form: FormData): Promise<FormState> {
  await requireStaff(VOLUNTEER);
  const data = { starts_at: str(form, "starts_at"), hours: str(form, "hours"), places: str(form, "places") };
  const shift = str(form, "id");
  const error = await refusal((t) => (shift ? apiPut(`${MANAGE}/shifts/${id(form)}/`, data, t) : apiPost(`${MANAGE}/jobs/${id(form, "job")}/`, data, t)));
  if (error) return { error };
  redirect(shift ? `/staff/shifts/${id(form)}?ok=${msg("The shift is saved.")}` : `/staff/shifts?job=${id(form, "job")}&ok=${msg("The shift is added.")}`);
}

export async function removeShiftAction(_: FormState, form: FormData): Promise<FormState> {
  await requireStaff(VOLUNTEER);
  const error = await refusal((t) => apiDelete(`${MANAGE}/shifts/${id(form)}/`, t, { reason: str(form, "reason") }));
  if (error) return { error };
  redirect(`/staff/shifts?job=${id(form, "job")}&ok=${msg(bool(form, "cancel") ? "The shift is cancelled, and its volunteers are told by email." : "The shift is deleted.")}`);
}

export async function addVolunteerAction(form: FormData) {
  await requireStaff(VOLUNTEER);
  const error = await refusal((t) => apiPost(`${MANAGE}/shifts/${id(form)}/roster/`, { volunteer_id: str(form, "volunteer") }, t));
  report(`/staff/shifts/${id(form)}`, error, `${str(form, "name")} is on the roster.`);
}

export async function removeVolunteerAction(form: FormData) {
  await requireStaff(VOLUNTEER);
  const error = await refusal((t) => apiDelete(`${MANAGE}/shifts/${id(form)}/roster/${id(form, "signup")}/`, t));
  report(`/staff/shifts/${id(form)}`, error, `${str(form, "name")} is off the roster.`);
}

export async function attendanceAction(_: FormState, form: FormData): Promise<FormState> {
  await requireStaff(VOLUNTEER);
  const rows = form.getAll("signup").map(String).map((s) => ({ id: s, status: str(form, `status-${s}`), hours: str(form, `hours-${s}`) || null }));
  const error = await refusal((t) => apiPatch(`${MANAGE}/shifts/${id(form)}/roster/`, { rows }, t));
  if (error) return { error };
  redirect(`/staff/shifts/${id(form)}?ok=${msg("Attendance is saved.")}`);
}
