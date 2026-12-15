"use client";

import { useEffect, useRef, type ReactNode } from "react";

/** A small drop-down menu. Closes after a choice, a click elsewhere, or Escape. */
export function Menu({ summary, children }: { summary: ReactNode; children: ReactNode }) {
  const ref = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    const menu = ref.current!;
    const onPointer = (e: PointerEvent) => {
      if (!menu.contains(e.target as Node)) menu.open = false;
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || !menu.open) return;
      menu.open = false;
      menu.querySelector("summary")?.focus();
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, []);

  return (
    <details ref={ref} className="relative">
      <summary className="flex cursor-pointer list-none items-center gap-2 rounded-lg px-1.5 py-1 hover:bg-mist [&::-webkit-details-marker]:hidden">
        {summary}
      </summary>
      <div
        onClick={(e) => {
          if ((e.target as Element).closest("a, button")) ref.current!.open = false;
        }}
        className="absolute right-0 mt-2 w-56 rounded-xl border border-line bg-white p-1.5 shadow-lift"
      >
        {children}
      </div>
    </details>
  );
}
