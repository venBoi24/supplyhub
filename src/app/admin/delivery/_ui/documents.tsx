import { Badge } from "@/components/ui/badge";
import {
  APPLICATION_STATUS_LABEL_KEYS,
  DOCUMENT_STATUS_LABEL_KEYS,
  VEHICLE_TYPE_LABEL_KEYS,
  documentStatusTone,
} from "@/features/delivery/status";
import { IDENTITY_SLOTS } from "@/features/delivery/identity-rules";
import { reviewDocumentAction } from "@/features/delivery/actions";
import type { DeliveryDocumentStatus, DeliveryDocumentType } from "@/generated/prisma/enums";
import type { ServerI18n } from "@/i18n/server";

import { CourierLicenceLine, CourierOwnershipLine, ProvenanceBadges, StatusAction } from "./panels";

/**
 * The document row every review surface reads. Identity queues, the document queue and the person
 * page all render the same stored fields, so a capture looks and decides the same way wherever an
 * administrator meets it.
 */
export interface ReviewDocument {
  id: string;
  type: DeliveryDocumentType;
  status: DeliveryDocumentStatus;
  contentType: string;
  byteSize: number;
  reviewNote: string | null;
  reviewedAt: Date | null;
  createdAt: Date;
  captureMethod: string | null;
  captureSurface: string | null;
}

export interface DocumentSlotView {
  label: string;
  hint?: string;
  latest: ReviewDocument | null;
  previous: ReviewDocument[];
}

/** Newest capture per slot plus the earlier attempts, so a resubmission never hides history. */
function slotView(
  label: string,
  hint: string | undefined,
  rows: readonly ReviewDocument[],
): DocumentSlotView {
  return {
    label,
    hint,
    latest: rows.length > 0 ? (rows[rows.length - 1] ?? null) : null,
    previous: rows.slice(0, -1),
  };
}

export function identitySlotViews(
  documents: readonly ReviewDocument[],
  t: ServerI18n["t"],
): DocumentSlotView[] {
  return IDENTITY_SLOTS.map((slot) =>
    slotView(
      t(slot.labelKey),
      t(slot.hintKey),
      documents.filter((document) => document.type === slot.type),
    ),
  );
}

/**
 * Every document type on file that is not one of the fixed identity slots, in the order the
 * courier submitted them. Legacy flat National ID rows surface here rather than disappearing.
 */
export function documentTypeViews(
  documents: readonly ReviewDocument[],
  t: ServerI18n["t"],
): DocumentSlotView[] {
  const otherTypes: DeliveryDocumentType[] = [];
  for (const document of documents) {
    if (IDENTITY_SLOTS.some((slot) => slot.type === document.type)) continue;
    if (otherTypes.includes(document.type)) continue;
    otherTypes.push(document.type);
  }

  return otherTypes.map((type) =>
    slotView(
      t(`delivery.documentTypes.${type}`),
      undefined,
      documents.filter((document) => document.type === type),
    ),
  );
}

