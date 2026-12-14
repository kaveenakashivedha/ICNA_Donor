import Link from "next/link";
import { devSignInAction, signOutAction } from "~/actions/auth";
import { Flash, Icon } from "~/components/ui";
import { ApiError, apiGet } from "~/lib/api";
import { getUser, type Role } from "~/lib/auth";
import { ROLE_LABEL } from "~/lib/format";

type DevAccount = { email: string; name: string; roles: Role[] };

async function devAccounts() {
  try {
    return (await apiGet<{ results: DevAccount[] }>("/api/v1/auth/dev-login/")).results;
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return []; // Turned off
    throw error;
  }
}

export async function SignInCard({ error, next, staff = false }: { error?: string; next?: string; staff?: boolean }) {
  const [accounts, user] = await Promise.all([devAccounts(), getUser()]);
  return (
    <div className="card mx-auto w-full max-w-md p-6 sm:p-8">
      <h1 className="text-[24px] font-bold">{staff ? "Staff sign in" : "Sign in"}</h1>
      <p className="mt-1.5 text-ink-muted">
        {staff ? "Finance, volunteer and portal administration workspaces." : "Your giving, receipts and volunteering in one place."}
      </p>
      <div className="mt-6">
        <Flash error={error} />
        {user && (
          <form action={signOutAction} className="mb-5 text-[13px] text-ink-muted">
            Signed in as {user.email}, which has no access yet. <button className="link">Sign out</button>
          </form>
        )}
        {accounts.length ? (
          <>
            <p className="rounded-lg bg-sun-50 px-3 py-2.5 text-[12px] text-sun-700">Development login. Choose a test account.</p>
            <ul className="mt-3 space-y-2">
              {accounts.map((a) => (
                <li key={a.email}>
                  <form action={devSignInAction}>
                    <input type="hidden" name="email" value={a.email} />
                    <input type="hidden" name="next" value={next ?? ""} />
                    <button className="flex w-full items-center gap-3 rounded-lg border border-line p-3 text-left hover:bg-canvas">
                      <span className="min-w-0 flex-1">
                        <span className="block font-medium">{a.roles.map((r) => ROLE_LABEL[r]).join(", ")}</span>
                        <span className="block text-[12px] text-ink-muted">{a.email}</span>
                      </span>
                      <Icon name="chevronRight" size={16} className="text-ink-muted" />
                    </button>
                  </form>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <p className="text-[14px] text-ink-muted">Sign-in is not set up yet. Please check back soon.</p>
        )}
      </div>
      <p className="mt-6 text-center text-[13px] text-ink-muted">
        {staff ? "Are you a donor?" : "Work for the organization?"}{" "}
        <Link href={staff ? "/sign-in" : "/staff/sign-in"} className="link">{staff ? "Donor sign in" : "Staff sign in"}</Link>
      </p>
    </div>
  );
}
