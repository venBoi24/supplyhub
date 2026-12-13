import type { DeliveryDocumentStatus, DeliveryDocumentType } from "@/generated/prisma/enums";

/**
 * The seller verification model: what the three steps are, which document answers each one,
 * and how a set of stored rows turns into the progress a seller sees.
 *
 * Kept framework-free, exactly like `features/delivery/identity-rules.ts` and
 * `features/vendors/onboarding.ts`, so the wizard, the upload routes, the submit action, the
 * admin review layout and the unit tests all read the same rules instead of each keeping a
 * private copy. Nothing in this module touches the database, React or the request.
 *
 * The rule the whole module exists to state: SupplyHub never decides an identity automatically.
 * There is no face comparison and no third-party check anywhere — a capture only ever proves
 * that a human held the phone, and an administrator looks at the images and decides.
 */

export type VerificationStepId = "nida" | "licence" | "selfie";

export type VerificationSlotField = "nidaFront" | "nidaBack" | "businessLicence" | "selfie";

export interface VerificationSlot {
  field: VerificationSlotField;
  step: VerificationStepId;
  /** The `vendor_documents.type` a stored upload of this slot is recorded as. */
  type: DeliveryDocumentType;
  required: boolean;
  /**
   * Set on a slot that is only mandatory because of what another slot holds. `nidaBack` is the
   * one case: a two-page PDF in the front slot already carries both sides.
   */
  requiredWhen?: "frontIsImage";
  /** A face capture has to come from the camera, so it never takes a scanned document. */
  imagesOnly: boolean;
  labelKey: string;
  hintKey: string;
}

export interface VerificationStep {
  id: VerificationStepId;
  order: number;
  fields: readonly VerificationSlotField[];
  labelKey: string;
  titleKey: string;
  hintKey: string;
  /** Every capture is its own page, so the step table is also the route table. */
  href: string;
}

export const VERIFICATION_SLOTS = {
  nidaFront: {
    field: "nidaFront",
    step: "nida",
    type: "NATIONAL_ID_FRONT",
    required: true,
    imagesOnly: false,
    labelKey: "studio.onboarding.slots.nidaFront.label",
    hintKey: "studio.onboarding.slots.nidaFront.hint",
  },
  nidaBack: {
    field: "nidaBack",
    step: "nida",
    type: "NATIONAL_ID_BACK",
    // A PDF scan of the card usually already carries both sides, so the back is only demanded
    // when the front arrived as a single image. Refusing to accept a two-page scan unless the
    // seller also photographs the back would push people into worse captures, not better ones.
    required: false,
    requiredWhen: "frontIsImage",
    imagesOnly: false,
    labelKey: "studio.onboarding.slots.nidaBack.label",
    hintKey: "studio.onboarding.slots.nidaBack.hint",
  },
  businessLicence: {
    field: "businessLicence",
    step: "licence",
    type: "BUSINESS_LICENCE",
    required: true,
    imagesOnly: false,
    labelKey: "studio.onboarding.slots.businessLicence.label",
    hintKey: "studio.onboarding.slots.businessLicence.hint",
  },
  selfie: {
    field: "selfie",
    step: "selfie",
    type: "SELFIE",
    required: true,
    imagesOnly: true,
    labelKey: "studio.onboarding.slots.selfie.label",
    hintKey: "studio.onboarding.slots.selfie.hint",
  },
} as const satisfies Record<VerificationSlotField, VerificationSlot>;

export type VerificationSlotDescriptor =
  (typeof VERIFICATION_SLOTS)[keyof typeof VERIFICATION_SLOTS];

