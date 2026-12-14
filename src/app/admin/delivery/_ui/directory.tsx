import Link from "next/link";

import { Badge } from "@/components/ui/badge";
import type { CourierLinkStatus } from "@/generated/prisma/enums";
import {
  courierApplicationLifecycle,
  courierLifecycleLabelKey,
  courierLifecycleTone,
} from "@/features/delivery/courier-status";
import {
  DOCUMENT_STATUS_LABEL_KEYS,
  LINK_STATUS_LABEL_KEYS,
  linkStatusTone,
} from "@/features/delivery/status";
import type { CourierDirectoryRow } from "@/server/delivery/queries";
import type { ServerI18n } from "@/i18n/server";

export const DIRECTORY_STATUS_VALUES = [
  "PENDING",
  "APPROVED",
  "REJECTED",
  "SUSPENDED",
  "DEACTIVATED",
] as const;

export const DIRECTORY_LINK_VALUES: CourierLinkStatus[] = [
  "PENDING_ACTIVATION",
  "ACTIVE",
  "REMOVED",
  "CANCELLED",
];

/**
 * One row per delivery person, whatever the registration source. The source and the associated
 * seller are shown because the approval authority differs: an independent courier is approved by
 * an administrator, a seller-managed driver by the owning seller.
 */
export function DirectoryRow({
  courier,
  applicationHref,
  t,
  formatDate,
}: {
  courier: CourierDirectoryRow;
  /** Set only where an administrator may act: the independent application's person page. */
  applicationHref?: string;
  t: ServerI18n["t"];
  formatDate: ServerI18n["formatDate"];
}) {
  const application = courier.applications[0] ?? null;
  const lifecycle = courierApplicationLifecycle(courier.status, application?.status);
  const sellerName = courier.vendor?.companyName || courier.vendor?.name || null;
  const latestLink = courier.vendorLinks[0] ?? null;

  return (
    <li className="px-4 py-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-sm font-medium">{courier.legalName}</p>
          <p className="truncate text-xs text-muted-foreground">
            {courier.user.email} · {courier.phone}
          </p>
          <p className="text-xs text-muted-foreground">
            {courier.region}
            {courier.district ? `, ${courier.district}` : ""}
          </p>
          <p className="text-xs text-muted-foreground">
            {t("auth.nationalIdNumber")} ·{" "}
            {courier.nationalIdNumber || t("delivery.seller.noDocuments")}
          </p>
          <p className="text-xs text-muted-foreground">
            {t("delivery.admin.associatedSeller")} ·{" "}
            {sellerName ?? t("delivery.admin.source.INDEPENDENT")}
          </p>
          <p className="mt-1 text-[0.6875rem] text-muted-foreground">
            {courier.identityConfirmedAt
              ? t("delivery.seller.identityConfirmedOn", {
                  date: formatDate(courier.identityConfirmedAt),
                })
              : t("delivery.seller.identityAwaiting")}
          </p>
          {application?.reviewedBy ? (
            <p className="mt-1 text-[0.6875rem] text-muted-foreground">
              {t("delivery.admin.reviewedBy", {
                name: application.reviewedBy.name || application.reviewedBy.email,
              })}
              {application.reviewedAt
                ? ` · ${t("delivery.admin.reviewedOn", {
                    date: formatDate(application.reviewedAt),
                  })}`
                : ""}
            </p>
          ) : null}
          {application?.rejectionReason ? (
            <p className="mt-1 text-[0.6875rem] text-danger">
              {t("delivery.admin.rejectionReason")} · {application.rejectionReason}
            </p>
          ) : null}
          {application?.reviewNote ? (
            <p className="mt-1 text-[0.6875rem] text-muted-foreground">
              {t("delivery.courier.reviewerNote")} · {application.reviewNote}
            </p>
          ) : null}
        </div>
        <div className="flex flex-col items-end gap-1">
          <Badge tone={courier.registrationSource === "SELLER_MANAGED" ? "clay" : "neutral"}>
            {t(`delivery.admin.source.${courier.registrationSource}`)}
          </Badge>
          <Badge tone={courierLifecycleTone(lifecycle)}>
            {t(courierLifecycleLabelKey(lifecycle, courier.registrationSource))}
          </Badge>
          {latestLink ? (
            <Badge tone={linkStatusTone(latestLink.status)}>
              {t(LINK_STATUS_LABEL_KEYS[latestLink.status])}
            </Badge>
          ) : null}
          {applicationHref ? (
            <Link
              href={applicationHref}
              className="mt-1 inline-flex min-h-8 items-center rounded-md border border-border px-3 text-xs font-medium text-muted-foreground transition-colors hover:border-border-strong hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            >
              {t("delivery.admin.openApplication")}
            </Link>
          ) : null}
        </div>
      </div>

      <details className="mt-3 rounded-xl border border-border">
        <summary className="cursor-pointer px-3 py-2 text-xs font-medium">
          {t("delivery.admin.associationHistory")}
        </summary>
        {courier.vendorLinks.length > 0 ? (
          <ul className="divide-y divide-border border-t border-border">
            {courier.vendorLinks.map((link) => (
              <li key={link.id} className="px-3 py-2 text-[0.6875rem]">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{link.vendor.companyName || link.vendor.name}</span>
                  <Badge tone={linkStatusTone(link.status)}>
                    {t(LINK_STATUS_LABEL_KEYS[link.status])}
                  </Badge>
                  <span className="text-muted-foreground">
                    {t("delivery.seller.linkCreatedBy", {
                      name: link.createdBy?.name || link.createdBy?.email || "—",
                    })}
                    {link.createdAt
                      ? ` · ${t("delivery.seller.addedOn", { date: formatDate(link.createdAt) })}`
                      : ""}
                  </span>
                </div>
                {link.acceptedAt ? (
                  <p className="mt-1 text-muted-foreground">
                    {t("delivery.seller.linkAcceptedOn", {
                      date: formatDate(link.acceptedAt),
                    })}
                    {link.acceptedBy
                      ? ` · ${t("delivery.admin.acceptedBy", {
                          name: link.acceptedBy.name || link.acceptedBy.email,
                        })}`
                      : ""}
                  </p>
                ) : null}
                {link.removedAt ? (
                  <p className="mt-1 text-muted-foreground">
                    {t("delivery.admin.linkRemovedOn", { date: formatDate(link.removedAt) })}
                    {link.removedBy
                      ? ` · ${t("delivery.admin.removedBy", {
                          name: link.removedBy.name || link.removedBy.email,
                        })}`
                      : ""}
                    {link.removalReason ? ` · ${link.removalReason}` : ""}
                  </p>
                ) : null}
                {link.revokedAt ? (
                  <p className="mt-1 text-muted-foreground">
                    {t("delivery.admin.linkEndedOn", { date: formatDate(link.revokedAt) })}
                  </p>
                ) : null}
              </li>
            ))}
          </ul>
        ) : (
          <p className="border-t border-border px-3 py-2 text-[0.6875rem] text-muted-foreground">
            {t("delivery.admin.noAssociations")}
          </p>
        )}
      </details>

      <details className="mt-2 rounded-xl border border-border">
        <summary className="cursor-pointer px-3 py-2 text-xs font-medium">
          {t("delivery.seller.documentsTitle")}
        </summary>
        {application && application.documents.length > 0 ? (
          <ul className="flex flex-wrap gap-2 border-t border-border px-3 py-2">
            {application.documents.map((document) => (
              <li key={document.id}>
                <a
                  href={`/api/delivery/documents/${document.id}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex min-h-6 items-center gap-1 text-[0.6875rem] font-medium text-accent underline-offset-4 hover:underline"
                >
                  {t(`delivery.documentTypes.${document.type}`)} ·{" "}
                  {t(DOCUMENT_STATUS_LABEL_KEYS[document.status])} · {t("delivery.common.view")}
                </a>
              </li>
            ))}
          </ul>
        ) : (
          <p className="border-t border-border px-3 py-2 text-[0.6875rem] text-muted-foreground">
            {t("delivery.seller.noDocuments")}
          </p>
        )}
      </details>
    </li>
  );
}
