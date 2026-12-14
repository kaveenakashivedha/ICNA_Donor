import type { Tone } from "~/components/ui";

export type Template = { key: string; name: string; description: string; subject: string; body: string; variables: string[]; changed: boolean; updated_at: string | null };

export type Message = {
  id: string;
  email: string;
  recipient_email: string;
  recipient_name: string;
  subject: string;
  status: string;
  attempt_count: number;
  last_error: string;
  created_at: string;
  sent_at: string | null;
};

export const MESSAGE_STATUS: Record<string, { label: string; tone: Tone }> = {
  pending: { label: "Waiting", tone: "amber" },
  sending: { label: "Sending", tone: "blue" },
  sent: { label: "Sent", tone: "green" },
  failed: { label: "Failed", tone: "red" },
  skipped: { label: "Turned off by the recipient", tone: "gray" },
  not_sent: { label: "Saved, not sent", tone: "gray" },
};