/** Ordered, and each one is a page: the wizard walks this table, the routes are its `href`s. */
export const VERIFICATION_STEPS: readonly VerificationStep[] = [
  {
    id: "nida",
    order: 1,
    fields: ["nidaFront", "nidaBack"],
    labelKey: "studio.onboarding.steps.nida",
    titleKey: "studio.onboarding.stepTitles.nida",
    hintKey: "studio.onboarding.stepHints.nida",
    href: "/vendor/onboarding/verification/nida",
  },
  {
    id: "licence",
    order: 2,
    fields: ["businessLicence"],
    labelKey: "studio.onboarding.steps.licence",
    titleKey: "studio.onboarding.stepTitles.licence",
    hintKey: "studio.onboarding.stepHints.licence",
    href: "/vendor/onboarding/verification/licence",
  },
  {
    id: "selfie",
    order: 3,
    fields: ["selfie"],
    labelKey: "studio.onboarding.steps.selfie",
    titleKey: "studio.onboarding.stepTitles.selfie",
    hintKey: "studio.onboarding.stepHints.selfie",
    href: "/vendor/onboarding/verification/selfie",
  },
] as const;

/**
 * Where the four screens of step four live. The summary is not a capture, so it has no row in
 * `VERIFICATION_STEPS`, but it is the last position of the same sequence and needs an address.
 */
export const VERIFICATION_SUMMARY_HREF = "/vendor/onboarding/verification/summary";

export type VerificationFlowStep = VerificationStepId | "summary";

export function verificationStepOf(step: VerificationFlowStep): VerificationStep | null {
  return VERIFICATION_STEPS.find((entry) => entry.id === step) ?? null;
}

export function verificationStepHref(step: VerificationFlowStep): string {
  if (step === "summary") return VERIFICATION_SUMMARY_HREF;
  return verificationStepOf(step)?.href ?? "/vendor/onboarding/verification";
}

/** Capture steps are 1..3 and the summary is the position after them. */
export function verificationPositionOf(step: VerificationFlowStep): number {
  const index = VERIFICATION_STEPS.findIndex((entry) => entry.id === step);
  return index === -1 ? VERIFICATION_STEPS.length + 1 : index + 1;
}

/**
 * Sellers verified before the card had two slots hold one flat `NIDA_CARD` image. That capture
 * still counts, so nobody is asked to re-submit a document an administrator already read.
 */
export const LEGACY_NIDA_TYPE: DeliveryDocumentType = "NIDA_CARD";

const SLOT_FIELDS = Object.keys(VERIFICATION_SLOTS) as VerificationSlotField[];

export function isVerificationSlotField(value: unknown): value is VerificationSlotField {
  return typeof value === "string" && (SLOT_FIELDS as string[]).includes(value);
}

export function slotFor(field: VerificationSlotField): VerificationSlotDescriptor {
  return VERIFICATION_SLOTS[field];
}

/** Which slot a stored row answers, including the legacy single-sided card. */
export function slotFieldForType(type: DeliveryDocumentType): VerificationSlotField | null {
  if (type === LEGACY_NIDA_TYPE) return "nidaFront";
  return SLOT_FIELDS.find((field) => VERIFICATION_SLOTS[field].type === type) ?? null;
}

export const IMAGE_ACCEPT = "image/jpeg,image/png,image/webp";
export const IMAGE_OR_PDF_ACCEPT = "image/jpeg,image/png,image/webp,application/pdf";

export function acceptForSlot(slot: VerificationSlotDescriptor): string {
  return slot.imagesOnly ? IMAGE_ACCEPT : IMAGE_OR_PDF_ACCEPT;
}

// ---------------------------------------------------------------------------
// The verification state machine, in the database rather than in derived labels.
//
// `vendors.verification_status` holds one of NOT_SUBMITTED (`PENDING`, the row default),
// `PENDING_REVIEW`, `APPROVED`, `REJECTED` or `RESUBMISSION_REQUIRED`. `vendors.status` is the
// shop's own lifecycle — whether the application is in the administrator's queue — and the two are
// read together only here, so no screen invents its own combination.
// ---------------------------------------------------------------------------

export type VerificationPhase =
  "NOT_SUBMITTED" | "PENDING_REVIEW" | "APPROVED" | "REJECTED" | "RESUBMISSION_REQUIRED";

/**
 * The two columns that decide what a seller may do. A session actor carries exactly this much, so
 * the state machine reads from `VendorDecisionState` and every wider caller still fits.
 */
