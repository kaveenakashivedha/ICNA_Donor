"use client";

import { startTransition, useActionState, useRef } from "react";
import { previewTemplateAction, saveTemplateAction } from "~/actions/messages";
import { Field, Flash } from "~/components/ui";
import type { Template } from "~/lib/messages";

export function TemplateForm({ template }: { template: Template }) {
  const form = useRef<HTMLFormElement>(null);
  const [saved, save, saving] = useActionState(saveTemplateAction, {});
  const [preview, show, loading] = useActionState(previewTemplateAction, {});
  const send = (action: (data: FormData) => void) => {
    if (!form.current?.reportValidity()) return;
    const data = new FormData(form.current);
    startTransition(() => action(data));
  };

  return (
    <>
      <form ref={form} onSubmit={(event) => { event.preventDefault(); send(save); }} className="card card-pad space-y-4">
        <Flash error={saved.error} />
        <Field label="Subject" name="subject" defaultValue={template.subject} required maxLength={200} />
        <div>
          <label htmlFor="body" className="label">Text</label>
          <textarea id="body" name="body" rows={14} defaultValue={template.body} required maxLength={5000} className="input leading-6" />
          <p className="hint flex flex-wrap items-center gap-1.5">
            Filled in for each person: {template.variables.map((v) => <code key={v} className="rounded bg-mist px-1.5 py-0.5 text-ink-soft">{`{{ ${v} }}`}</code>)}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button disabled={saving} className="btn-primary">{saving ? "Saving…" : "Save"}</button>
          <button type="button" disabled={loading} onClick={() => send(show)} className="btn-secondary">{loading ? "Loading…" : "Preview"}</button>
        </div>
        <input type="hidden" name="key" value={template.key} />
      </form>
      <Flash error={preview.error} />
      {preview.html && (
        <section className="card overflow-hidden">
          <p className="border-b border-line px-5 py-3 text-[13px]"><span className="text-ink-muted">Preview with example details. Subject:</span> <b>{preview.subject}</b></p>
          <iframe title="Email preview" sandbox="" srcDoc={preview.html} className="h-[460px] w-full" />
        </section>
      )}
    </>
  );
}
