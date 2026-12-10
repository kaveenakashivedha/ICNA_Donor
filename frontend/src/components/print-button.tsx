"use client";

import { Icon } from "~/components/ui";

export function PrintButton({ label = "Print or save as PDF" }: { label?: string }) {
  return (
    <button type="button" onClick={() => window.print()} className="btn-secondary">
      <Icon name="printer" size={16} />
      {label}
    </button>
  );
}