export interface VendorDecisionState {
  status: string;
  verificationStatus: string;
}

/** `SUBMITTED` is the pre-migration spelling of `PENDING_REVIEW`; both mean a pack is in review. */
export function isUnderReview(vendor: VendorDecisionState): boolean {
  return (
    vendor.verificationStatus === "PENDING_REVIEW" ||
    vendor.verificationStatus === "SUBMITTED" ||
    vendor.status === "PENDING"
  );
}

/** An administrator asked for new copies of specific captures; the step is open again. */
export function needsResubmission(vendor: VendorDecisionState): boolean {
  return vendor.verificationStatus === "RESUBMISSION_REQUIRED";
}

export function isVerificationApproved(vendor: VendorDecisionState): boolean {
  return vendor.verificationStatus === "APPROVED";
}

/**
 * The single phase a screen shows. A shop only counts as verified when the seller's identity pack
 * *and* the shop itself have both been approved, which is why `status` is consulted here.
 */
export function verificationPhaseOf(vendor: VendorDecisionState): VerificationPhase {
  if (needsResubmission(vendor)) return "RESUBMISSION_REQUIRED";
  if (isUnderReview(vendor) && !isVerificationApproved(vendor)) return "PENDING_REVIEW";
  if (vendor.verificationStatus === "REJECTED") return "REJECTED";
  if (isVerificationApproved(vendor)) {
    return vendor.status === "APPROVED" ? "APPROVED" : "PENDING_REVIEW";
  }
  return "NOT_SUBMITTED";
}

/** Trading rights. Nothing about publishing, pricing or shipping is allowed before this is true. */
export function canPublishProducts(vendor: VendorDecisionState): boolean {
  return vendor.status === "APPROVED" && isVerificationApproved(vendor);
}

/**
 * A seller waiting on a decision may still look at their own studio. This is a read-only
 * permission: every write still goes through `requireApprovedVendor()`.
 */
export function canReadStudio(vendor: VendorDecisionState): boolean {
  if (vendor.status === "SUSPENDED") return false;
  return (
    canPublishProducts(vendor) ||
    verificationPhaseOf(vendor) === "PENDING_REVIEW" ||
    verificationPhaseOf(vendor) === "REJECTED" ||
    verificationPhaseOf(vendor) === "RESUBMISSION_REQUIRED" ||
    vendor.status === "REJECTED" ||
    vendor.status === "PENDING"
  );
}

// ---------------------------------------------------------------------------
// Drafts: an upload is saved the moment it is taken, and only a submission puts it in front
// of an administrator. `documents.ts` records every upload as a PENDING row, so the two are
// told apart by the vendor's own state machine rather than by a new column: while a shop is
// still assembling its pack, a pending row is something the seller is still editing. Once the
// pack is `PENDING_REVIEW` the whole live set is the submission an administrator is looking at.
// ---------------------------------------------------------------------------

export interface VerificationVendorState extends VendorDecisionState {
  verificationSubmittedAt: Date | null;
}

export interface VerificationDocumentLike {
  id: string;
  type: DeliveryDocumentType;
  contentType: string;
  byteSize: number;
  status: DeliveryDocumentStatus;
  reviewNote: string | null;
  createdAt: Date;
}

export function isDraftDocument(
  document: VerificationDocumentLike,
  vendor: VendorDecisionState,
): boolean {
  return document.status === "PENDING" && !isUnderReview(vendor);
}

/** Live rows only: a replaced capture is history and must never reappear in the wizard. */
export function verificationDocuments<T extends { deletedAt?: Date | null }>(
  documents: readonly T[],
): T[] {
  return documents.filter((document) => !document.deletedAt);
}

/**
 * The newest row per slot, which is the only one a seller can act on. Older copies of the same
 * slot stay in the table for the audit trail but are invisible here, the same way
 * `supersededIdentityDocumentIds` hides them for couriers.
 */
export function currentVerificationDocuments<
  T extends { type: DeliveryDocumentType; createdAt: Date },
