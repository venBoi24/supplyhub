import Link from "next/link";
import { FileCheck2 } from "lucide-react";

import { reviewDocumentAction } from "@/features/delivery/actions";
import type { DeliveryDocumentStatus, DeliveryDocumentType } from "@/generated/prisma/enums";
import type { ServerI18n } from "@/i18n/server";

import { Empty, ProvenanceBadges, Section, StatusAction } from "./panels";

type QueuedDocument = {
  id: string;
  type: DeliveryDocumentType;
  status: DeliveryDocumentStatus;
  contentType: string;
  byteSize: number;
  createdAt: Date;
  captureMethod: string | null;
  captureSurface: string | null;
  courierApplication: {
    courier: { id: string; legalName: string; user: { email: string } };
  } | null;
};

export function DocumentReviewSection({
  documents,
  t,
  formatDate,
  id,
}: {
  documents: readonly QueuedDocument[];
  t: ServerI18n["t"];
  formatDate: ServerI18n["formatDate"];
  id?: string;
}) {
  return (
    <Section
      icon={FileCheck2}
      title={t("delivery.admin.documentQueue", { count: documents.length })}
      id={id}
    >
      {documents.length === 0 ? (
        <Empty label={t("delivery.admin.emptyQueue")} />
      ) : (
        <ul className="divide-y divide-border">
          {documents.map((document) => (
            <li key={document.id} className="px-4 py-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-sm font-medium">
                    {t(`delivery.documentTypes.${document.type}`)}
                  </p>
                  <p className="truncate text-xs text-muted-foreground">
                    {document.courierApplication?.courier.legalName ?? "—"}
                  </p>
                  <p className="text-[0.6875rem] text-muted-foreground">
                    {formatDate(document.createdAt)} · {Math.ceil(document.byteSize / 1024)} KB
                  </p>
                  <ProvenanceBadges document={document} t={t} />
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1">
                  <a
                    href={`/api/delivery/documents/${document.id}`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex min-h-6 items-center text-xs font-medium text-accent underline-offset-4 hover:underline"
                  >
                    {t("delivery.common.view")}
                  </a>
                  {document.courierApplication ? (
                    <Link
                      href={`/admin/delivery/couriers/${document.courierApplication.courier.id}`}
                      className="inline-flex min-h-6 items-center rounded-sm text-[0.6875rem] font-medium text-muted-foreground underline-offset-4 transition-colors hover:text-accent hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                    >
                      {t("delivery.admin.openPerson")}
                    </Link>
                  ) : null}
                </div>
              </div>
              <div className="mt-3">
                <StatusAction
                  action={reviewDocumentAction}
                  hidden={{ documentId: document.id }}
                  decisionLabel={t("delivery.common.decision")}
                  noteLabel={t("delivery.common.note")}
                  pendingLabel={t("delivery.common.saving")}
                  id={`document-${document.id}`}
                  name="decision"
                  options={[
                    ["APPROVED", t("delivery.statuses.document.APPROVED")],
                    ["REJECTED", t("delivery.statuses.document.REJECTED")],
                    ["RESUBMISSION_REQUIRED", t("delivery.admin.resubmission")],
                  ]}
                  submitLabel={t("delivery.common.save")}
                />
              </div>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}
