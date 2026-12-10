import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getStaff } from "~/server/auth";
import { staffSignInAction } from "~/app/actions/auth";
import { Flash, Logo } from "~/components/ui";
import { param, type SearchParams } from "~/lib/form";

export const metadata: Metadata = { title: "Staff sign in" };
export const dynamic = "force-dynamic";

export default async function StaffSignInPage({ searchParams }: { searchParams: SearchParams }) {
  if (await getStaff()) redirect("/staff");
  const sp = await searchParams;
  const demo = process.env.SEED_DEMO_DATA !== "false";
  return (
    <div className="grid min-h-screen place-items-center bg-canvas px-4 py-12">
      <div className="w-full max-w-md">
        <Link href="/" className="mb-8 flex justify-center">
          <Logo />
        </Link>
        <div className="card p-6 sm:p-8">
          <h1 className="text-[22px] font-bold">Staff sign in</h1>
          <p className="mt-1 text-ink-muted">Finance, volunteer and portal administration workspaces.</p>
          <div className="mt-6">
            <Flash error={param(sp, "error")} />
            <form action={staffSignInAction} className="space-y-4">
              <div>
                <label htmlFor="s-email" className="label">Work email</label>
                <input id="s-email" name="email" type="email" required autoComplete="username" defaultValue={param(sp, "email") ?? ""} className="input h-11" />
              </div>
              <div>
                <label htmlFor="s-pass" className="label">Password</label>
                <input id="s-pass" name="password" type="password" required autoComplete="current-password" className="input h-11" />
              </div>
              <button type="submit" className="btn-primary h-11 w-full">Sign in</button>
            </form>
          </div>
        </div>
        {demo && (
          <div className="mt-4 rounded-xl border border-sun-100 bg-sun-50 p-4 text-[12px] text-sun-700">
            <p className="font-semibold">Demo accounts (password: {process.env.DEMO_PASSWORD ?? "change-me-demo"})</p>
            <ul className="mt-1.5 space-y-0.5">
              <li>admin@kindred.example — Portal administrator</li>
              <li>finance@kindred.example — Finance administrator</li>
              <li>reviewer@kindred.example — Finance administrator (second approver)</li>
              <li>volunteers@riverbend.example — Volunteer coordinator, Riverbend Food Bank</li>
            </ul>
          </div>
        )}
        <p className="mt-6 text-center text-[13px] text-ink-muted">
          Are you a donor? <Link href="/sign-in" className="link">Sign in to the donor portal</Link>
        </p>
      </div>
    </div>
  );
}
