"use client";

import Link from "next/link";
import { useActionState } from "react";

import { SubmitButton } from "@/components/forms/submit-button";
import { FormMessage } from "@/components/ui/form-message";
import {
  archiveProductAction,
  deleteProductAction,
  publishProductAction,
} from "@/features/catalog/vendor-actions";
import { initialFormState } from "@/features/identity/form-state";
import type { ProductStatus } from "@/generated/prisma/enums";
import { useT } from "@/i18n/client";

export function ProductLifecycleActions({
  productId,
  status,
  publicHref,
  imageCount,
  adminVendorId,
}: {
  productId: string;
  status: ProductStatus;
  publicHref: string;
  imageCount: number;
  adminVendorId?: string;
}) {
  const t = useT();
  const [publishState, publishAction] = useActionState(publishProductAction, initialFormState);
  const [archiveState, archiveAction] = useActionState(archiveProductAction, initialFormState);
  const [deleteState, deleteAction] = useActionState(deleteProductAction, initialFormState);

  const canPublish = status === "DRAFT" || status === "REJECTED";
  const canArchive = status !== "ARCHIVED";
  const canDelete = status === "DRAFT" || status === "REJECTED";

  if (!canPublish && !canArchive && !canDelete) {
    return null;
  }

  return (
    <div className="space-y-4">
      {canPublish ? (
        <form action={publishAction} className="space-y-2">
          <input type="hidden" name="productId" value={productId} />
          {adminVendorId ? (
            <input type="hidden" name="adminVendorId" value={adminVendorId} />
          ) : null}
          <FormMessage state={publishState} />
          <SubmitButton
            pendingLabel={
              adminVendorId ? t("studio.publishingPending") : t("studio.submittingPending")
            }
            disabled={imageCount === 0}
          >
            {adminVendorId ? t("studio.publishObject") : t("studio.submitForReview")}
          </SubmitButton>
          {imageCount === 0 ? (
            <p className="text-xs text-muted-foreground">{t("studio.addImageBeforePublish")}</p>
          ) : null}
        </form>
      ) : null}

      {status === "PUBLISHED" ? (
        <Link
          href={publicHref}
          className="inline-flex text-sm font-medium text-accent underline-offset-4 hover:underline"
        >
          {t("studio.viewOnStorefront")}
        </Link>
      ) : null}

      {canArchive ? (
        <form action={archiveAction} className="space-y-2">
          <input type="hidden" name="productId" value={productId} />
          {adminVendorId ? (
            <input type="hidden" name="adminVendorId" value={adminVendorId} />
          ) : null}
          <FormMessage state={archiveState} />
          <SubmitButton
            pendingLabel={t("studio.archivingPending")}
            variant="secondary"
            className="w-full justify-start"
          >
            {t("studio.archiveObject")}
          </SubmitButton>
        </form>
      ) : null}

      {canDelete ? (
        <form
          action={deleteAction}
          className="space-y-2"
          onSubmit={(event) => {
            if (!window.confirm(t("studio.confirmDeleteDraft"))) {
              event.preventDefault();
            }
          }}
        >
          <input type="hidden" name="productId" value={productId} />
          {adminVendorId ? (
            <input type="hidden" name="adminVendorId" value={adminVendorId} />
          ) : null}
          <FormMessage state={deleteState} />
          <SubmitButton
            pendingLabel={t("studio.deletingPending")}
            variant="ghost"
            className="w-full justify-start text-danger hover:bg-danger/10"
          >
            {t("studio.deleteDraft")}
          </SubmitButton>
        </form>
      ) : null}
    </div>
  );
}
