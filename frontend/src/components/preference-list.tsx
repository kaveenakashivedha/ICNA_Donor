"use client";

import { useState, useTransition } from "react";
import { changePreferenceAction, type PreferenceChange } from "~/actions/preferences";
import { Flash, Icon } from "~/components/ui";
import { QUICK_CHOICES, type PreferenceList as List } from "~/lib/giving";

const ICON_BUTTON = "grid h-8 w-8 shrink-0 place-items-center rounded-lg text-ink-soft hover:bg-mist hover:text-ink disabled:opacity-30 disabled:hover:bg-transparent";

/** One donation preference list: add, rename, reorder, hide and show again. */
export function PreferenceList({ list, hint }: { list: List; hint: string }) {
  const [pending, start] = useTransition();
  const [result, setResult] = useState<{ ok?: string; error?: string }>({});
  const [editing, setEditing] = useState("");
  const [newName, setNewName] = useState("");
  const shown = list.options.filter((o) => o.is_active);
  const hidden = list.options.filter((o) => !o.is_active);

  const run = (change: PreferenceChange, ok: string, after?: () => void) =>
    start(async () => {
      const { error } = await changePreferenceAction(change);
      setResult(error ? { error } : { ok });
      if (!error) after?.();
    });

  return (
    <section className="card card-pad" aria-labelledby={`${list.field}-title`} aria-busy={pending}>
      <h2 id={`${list.field}-title`} className="text-[16px] font-semibold">{list.label}</h2>
      <p className="mb-4 mt-1 text-[13px] text-ink-muted">{hint}</p>
      <Flash {...result} />

      {shown.length ? (
        <ol className="divide-y divide-line rounded-lg border border-line">
          {shown.map((o, i) => (
            <li key={o.id} className="px-3 py-2">
              {editing === o.id ? (
                <form
                  className="flex flex-wrap items-center gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const name = String(new FormData(e.currentTarget).get("name"));
                    run({ do: "rename", id: o.id, name }, `Renamed to ${name.trim()}.`, () => setEditing(""));
                  }}
                >
                  <input name="name" aria-label={`New name for ${o.name}`} defaultValue={o.name} required maxLength={80} autoFocus className="input h-9 min-w-0 flex-1 basis-40" />
                  <button disabled={pending} className="btn-primary btn-sm">Save</button>
                  <button type="button" onClick={() => setEditing("")} className="btn-ghost btn-sm">Cancel</button>
                </form>
              ) : (
                <div className="flex items-center gap-1">
                  <span className="min-w-0 flex-1 break-words text-[14px] font-medium">
                    {o.name}
                    <span className="block text-[12px] font-normal text-ink-muted">{i < QUICK_CHOICES ? "Shown as a button" : "Under “More options”"}</span>
                  </span>
                  <button type="button" disabled={pending || i === 0} onClick={() => run({ do: "move", id: o.id, direction: "up" }, `${o.name} moved up.`)} aria-label={`Move ${o.name} up`} title="Move up" className={ICON_BUTTON}>
                    <Icon name="chevronRight" size={16} className="-rotate-90" />
                  </button>
                  <button type="button" disabled={pending || i === shown.length - 1} onClick={() => run({ do: "move", id: o.id, direction: "down" }, `${o.name} moved down.`)} aria-label={`Move ${o.name} down`} title="Move down" className={ICON_BUTTON}>
                    <Icon name="chevronRight" size={16} className="rotate-90" />
                  </button>
                  <button type="button" disabled={pending} onClick={() => { setEditing(o.id); setResult({}); }} aria-label={`Rename ${o.name}`} className="btn-ghost btn-sm px-2">Rename</button>
                  <button type="button" disabled={pending} onClick={() => run({ do: "show", id: o.id, show: false }, `${o.name} is hidden from donors.`)} aria-label={`Hide ${o.name}`} className="btn-ghost btn-sm px-2 text-red-700">Hide</button>
                </div>
              )}
            </li>
          ))}
        </ol>
      ) : (
        <p className="rounded-lg border border-dashed border-line px-3 py-4 text-[13px] text-ink-muted">Every choice is hidden, so donors do not see this list.</p>
      )}

      <form
        className="mt-4 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          run({ do: "add", field: list.field, name: newName }, `${newName.trim()} added.`, () => setNewName(""));
        }}
      >
        <input value={newName} onChange={(e) => setNewName(e.target.value)} aria-label={`New choice for ${list.label}`} placeholder="New choice" required maxLength={80} className="input min-w-0 flex-1" />
        <button disabled={pending} className="btn-primary"><Icon name="plus" size={15} /> Add</button>
      </form>

      {hidden.length > 0 && (
        <div className="mt-5">
          <h3 className="text-[13px] font-semibold text-ink-muted">Hidden from donors</h3>
          <ul className="mt-1">
            {hidden.map((o) => (
              <li key={o.id} className="flex items-center justify-between gap-2 py-1 text-[14px] text-ink-muted">
                <span className="min-w-0 break-words">{o.name}</span>
                <button type="button" disabled={pending} onClick={() => run({ do: "show", id: o.id, show: true }, `${o.name} is shown again, at the end of the list.`)} aria-label={`Show ${o.name} again`} className="btn-secondary btn-sm">Show again</button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
