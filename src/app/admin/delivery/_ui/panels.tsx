import Link from "next/link";
import {
  ArrowLeft,
  ArrowUpRight,
  CheckCircle2,
  CircleSlash,
  XCircle,
  type LucideIcon,
} from "lucide-react";

import { ActionForm } from "@/components/delivery/action-form";
import { Badge } from "@/components/ui/badge";
import { Field, Textarea } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import type { FormState } from "@/features/identity/form-state";
import type { DocumentCheck } from "@/server/delivery/document-policy";
import type { ServerI18n } from "@/i18n/server";

/** Shared frame for every delivery operations panel, on the overview and every listing page. */
export function Section({
  icon: Icon,
  title,
  action,
  id,
  children,
}: {
  icon: LucideIcon;
  title: string;
  action?: React.ReactNode;
  /** Anchor target, so a summary row can jump straight to its queue on a shared page. */
  id?: string;
  children: React.ReactNode;
}) {
  return (
    <section
      id={id}
      className="scroll-mt-6 overflow-hidden rounded-xl border border-border bg-surface"
    >
      <div className="flex items-center gap-2 border-b border-border px-4 py-3.5">
        <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        <h2 className="min-w-0 flex-1 truncate text-[0.8125rem] font-semibold">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

export function Empty({ label }: { label: string }) {
  return <p className="px-4 py-8 text-center text-xs text-muted-foreground">{label}</p>;
}

export function SectionLink({ href, label }: { href: string; label: string }) {
  return (
    <Link
      href={href}
      className="inline-flex shrink-0 items-center gap-1 rounded-sm text-[0.6875rem] font-medium text-accent underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
    >
      {label}
      <ArrowUpRight className="size-3" aria-hidden />
    </Link>
  );
}

export function BackLink({ href, label }: { href: string; label: string }) {
  return (
    <Link
      href={href}
      className="inline-flex items-center gap-1.5 rounded-sm text-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none"
    >
      <ArrowLeft className="size-4" aria-hidden />
      {label}
    </Link>
  );
}

/**
 * An overview tile is a door, not a number: every count opens the list that produced it, so the
 * figure and the work behind it are never more than one click apart.
 */
export function KpiTile({ href, label, value }: { href: string; label: string; value: number }) {
  return (
    <Link
      href={href}
      className="group rounded-xl border border-border bg-surface p-4 transition-colors hover:border-border-strong hover:bg-surface-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
    >
      <span className="flex items-start justify-between gap-2">
        <span className="font-mono text-[0.625rem] font-medium tracking-[0.08em] text-muted-foreground uppercase">
          {label}
        </span>
        <ArrowUpRight
          className="size-3.5 shrink-0 text-muted-foreground transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5"
          aria-hidden
        />
      </span>
      <span className="mt-2 block font-display text-[1.75rem] leading-none font-semibold tracking-[-0.03em]">
        {value}
      </span>
    </Link>
  );
}

/** The admin-wide filter pill idiom, used for the scope and status tabs of a listing page. */
export function FilterTabs({
  label,
  links,
}: {
  label: string;
  links: readonly { href: string; label: string; active: boolean }[];
}) {
  return (
    <nav aria-label={label} className="flex flex-wrap gap-2">
      {links.map((link) => (
        <Link
          key={link.href}
          href={link.href}
          aria-current={link.active ? "page" : undefined}
          className={
            link.active
              ? "inline-flex items-center gap-2 rounded-md border border-border-strong bg-surface-muted px-3 py-1.5 text-sm font-medium text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              : "inline-flex items-center gap-2 rounded-md border border-border px-3 py-1.5 text-sm text-muted-foreground transition-colors hover:border-border-strong hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          }
        >
          {link.label}
        </Link>
      ))}
    </nav>
  );
}

const DELIVERY_NAV = [
  { href: "/admin/delivery", labelKey: "delivery.admin.navOverview" },
  { href: "/admin/delivery/couriers", labelKey: "delivery.admin.navCourierApplications" },
  {
    href: "/admin/delivery/drivers/independent",
    labelKey: "delivery.admin.navIndependentDrivers",
  },
  {
    href: "/admin/delivery/drivers/seller-managed",
    labelKey: "delivery.admin.navSellerManagedDrivers",
  },
  { href: "/admin/delivery/shipments", labelKey: "delivery.admin.navShipments" },
  { href: "/admin/delivery/disputes", labelKey: "delivery.admin.navDisputes" },
  { href: "/admin/delivery/reviews", labelKey: "delivery.admin.navReviews" },
  { href: "/admin/delivery/audit", labelKey: "delivery.admin.navAudit" },
] as const;

export type DeliveryNavHref = (typeof DELIVERY_NAV)[number]["href"];

/** One pill row across the delivery screens, so the tree is always one click away. */
export function DeliveryNav({ active, t }: { active: DeliveryNavHref; t: ServerI18n["t"] }) {
  return (
    <FilterTabs
      label={t("delivery.admin.navLabel")}
      links={DELIVERY_NAV.map((item) => ({
        href: item.href,
        label: t(item.labelKey),
        active: item.href === active,
      }))}
    />
  );
}

/**
 * A door with its count. The whole row is the link: the figure, the label and the "view all"
 * affordance all land on the listing that produced the number.
 */
export function SummaryRow({
  icon: Icon,
  label,
  hint,
  value,
  href,
  linkLabel,
}: {
  icon: LucideIcon;
  label: string;
  hint?: string;
  value: number;
  href: string;
  linkLabel: string;
}) {
  return (
    <li>
      <Link
        href={href}
        className="group flex items-center gap-3 px-4 py-3.5 transition-colors hover:bg-surface-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset"
      >
        <span className="grid size-9 shrink-0 place-items-center rounded-lg border border-border bg-surface-muted">
          <Icon className="size-4 text-muted-foreground" aria-hidden />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium">{label}</span>
          {hint ? (
            <span className="mt-0.5 block text-[0.6875rem] leading-4 text-muted-foreground">
              {hint}
            </span>
          ) : null}
        </span>
        <span className="shrink-0 text-right">
          <span className="block font-display text-lg font-semibold tabular-nums">{value}</span>
          <span className="inline-flex items-center gap-1 text-[0.6875rem] font-medium text-accent">
            {linkLabel}
            <ArrowUpRight
              className="size-3 transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5"
              aria-hidden
            />
          </span>
        </span>
      </Link>
    </li>
  );
}

/**
 * A heading-only door: the audit trail is paged and filterable, so the overview shows the way in
 * and none of the records.
 */
export function AuditDoor({
  icon: Icon,
  title,
  href,
  linkLabel,
}: {
  icon: LucideIcon;
  title: string;
  href: string;
  linkLabel: string;
}) {
  return (
    <Link
      href={href}
      className="group flex items-center gap-3 rounded-xl border border-border bg-surface px-4 py-3.5 transition-colors hover:border-border-strong hover:bg-surface-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
    >
      <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      <h2 className="min-w-0 flex-1 truncate text-[0.8125rem] font-semibold">{title}</h2>
      <span className="inline-flex shrink-0 items-center gap-1 text-[0.6875rem] font-medium text-accent">
        {linkLabel}
        <ArrowUpRight
          className="size-3 transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5"
          aria-hidden
        />
      </span>
    </Link>
  );
}

/** One label/value line of a definition list on the person page. */
export function DetailLine({ label, value }: { label: string; value: React.ReactNode }) {
  if (value === null || value === undefined || value === "") return null;

  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-border/60 py-2 text-xs last:border-0">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 text-right font-medium [overflow-wrap:anywhere]">{value}</dd>
    </div>
  );
}

/**
 * `delivery.statuses.document.*` covers every stored status; `SATISFIED` is the gate's word for an
 * `APPROVED` capture and shares that label.
 */
export function documentGateState(check: DocumentCheck, t: ServerI18n["t"]): string {
  if (!check.mandatory) return t("delivery.documentGate.notRequired");
  if (check.outcome === "MISSING") return t("delivery.documentGate.missing");
  if (check.outcome === "SATISFIED") return t("delivery.statuses.document.APPROVED");
  return t(`delivery.statuses.document.${check.outcome}`);
}

export function documentGateTone(check: DocumentCheck): "success" | "danger" | "neutral" {
  if (!check.mandatory) return "neutral";
  if (check.outcome === "SATISFIED") return "success";
  if (check.outcome === "SKIPPED") return "neutral";
  return "danger";
}

export function DocumentChecklist({
  checks,
  t,
}: {
  checks: readonly DocumentCheck[];
  t: ServerI18n["t"];
}) {
  return (
    <div className="mt-3 rounded-xl border border-border bg-surface/60 p-3">
      <p className="text-[0.6875rem] font-medium tracking-wide text-muted-foreground uppercase">
        {t("delivery.documentGate.checklist")}
      </p>
      <ul className="mt-2 grid gap-1.5 sm:grid-cols-2">
        {checks.map((check) => {
          const Icon =
            !check.mandatory || check.outcome === "SKIPPED"
              ? CircleSlash
              : check.outcome === "SATISFIED"
                ? CheckCircle2
                : XCircle;

          return (
            <li key={check.type} className="flex min-w-0 items-center gap-2 text-xs">
              <Icon
                className={
                  check.outcome === "SKIPPED"
                    ? "size-3.5 shrink-0 text-muted-foreground"
                    : check.mandatory && check.outcome === "SATISFIED"
                      ? "size-3.5 shrink-0 text-success"
                      : check.mandatory
                        ? "size-3.5 shrink-0 text-danger"
                        : "size-3.5 shrink-0 text-muted-foreground"
                }
                aria-hidden
              />
              <span className="min-w-0 truncate">{t(`delivery.documentTypes.${check.type}`)}</span>
              <Badge tone={documentGateTone(check)} className="ml-auto shrink-0">
                {documentGateState(check, t)}
              </Badge>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** A decision form: one required choice, one optional note, one submit. */
export function StatusAction({
  action,
  hidden,
  decisionLabel,
  noteLabel,
  pendingLabel,
  id,
  name,
  options,
  submitLabel,
}: {
  action: (state: FormState, formData: FormData) => Promise<FormState>;
  hidden: Record<string, string>;
  decisionLabel: string;
  noteLabel: string;
  pendingLabel: string;
  id: string;
  name: string;
  options: readonly (readonly [string, string])[];
  submitLabel: string;
}) {
  return (
    <ActionForm action={action} submitLabel={submitLabel} pendingLabel={pendingLabel}>
      {Object.entries(hidden).map(([key, value]) => (
        <input key={key} type="hidden" name={key} value={value} />
      ))}
      <Field label={decisionLabel} htmlFor={id}>
        <Select id={id} name={name} required>
          {options.map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </Select>
      </Field>
      <Field label={noteLabel} htmlFor={`${id}-note`}>
        <Input id={`${id}-note`} name="note" maxLength={1000} />
      </Field>
    </ActionForm>
  );
}

/**
 * The decision an administrator can record, offered on the row where they first meet the
 * application — not only after they open it. Which decisions exist is the server's call, so the row
 * asks the same action with the same fields as the review page: approval still needs the
 * confirmation tick and an approvable document pack, a rejection still needs a reason, and an
 * application that is not in front of the reviewer says so instead of offering a dead button.
 */
export function CourierDecisionControls({
  decisionAction,
  applicationId,
  applicationStatus,
  reviewOpen,
  canApprove,
  t,
}: {
  decisionAction: (state: FormState, formData: FormData) => Promise<FormState>;
  applicationId: string;
  applicationStatus: string;
  reviewOpen: boolean;
  canApprove: boolean;
  t: ServerI18n["t"];
}) {
  if (!reviewOpen) {
    const noteKey = COURIER_ROW_DECISION_NOTE[applicationStatus];
    const note = noteKey ? t(noteKey) : null;

    // An approved courier is the one closed file an administrator can reopen, so the row offers
    // the reversal beside the sentence that explains it — with the same confirmation tick the
    // review page demands. Every other state is left with the explanation only.
    if (applicationStatus !== "APPROVED") {
      return note ? <p className="mt-3 text-xs leading-5 text-muted-foreground">{note}</p> : null;
    }

    return (
      <div className="mt-3 space-y-2">
        {note ? <p className="text-xs leading-5 text-muted-foreground">{note}</p> : null}
        <ActionForm
          action={decisionAction}
          submitLabel={t("delivery.admin.returnSubmit")}
          pendingLabel={t("delivery.common.saving")}
          variant="secondary"
          size="sm"
        >
          <input type="hidden" name="applicationId" value={applicationId} />
          <input type="hidden" name="decision" value="PENDING_REVIEW" />
          <label className="flex min-h-11 items-start gap-2 text-xs leading-5">
            <input
              id={`row-return-confirm-${applicationId}`}
              name="confirm"
              type="checkbox"
              value="yes"
              required
              className="mt-0.5 size-4 shrink-0 rounded border-border"
            />
            <span>{t("delivery.admin.returnConfirm")}</span>
          </label>
        </ActionForm>
      </div>
    );
  }

  return (
    <div className="mt-3 grid items-start gap-3 md:grid-cols-2">
      {canApprove ? (
        <ActionForm
          action={decisionAction}
          submitLabel={t("delivery.admin.approveSubmit")}
          pendingLabel={t("delivery.common.saving")}
          size="sm"
        >
          <input type="hidden" name="applicationId" value={applicationId} />
          <input type="hidden" name="decision" value="APPROVED" />
          <label className="flex min-h-11 items-start gap-2 text-xs leading-5">
            <input
              id={`row-approve-confirm-${applicationId}`}
              name="confirm"
              type="checkbox"
              value="yes"
              required
              className="mt-0.5 size-4 shrink-0 rounded border-border"
            />
            <span>{t("delivery.admin.approveConfirm")}</span>
          </label>
        </ActionForm>
      ) : (
        <p className="rounded-lg border border-border bg-surface-muted/30 px-3 py-2 text-xs leading-5 text-muted-foreground">
          {t("delivery.documentGate.approvalLocked")}
        </p>
      )}

      <ActionForm
        action={decisionAction}
        submitLabel={t("delivery.admin.rejectSubmit")}
        pendingLabel={t("delivery.common.saving")}
        variant="secondary"
        size="sm"
      >
        <input type="hidden" name="applicationId" value={applicationId} />
        <input type="hidden" name="decision" value="REJECTED" />
        <Field
          label={t("delivery.admin.rejectReasonLabel")}
          hint={t("delivery.admin.rejectReasonHint")}
          htmlFor={`row-reject-note-${applicationId}`}
        >
          <Textarea
            id={`row-reject-note-${applicationId}`}
            name="note"
            required
            maxLength={1000}
            className="min-h-20"
          />
        </Field>
      </ActionForm>
    </div>
  );
}

/**
 * Applications the reviewer cannot decide from a list row, and the sentence that explains why. A
 * rejected or returned file waits on the delivery person and a draft was never handed in — the
 * server refuses a decision on each of them. An approved file is already open, so it is the one
 * note that also carries an action: the reversal back to the queue.
 */
const COURIER_ROW_DECISION_NOTE: Record<string, string> = {
  DRAFT: "delivery.admin.rowDraft",
  APPROVED: "delivery.admin.rowApproved",
  REJECTED: "delivery.admin.rowRejected",
  RESUBMISSION_REQUIRED: "delivery.admin.rowResubmission",
  SUSPENDED: "delivery.admin.rowClosed",
  DEACTIVATED: "delivery.admin.rowClosed",
};

/**
 * Where the capture physically came from. A missing pair is a pre-provenance row: the badges stay
 * silent rather than guessing, so an old upload is never dressed in a live-camera claim.
 */
export function ProvenanceBadges({
  document,
  t,
}: {
  document: { captureMethod: string | null; captureSurface: string | null };
  t: ServerI18n["t"];
}) {
  if (!document.captureMethod && !document.captureSurface) return null;

  return (
    <span className="mt-1.5 flex flex-wrap gap-1">
      {document.captureMethod ? (
        <Badge tone="neutral">{t(`delivery.captureMethods.${document.captureMethod}`)}</Badge>
      ) : null}
      {document.captureSurface ? (
        <Badge tone="neutral">{t(`delivery.captureSurfaces.${document.captureSurface}`)}</Badge>
      ) : null}
    </span>
  );
}

export function CourierLicenceLine({
  courier,
  t,
}: {
  courier: { licenceNumber: string | null; licenceClass: string | null };
  t: ServerI18n["t"];
}) {
  if (!courier.licenceNumber && !courier.licenceClass) return null;

  return (
    <p className="text-xs text-muted-foreground">
      {t("delivery.admin.licenceLabel")} ·{" "}
      <span className="font-mono text-[0.6875rem]">
        {courier.licenceNumber ?? "—"}
        {courier.licenceClass ? ` (${courier.licenceClass})` : ""}
      </span>
    </p>
  );
}

export function CourierOwnershipLine({
  vehicle,
  t,
}: {
  vehicle: { ownerType: string | null; ownerName: string | null } | null;
  t: ServerI18n["t"];
}) {
  if (!vehicle?.ownerType) return null;

  return (
    <p className="text-xs text-muted-foreground">
      {t("delivery.admin.ownershipLabel")} · {t(`delivery.ownerTypes.${vehicle.ownerType}`)}
      {vehicle.ownerName ? ` · ${vehicle.ownerName}` : ""}
    </p>
  );
}
