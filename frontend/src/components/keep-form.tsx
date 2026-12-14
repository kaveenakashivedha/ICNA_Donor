"use client";

import { startTransition, useActionState } from "react";
import { Flash } from "~/components/ui";

export type FormState = { error?: string };

/** A form that keeps what was typed when the API refuses it, and says why. */
export function KeepForm({ action, button, danger = false, className = "", children }: {
  action: (state: FormState, form: FormData) => Promise<FormState>;
  button: string;
  danger?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  const [state, submit, pending] = useActionState(action, {});
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        startTransition(() => submit(data));
      }}
      className={className}
    >
      <Flash error={state.error} />
      {children}
      <button disabled={pending} className={`mt-5 ${danger ? "btn-danger" : "btn-primary"}`}>{pending ? "Saving…" : button}</button>
    </form>
  );
}
