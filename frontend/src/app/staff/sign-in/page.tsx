import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { SignInCard } from "~/components/sign-in-card";
import { Logo } from "~/components/ui";
import { getUser, homeFor } from "~/lib/auth";
import { param, type SearchParams } from "~/lib/form";

export const metadata: Metadata = { title: "Staff sign in" };
export const dynamic = "force-dynamic";

export default async function StaffSignInPage({ searchParams }: { searchParams: SearchParams }) {
  const user = await getUser();
  const home = user && homeFor(user);
  if (home) redirect(home);
  const sp = await searchParams;
  return (
    <div className="grid min-h-screen place-items-center bg-canvas px-4 py-12">
      <div className="w-full max-w-md">
        <Link href="/" className="mb-8 flex justify-center"><Logo /></Link>
        <SignInCard staff error={param(sp, "error")} next={param(sp, "next")} />
      </div>
    </div>
  );
}
