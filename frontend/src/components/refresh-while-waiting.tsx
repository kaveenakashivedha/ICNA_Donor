"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

/** Reloads the page every few seconds, for about a minute, while a payment is confirmed. */
export function RefreshWhileWaiting() {
  const router = useRouter();
  const [tries, setTries] = useState(0);
  useEffect(() => {
    if (tries >= 20) return;
    const timer = setTimeout(() => {
      router.refresh();
      setTries(tries + 1);
    }, 3000);
    return () => clearTimeout(timer);
  }, [router, tries]);
  return null;
}
