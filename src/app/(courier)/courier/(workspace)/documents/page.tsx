import type { Metadata } from "next";
import { ArrowLeft, FileUp, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";

import { ActionForm } from "@/components/delivery/action-form";
import {
  CourierEmptyState,
  CourierPageHeader,
  CourierPanel,
  CourierPanelHeading,
} from "@/components/delivery/courier-ui";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { uploadCourierDocumentAction } from "@/features/delivery/actions";
import { DOCUMENT_STATUS_LABEL_KEYS, documentStatusTone } from "@/features/delivery/status";
import { getCourierProfileByUser, listCourierDocuments } from "@/server/delivery/queries";
import { requireCourier } from "@/server/auth/guards";
import { getServerI18n } from "@/i18n/server";

const DOCUMENT_TYPES = [
  "PROFILE_PHOTO",
  "NATIONAL_ID",
  "NIDA_CARD",
  "DRIVING_LICENCE",
  "PASSPORT",
  "VEHICLE_PHOTO",
  "VEHICLE_REGISTRATION",
  "OTHER",
] as const;

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();
  return {
    title: t("delivery.courier.documentsTitle"),
    description: t("delivery.courier.documentsIntro"),
    robots: { index: false, follow: false },
  };
}

export default function CourierDocumentsPage() {
  return (
    <Suspense fallback={<DocumentsSkeleton />}>
      <DocumentsContent />
    </Suspense>
  );
}

async function DocumentsContent() {
  const [{ t, formatDate }, { actor }] = await Promise.all([
    getServerI18n(),
    requireCourier("/courier/documents"),
  ]);
  const profile = await getCourierProfileByUser(actor.id);
  if (!profile) return null;
  const documents = await listCourierDocuments(profile.id);

  return (
    <>
      <CourierPageHeader
        eyebrow={t("delivery.courierApp.settings.verificationTitle")}
        title={t("delivery.courier.documentsTitle")}
        description={t("delivery.courier.documentsIntro")}
        action={
          <Button asChild variant="ghost" size="sm">
            <Link href="/courier/settings/verification">
              <ArrowLeft className="size-4" aria-hidden="true" />
              {t("delivery.courierApp.settings.title")}
            </Link>
          </Button>
        }
      />

      <div className="grid items-start gap-4 lg:grid-cols-[0.9fr_1.1fr]">
        <CourierPanel className="overflow-hidden">
          <CourierPanelHeading icon={FileUp} title={t("delivery.courier.uploadDocument")} />
          <div className="p-4 sm:p-5">
            <p className="mb-3 text-xs leading-5 text-muted-foreground">
              {t("delivery.courier.documentsIntro")}
            </p>
            <ActionForm
              action={uploadCourierDocumentAction}
              submitLabel={t("delivery.courier.uploadSubmit")}
              pendingLabel={t("delivery.common.saving")}
            >
              <Field label={t("delivery.common.documentType")} htmlFor="document-type">
                <Select id="document-type" name="type" required>
                  {DOCUMENT_TYPES.map((type) => (
                    <option key={type} value={type}>
                      {t(`delivery.documentTypes.${type}`)}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field
                label={t("delivery.common.file")}
                htmlFor="document-file"
                hint={t("delivery.courier.documentHint")}
              >
                <Input
                  id="document-file"
                  name="file"
                  type="file"
                  required
                  accept="image/jpeg,image/png,image/webp,application/pdf"
                />
              </Field>
            </ActionForm>
          </div>
        </CourierPanel>

        <CourierPanel className="overflow-hidden">
          <CourierPanelHeading
            icon={ShieldCheck}
            title={t("delivery.courier.documentsHeading", { count: documents.length })}
          />
          {documents.length === 0 ? (
            <CourierEmptyState
              icon={ShieldCheck}
              title={t("delivery.courier.documentsHeading", { count: 0 })}
              body={t("delivery.courier.noDocuments")}
            />
          ) : (
            <ul className="divide-y divide-border/60">
              {documents.map((document) => (
                <li
                  key={document.id}
                  className="flex items-start justify-between gap-3 px-4 py-3.5 sm:px-5"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-medium">
                      {t(`delivery.documentTypes.${document.type}`)}
                    </p>
                    <p className="mt-0.5 text-[0.6875rem] text-muted-foreground tabular-nums">
                      {formatDate(document.createdAt)} · {Math.ceil(document.byteSize / 1024)} KB
                    </p>
                    {document.reviewNote ? (
                      <p className="mt-1 text-[0.6875rem] text-muted-foreground">
                        {document.reviewNote}
                      </p>
                    ) : null}
                  </div>
                  <Badge tone={documentStatusTone(document.status)}>
                    {t(DOCUMENT_STATUS_LABEL_KEYS[document.status])}
                  </Badge>
                </li>
              ))}
            </ul>
          )}
        </CourierPanel>
      </div>
    </>
  );
}

async function DocumentsSkeleton() {
  const { t } = await getServerI18n();
  return (
    <div role="status" aria-label={t("common.loading")}>
      <Skeleton className="h-8 w-48" />
      <Skeleton className="mt-2 h-4 w-72 max-w-full" />
      <div className="mt-5 grid gap-4 lg:grid-cols-2">
        <Skeleton className="h-72 w-full rounded-2xl" />
        <Skeleton className="h-72 w-full rounded-2xl" />
      </div>
      <span className="sr-only">{t("common.loading")}</span>
    </div>
  );
}

export const instant = false;