export function DocumentSlotCard({
  slot,
  t,
  formatDate,
}: {
  slot: DocumentSlotView;
  t: ServerI18n["t"];
  formatDate: ServerI18n["formatDate"];
}) {
  const document = slot.latest;

  return (
    <div className="rounded-xl border border-border bg-background p-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <p className="text-xs font-medium">{slot.label}</p>
        {document ? (
          <Badge tone={documentStatusTone(document.status)}>
            {t(DOCUMENT_STATUS_LABEL_KEYS[document.status])}
          </Badge>
        ) : (
          <Badge tone="neutral">{t("delivery.identity.notCaptured")}</Badge>
        )}
      </div>
      {slot.hint ? (
        <p className="mt-0.5 text-[0.6875rem] leading-5 text-muted-foreground">{slot.hint}</p>
      ) : null}

      {document ? (
        <>
          {document.contentType === "application/pdf" ? (
            <a
              href={`/api/delivery/documents/${document.id}`}
              target="_blank"
              rel="noreferrer"
              className="mt-2 block rounded-lg border border-dashed border-border px-3 py-6 text-center text-xs font-medium text-accent underline-offset-4 hover:underline"
            >
              {t("delivery.identity.openPdf")}
            </a>
          ) : (
            /* eslint-disable-next-line @next/next/no-img-element -- the private document route is not optimizable by next/image */
            <img
              src={`/api/delivery/documents/${document.id}`}
              alt={slot.label}
              loading="lazy"
              className="mt-2 max-h-64 w-full rounded-lg border border-border bg-surface object-contain"
            />
          )}
          <p className="mt-1.5 text-[0.6875rem] text-muted-foreground">
            {formatDate(document.createdAt)} · {Math.ceil(document.byteSize / 1024)} KB
          </p>
          <ProvenanceBadges document={document} t={t} />
          {document.reviewNote ? (
            <p className="mt-1 text-[0.6875rem] text-muted-foreground">{document.reviewNote}</p>
          ) : null}

          {document.status === "PENDING" ? (
            <div className="mt-3">
              <StatusAction
                action={reviewDocumentAction}
                hidden={{ documentId: document.id }}
                decisionLabel={t("delivery.common.decision")}
                noteLabel={t("delivery.identity.noteLabel")}
                pendingLabel={t("delivery.common.saving")}
                id={`document-${document.id}`}
                name="decision"
                options={[
                  ["APPROVED", t("delivery.statuses.document.APPROVED")],
                  ["REJECTED", t("delivery.statuses.document.REJECTED")],
                  ["RESUBMISSION_REQUIRED", t("delivery.admin.resubmission")],
                ]}
                submitLabel={t("delivery.identity.recordDecision")}
              />
            </div>
          ) : (
            <div className="mt-3">
              <a
                href={`/api/delivery/documents/${document.id}`}
                target="_blank"
                rel="noreferrer"
                className="text-[0.6875rem] font-medium text-accent underline-offset-4 hover:underline"
              >
                {t("delivery.common.view")}
              </a>
            </div>
          )}

          {slot.previous.length > 0 ? (
            <ul className="mt-3 space-y-1 border-t border-border pt-2">
              {slot.previous.map((prior) => (
                <li key={prior.id} className="text-[0.6875rem] text-muted-foreground">
                  {formatDate(prior.createdAt)} ·{" "}
                  <span className="font-medium text-foreground">
                    {t("delivery.identity.superseded")}
                  </span>{" "}
                  ·{" "}
                  {t("delivery.identity.earlierDecision", {
                    status: t(DOCUMENT_STATUS_LABEL_KEYS[prior.status]),
                  })}
                  {prior.reviewNote ? ` · ${prior.reviewNote}` : ""}
                </li>
              ))}
            </ul>
          ) : null}
        </>
      ) : (
        <p className="mt-4 text-[0.6875rem] text-muted-foreground">
          {t("delivery.identity.awaitingCapture")}
        </p>
      )}
    </div>
  );
}

type IdentityReview = {
  id: string;
  status: keyof typeof APPLICATION_STATUS_LABEL_KEYS;
  submittedAt: Date | null;
  reviewNote: string | null;
  courier: {
    legalName: string;
    phone: string;
    region: string;
    district: string | null;
    residentialAddress: string | null;
    licenceNumber: string | null;
    licenceClass: string | null;
    vehicles: {
      type: keyof typeof VEHICLE_TYPE_LABEL_KEYS;
      ownerType: string | null;
      ownerName: string | null;
    }[];
    user: { email: string };
  };
  documents: ReviewDocument[];
};

/** One person, one review: the three identity slots side by side, not three unrelated rows. */
export function IdentityReviewRow({
  review,
  t,
  formatDate,
}: {
  review: IdentityReview;
  t: ServerI18n["t"];
  formatDate: ServerI18n["formatDate"];
}) {
  const slots = identitySlotViews(review.documents, t);
  const liveVehicle = review.courier.vehicles[0] ?? null;
  const vehicle = liveVehicle?.type;

  return (
    <li className="px-4 py-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-sm font-medium">{review.courier.legalName}</p>
          <p className="truncate text-xs text-muted-foreground">
            {review.courier.user.email} · {review.courier.phone}
          </p>
          <p className="text-xs text-muted-foreground">
            {review.courier.region}
            {review.courier.district ? `, ${review.courier.district}` : ""}
            {vehicle ? ` · ${t(VEHICLE_TYPE_LABEL_KEYS[vehicle])}` : ""}
          </p>
          {review.courier.residentialAddress ? (
            <p className="text-xs text-muted-foreground">
              {t("delivery.common.address")} · {review.courier.residentialAddress}
            </p>
          ) : null}
          <CourierLicenceLine courier={review.courier} t={t} />
          <CourierOwnershipLine vehicle={liveVehicle} t={t} />
          <p className="mt-1 text-[0.6875rem] text-muted-foreground">
            {review.submittedAt
              ? t("delivery.admin.submittedOn", { date: formatDate(review.submittedAt) })
              : t("delivery.admin.notSubmitted")}
          </p>
        </div>
        <Badge tone="neutral">{t(APPLICATION_STATUS_LABEL_KEYS[review.status])}</Badge>
      </div>

      {review.reviewNote ? (
        <p className="mt-2 text-[0.6875rem] text-muted-foreground">
          {t("delivery.identity.applicationNote")} · {review.reviewNote}
        </p>
      ) : null}

      <div className="mt-3 grid gap-3 md:grid-cols-3">
        {slots.map((slot) => (
          <DocumentSlotCard key={slot.label} slot={slot} t={t} formatDate={formatDate} />
        ))}
      </div>
    </li>
  );
}
