import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { SignInCard } from "~/components/sign-in-card";
import { getUser, homeFor } from "~/lib/auth";
import { param, type SearchParams } from "~/lib/form";

export const metadata: Metadata = { title: "Sign in" };
export const dynamic = "force-dynamic";

export default async function SignInPage({ searchParams }: { searchParams: SearchParams }) {
  const user = await getUser();
  const home = user && homeFor(user);
  if (home) redirect(home);
  const sp = await searchParams;
  return (
    <div className="bg-canvas px-4 py-14 sm:py-20">
      <SignInCard error={param(sp, "error")} next={param(sp, "next")} />
    </div>
  );
}
