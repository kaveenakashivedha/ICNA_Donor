"use client";

import Link from "next/link";

export function PageError({ reset }: { reset: () => void }) {
  return (
    <div className="mx-auto max-w-lg px-4 py-20 text-center">
      <h1 className="text-[22px] font-bold">This page couldn&apos;t load</h1>
      <p className="mt-2 text-ink-muted">It may not be connected to the new system yet, or something went wrong.</p>
      <div className="mt-6 flex justify-center gap-2">
        <button onClick={reset} className="btn-secondary">Try again</button>
        <Link href="/sign-in" className="btn-primary">Go to my workspace</Link>
      </div>
    </div>
  );
}
