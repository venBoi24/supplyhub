import { redirect } from "next/navigation";

/**
 * The vehicle step lives inside the consolidated Verification page now. Like the identity URL it
 * survives only so pre-consolidation bookmarks and history land somewhere honest; the Verification
 * guard re-decides the applicant's real position from their rows.
 */
export default function CourierRegisterVehiclePage() {
  redirect("/courier/register/verification");
}
