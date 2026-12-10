import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getDonor } from "~/server/auth";
import { requestCodeAction, verifyCodeAction } from "~/app/actions/auth";
import { Flash, Icon } from "~/components/ui";
import { param, type SearchParams } from "~/lib/form";

export const metadata: Metadata = { title: "Sign in" };
export const dynamic = "force-dynamic";

export default async function SignInPage({ searchParams }: { searchParams: SearchParams }) {
  if (await getDonor()) redirect("/portal");
  const sp = await searchParams;
  const email = param(sp, "email") ?? "";
  const sent = param(sp, "sent") === "1" && email;
  const error = param(sp, "error");
  const demo = process.env.SEED_DEMO_DATA !== "false" && process.env.DEMO_DONOR_CODE;

  return (
    <div className="bg-canvas py-14 sm:py-20">
      <div className="container-page">
        <div className="mx-auto grid max-w-4xl overflow-hidden rounded-2xl border border-line bg-white shadow-card md:grid-cols-2">
          <div className="hidden flex-col justify-between bg-brand-800 p-8 text-white md:flex">
            <div>
              <p className="text-[13px] font-medium text-brand-100">Donor portal</p>
              <h2 className="mt-3 text-[26px] font-bold leading-tight text-white">Every gift, accounted for.</h2>
              <p className="mt-3 text-[14px] text-brand-100">Your giving history across every organization, monthly gifts, yearly statements and tax receipts — in one place.</p>
            </div>
            <ul className="mt-8 space-y-3 text-[13px] text-brand-50">
              {["No password to remember", "Each code works once and expires in 10 minutes", "Receipts from every nonprofit you support"].map((t) => (
                <li key={t} className="flex items-center gap-2">
                  <Icon name="checkCircle" size={16} className="text-accent" /> {t}
                </li>
              ))}
            </ul>
          </div>
          <div className="p-6 sm:p-10">
            <h1 className="text-[24px] font-bold">{sent ? "Check your email" : "Sign in"}</h1>
            <p className="mt-1.5 text-ink-muted">
              {sent ? (
                <>We sent a 6-digit code to <span className="font-medium text-ink">{email}</span>.</>
              ) : (
                "Enter your email and we'll send you a sign-in code."
              )}
            </p>
            <div className="mt-6">
              <Flash error={error} />
              {sent ? (
                <form action={verifyCodeAction} className="space-y-4">
                  <input type="hidden" name="email" value={email} />
                  <div>
                    <label htmlFor="code" className="label">Sign-in code</label>
                    <input id="code" name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]{6,7}" maxLength={7} required autoFocus className="input num h-12 text-center text-[22px] font-semibold tracking-[0.4em]" placeholder="000000" />
                  </div>
                  <button type="submit" className="btn-primary h-11 w-full">Sign in</button>
                  <p className="text-center text-[13px] text-ink-muted">
                    Wrong email or no code? <Link href="/sign-in" className="link">Start again</Link>
                  </p>
                </form>
              ) : (
                <form action={requestCodeAction} className="space-y-4">
                  <div>
                    <label htmlFor="email" className="label">Email address</label>
                    <input id="email" name="email" type="email" autoComplete="email" required autoFocus defaultValue={email} className="input h-11" />
                  </div>
                  <button type="submit" className="btn-primary h-11 w-full">Send sign-in code</button>
                </form>
              )}
              {demo && (
                <p className="mt-6 rounded-lg bg-sun-50 px-3 py-2.5 text-[12px] text-sun-700">
                  Demo: sign in as <span className="font-medium">amina.yusuf@example.com</span> with code <span className="num font-semibold">{process.env.DEMO_DONOR_CODE}</span>.
                </p>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