>(documents: readonly T[]): Record<VerificationSlotField, T | null> {
  const current = Object.fromEntries(SLOT_FIELDS.map((field) => [field, null])) as Record<
    VerificationSlotField,
    T | null
  >;

  for (const document of [...documents].sort(
    (a, b) => b.createdAt.getTime() - a.createdAt.getTime(),
  )) {
    const field = slotFieldForType(document.type);
    if (!field || current[field]) continue;
    current[field] = document;
  }

  return current;
}

export type VerificationSlotState = {
  field: VerificationSlotField;
  slot: VerificationSlotDescriptor;
  document: VerificationDocumentLike | null;
  /** True when a required capture for this slot is still absent. */
  missing: boolean;
  /** True when an administrator asked for this exact capture again. */
  needsAttention: boolean;
  /** A draft the seller uploaded but has not submitted yet. */
  isDraft: boolean;
};

export interface VerificationProgress {
  steps: {
    step: VerificationStep;
    slots: VerificationSlotState[];
    complete: boolean;
  }[];
  slots: VerificationSlotState[];
  missing: VerificationSlotField[];
  /**
   * Slots an administrator sent back for a fresh capture and the seller has not replaced yet. The
   * row is on file, so it is not `missing`, but submitting it again would ask the reviewer to
   * re-decide the image they already refused.
   */
  outstanding: VerificationSlotField[];
  /** Every mandatory capture is on file, and none of them is flagged for replacement. */
  canSubmit: boolean;
  /** Every mandatory capture is on file, so the summary may be shown. */
  ready: boolean;
  completedSteps: number;
  totalSteps: number;
  /** Rows still awaiting an administrator's decision. */
  awaitingReview: boolean;
}

/**
 * Turns stored rows into the three-step progress the wizard renders. A PDF in the front slot
 * answers the whole NIDA step on its own, because that is how a two-sided card is normally
 * scanned; the back slot then reads as optional instead of missing.
 */
export function evaluateVerificationProgress(
  documents: readonly VerificationDocumentLike[],
  vendor: VerificationVendorState,
): VerificationProgress {
  const current = currentVerificationDocuments(documents);
  const front = current.nidaFront;
  // The back is only owed when the front is a single image; a PDF front is treated as the whole
  // card, which is what a scanner produces.
  const backRequired = Boolean(front) && front?.contentType !== "application/pdf";

  const slots: VerificationSlotState[] = SLOT_FIELDS.map((field) => {
    const slot = VERIFICATION_SLOTS[field];
    const document = current[field];
    const mandatory = slot.field === "nidaBack" ? backRequired : slot.required;
    return {
      field,
      slot,
      document,
      missing: mandatory && !document,
      needsAttention:
        document?.status === "RESUBMISSION_REQUIRED" || document?.status === "REJECTED",
      isDraft: document ? isDraftDocument(document, vendor) : false,
    };
  });

  const byField = new Map(slots.map((entry) => [entry.field, entry]));
  const steps = VERIFICATION_STEPS.map((step) => ({
    step,
    slots: step.fields.map((field) => byField.get(field)!).filter(Boolean),
    complete: step.fields.every((field) => !byField.get(field)!.missing),
  }));

  const missing = slots.filter((entry) => entry.missing).map((entry) => entry.field);
  const outstanding = slots.filter((entry) => entry.needsAttention).map((entry) => entry.field);

  return {
    steps,
    slots,
    missing,
    outstanding,
    canSubmit: missing.length === 0 && outstanding.length === 0,
    ready: missing.length === 0,
    completedSteps: steps.filter((entry) => entry.complete).length,
    totalSteps: steps.length,
    awaitingReview: slots.some(
      (entry) => entry.document && !entry.isDraft && entry.document.status === "PENDING",
    ),
  };
}

/** The copy a seller sees after each step, so the requirement never has to be guessed. */
export function slotRequirementLabel(slot: VerificationSlotDescriptor): string {
  if (slot.field === "nidaBack") return "studio.onboarding.recommended";
  return slot.required ? "studio.onboarding.required" : "studio.onboarding.optional";
}

