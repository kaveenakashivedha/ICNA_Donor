import { redirect } from "next/navigation";

// Giving needs an account, so every gift is in the donor's history. Signed-out
// visitors are sent to sign in first, then back to the form.
export default function GivePage() {
  redirect("/portal/give");
}
