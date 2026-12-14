"use client";

import { useEffect, useActionState } from "react";
import { useRouter } from "next/navigation";

import { SubmitButton } from "@/components/forms/submit-button";
import { FormMessage } from "@/components/ui/form-message";
import { acceptAssignmentAction, declineAssignmentAction } from "@/features/delivery/actions";
import { initialFormState } from "@/features/identity/form-state";
import { useT } from "@/i18n/client";

/**
 * Accept and decline for one standing offer.
 *
 * The server decides whether an offer still stands — `acceptAssignment` refuses an expired row and hands
 * the shipment to the next driver — so these buttons only post, wait for the answer, and then move the
 * courier to the job they just won. Both forms disable while either is in flight, so a double tap cannot
 * submit the same assignment twice, and no navigation happens until the backend confirms the assignment.
 */
export function CourierOfferActions({
  assignmentId,
  shipmentId,
}: {
  assignmentId: string;
  shipmentId: string;
}) {
  const t = useT();
  const router = useRouter();
  const [acceptState, acceptAction, accepting] = useActionState(
    acceptAssignmentAction,
    initialFormState,
  );
  const [declineState, declineAction, declining] = useActionState(
    declineAssignmentAction,
    initialFormState,
  );
  const busy = accepting || declining;

  useEffect(() => {
    if (acceptState.status === "success") {
      router.push(`/courier/shipments/${shipmentId}`);
    }
  }, [acceptState.status, router, shipmentId]);

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        <form action={acceptAction} className="flex-1 sm:flex-none">
          <input type="hidden" name="assignmentId" value={assignmentId} />
          <SubmitButton
            pendingLabel={t("delivery.common.saving")}
            disabled={busy}
            className="w-full"
            size="md"
          >
            {t("delivery.courierApp.deliveries.accept")}
          </SubmitButton>
        </form>
        <form action={declineAction} className="flex-1 sm:flex-none">
          <input type="hidden" name="assignmentId" value={assignmentId} />
          <SubmitButton
            pendingLabel={t("delivery.common.saving")}
            disabled={busy}
            variant="secondary"
            size="md"
            className="w-full"
          >
            {t("delivery.courierApp.deliveries.decline")}
          </SubmitButton>
        </form>
      </div>
      {accepting ? (
        <p role="status" className="text-xs text-muted-foreground">
          {t("delivery.courierApp.offers.accepting")}
        </p>
      ) : null}
      {acceptState.status === "success" ? (
        <p role="status" className="text-xs font-medium">
          {acceptState.message}
        </p>
      ) : null}
      {acceptState.status === "error" ? <FormMessage state={acceptState} /> : null}
      {declineState.status === "error" ? <FormMessage state={declineState} /> : null}
    </div>
  );
}