// ---------------------------------------------------------------------------
// Step four as a sequence of pages.
//
// Same contract the courier registration uses: a step is finished when the rows it owns exist, so
// the address a seller should be on is derived from the database rather than from anything the
// browser remembers. `ready` is the summary's precondition because it already means what the
// wizard's Continue button checked — every mandatory capture is on file.
// ---------------------------------------------------------------------------

export function isVerificationStepComplete(
  step: VerificationFlowStep,
  progress: VerificationProgress,
): boolean {
  if (step === "summary") return progress.ready;
  return progress.steps.find((entry) => entry.step.id === step)?.complete === true;
}

/**
 * A capture page may only be opened when every earlier capture is on file. The summary additionally
 * needs all three, which is what stops someone typing `/summary` past a card they never photographed.
 */
export function canOpenVerificationStep(
  step: VerificationFlowStep,
  progress: VerificationProgress,
): boolean {
  if (step === "summary") return progress.ready;

  const index = VERIFICATION_STEPS.findIndex((entry) => entry.id === step);
  if (index <= 0) return index === 0;

  return VERIFICATION_STEPS.slice(0, index).every((entry) =>
    isVerificationStepComplete(entry.id, progress),
  );
}

/** The page step four should show: the first capture still owed, or the summary once none are. */
export function currentVerificationFlowStep(progress: VerificationProgress): VerificationFlowStep {
  for (const entry of progress.steps) {
    if (!entry.complete) return entry.step.id;
  }

  return "summary";
}

// ---------------------------------------------------------------------------
// The approval set: what an administrator is allowed to answer "yes" to.
//
// The shop-level approve used to ask for one thing — that a live row was still `PENDING` — and
// that collided with the per-capture decisions on the same screen. An administrator who ticked
// every capture "Approve", which is the careful way to read a pack, emptied the pending set and
// then found the studio unapprovable: the panel claimed the seller had uploaded nothing, and the
// action refused with "no verification documents". Four approved documents cannot be a weaker
// answer than one undecided one, so readiness is now derived from the same slot rules the wizard
// uses and shared by the action, the review panel and the queue, instead of each counting pending
// rows its own way.
// ---------------------------------------------------------------------------

/** Statuses that leave a capture usable for the shop decision: on file and not refused. */
const APPROVABLE_DOCUMENT_STATUSES: readonly DeliveryDocumentStatus[] = ["PENDING", "APPROVED"];

export type ApprovalReadinessReason =
  | /** Every mandatory slot has a live capture that has not been refused. */ "ready"
    /** No live capture at all, which is the original refusal. */
  | "no_documents"
  /** A mandatory capture was never taken. */
  | "incomplete"
  /** A mandatory capture is on file but an administrator refused it, sent it back, or it expired. */
  | "needs_attention";

/** The columns the approval set reads, which is a subset of what the review queries already select. */
export interface ApprovalDocumentLike {
  id: string;
  type: DeliveryDocumentType;
  contentType: string;
  status: DeliveryDocumentStatus;
  createdAt: Date;
}

export interface ApprovalReadiness {
  canApprove: boolean;
  reason: ApprovalReadinessReason;
  /** Mandatory slots with no live capture. */
  missing: VerificationSlotField[];
  /** Mandatory slots whose newest capture was refused, sent back or expired. */
  unusable: VerificationSlotField[];
  /** Live captures still awaiting a decision, newest row per slot. */
  awaitingDecision: ApprovalDocumentLike[];
  /** One live row per filled slot, in the order the wizard asks for them — what a panel lists. */
  onFile: ApprovalDocumentLike[];
}

/**
 * Whether this pack can be answered with an approval, and if not, what is standing in the way.
 *
 * A two-page PDF in the front slot answers the whole card here exactly as it does in the wizard, so
 * the conditional back slot never blocks an approval. Rows are taken newest-per-slot, which is what
 * stops a replaced scan from holding a decision hostage.
 */
