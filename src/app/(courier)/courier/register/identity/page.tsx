import { redirect } from "next/navigation";

/**
 * The identity step lives inside the consolidated Verification page now, so the old URL carries no
 * content of its own. It keeps existing purely because applications drafted before the consolidation
 * have it in browser history and bookmarks; the guard on the Verification page is what then decides
 * whether the applicant belongs there or further back in the sequence.
 */
export default function CourierRegisterIdentityPage() {
  redirect("/courier/register/verification");
}
