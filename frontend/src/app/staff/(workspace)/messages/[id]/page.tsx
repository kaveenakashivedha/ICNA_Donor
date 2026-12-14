import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { retryMessageAction } from "~/actions/messages";
import { Flash, LabelBadge, PageHeader } from "~/components/ui";
import { ApiError, apiGet } from "~/lib/api";
import { ADMIN, accessToken, requireStaff } from "~/lib/auth";
import { param, type SearchParams } from "~/lib/form";
import { dateTime } from "~/lib/format";
import { MESSAGE_STATUS, type Message } from "~/lib/messages";

export const metadata: Metadata = { title: "Email" };

type Detail = Message & { html: string; connected: boolean; attempts: { result: string; error_detail: string; attempted_at: string }[] };

export default async function MessagePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SearchParams }) {
  await requireStaff(ADMIN);
  const sp = await searchParams;
  const m = await apiGet<Detail>(`/api/v1/communications/messages/${encodeURIComponent((await params).id)}/`, await accessToken()).catch((error) => {
    if (error instanceof ApiError && error.status === 404) notFound();
    throw error;
  });
  const canSend = m.connected && (m.status === "failed" || m.status === "not_sent");
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        back={{ href: "/staff/messages", label: "Email delivery" }}
        title={m.subject}
        description={`To ${[m.recipient_name, m.recipient_email].filter(Boolean).join(", ")} · ${dateTime(m.created_at)}`}
        actions={canSend && <form action={retryMessageAction}><input type="hidden" name="id" value={m.id} /><button className="btn-primary">Send now</button></form>}
      />
      <Flash ok={param(sp, "ok")} error={param(sp, "error")} />
      <section className="card card-pad mb-4 text-[13px]">
        <LabelBadge labels={MESSAGE_STATUS} value={m.status} />
        {m.status === "failed" && <p className="mt-2">Fix the cause before you send it again: {m.last_error || "no reason was given"}</p>}
        {m.attempts.length > 0 && <ul className="mt-3 space-y-1 text-ink-muted">{m.attempts.map((a) => <li key={a.attempted_at}>{dateTime(a.attempted_at)} · {a.result === "success" ? "Sent" : a.error_detail}</li>)}</ul>}
      </section>
      <section className="card overflow-hidden"><iframe title="Email" sandbox="" srcDoc={m.html} className="h-[520px] w-full" /></section>
    </div>
  );
}