export function evaluateApprovalReadiness(
  documents: readonly ApprovalDocumentLike[],
): ApprovalReadiness {
  const current = currentVerificationDocuments(documents);
  const front = current.nidaFront;
  const backRequired = front !== null && front.contentType !== "application/pdf";

  const missing: VerificationSlotField[] = [];
  const unusable: VerificationSlotField[] = [];
  const awaitingDecision: ApprovalDocumentLike[] = [];

  for (const field of SLOT_FIELDS) {
    const document = current[field];
    if (document?.status === "PENDING") awaitingDecision.push(document);

    const mandatory = field === "nidaBack" ? backRequired : VERIFICATION_SLOTS[field].required;
    if (!mandatory) continue;

    if (!document) missing.push(field);
    else if (!APPROVABLE_DOCUMENT_STATUSES.includes(document.status)) unusable.push(field);
  }

  const reason: ApprovalReadinessReason =
    documents.length === 0
      ? "no_documents"
      : unusable.length > 0
        ? "needs_attention"
        : missing.length > 0
          ? "incomplete"
          : "ready";

  return {
    canApprove: reason === "ready",
    reason,
    missing,
    unusable,
    awaitingDecision,
    onFile: SLOT_FIELDS.map((field) => current[field]).filter(
      (document): document is ApprovalDocumentLike => document !== null,
    ),
  };
}

// ---------------------------------------------------------------------------
// Device routing for the face capture.
//
// This decides which *interface* a seller gets, never whether an upload is trusted: the
// decision is made from what the browser can actually do (pointer type, secure context,
// presence of the camera API) rather than from a user-agent string, because a UA is both
// spoofable and wrong half the time — a tablet with a keyboard reports as a desktop, a phone
// in "desktop site" mode reports as a phone. Authorization for every write still happens in
// the route handlers, from the session actor alone.
// ---------------------------------------------------------------------------

export type SelfieRoute = "camera" | "handoff";

export interface DeviceCapabilities {
  /** Coarse pointer means a finger: phone or tablet. */
  coarsePointer: boolean;
  /** getUserMedia only exists in a secure context, so http:// on a LAN phone cannot capture. */
  secureContext: boolean;
  hasUserMedia: boolean;
}

export function selfieRouteFor(capabilities: DeviceCapabilities): SelfieRoute {
  const canCapture =
    capabilities.hasUserMedia && capabilities.secureContext && capabilities.coarsePointer;
  return canCapture ? "camera" : "handoff";
}

/**
 * A handoff link is a convenience, not a credential: it opens the same capture page on the other
 * device, which is still behind `requireActor`. That is why the token is one-time, short lived,
 * stored as a hash only, and bound to the seller who minted it — and why redeeming it never signs
 * anybody in. The lifetime itself lives with the other token lifetimes, in
 * `server/auth/account-token-crypto.ts`.
 *
 * It points at the selfie page rather than the verification entry point because that is the screen
 * that spends it. The entry point still forwards a stray `?handoff=` here for codes already
 * printed, so the address a step table owns is the only one anybody has to keep in sync.
 */
export const VERIFICATION_HANDOFF_PATH = verificationStepHref("selfie");

/**
 * The three answers a scanned link can give. Shared because the page that spends the token, the
 * component that cleans it out of the address bar, and the banner that explains the outcome all have
 * to agree on the same three words — and because a URL is allowed to carry a word, never a decision.
 */
export const VERIFICATION_HANDOFF_STATES = ["claimed", "other-account", "invalid"] as const;

export type VerificationHandoffState = (typeof VERIFICATION_HANDOFF_STATES)[number];

export function isVerificationHandoffState(value: unknown): value is VerificationHandoffState {
  return VERIFICATION_HANDOFF_STATES.some((state) => state === value);
}

export function verificationHandoffHref(origin: string, token: string): string {
  const base = origin.endsWith("/") ? origin.slice(0, -1) : origin;
  return `${base}${VERIFICATION_HANDOFF_PATH}?handoff=${token}`;
}
