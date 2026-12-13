"use server";

import { revalidatePath } from "next/cache";

import { legalAcceptanceView } from "@/features/legal/acceptance-view";
import type { FormState } from "@/features/identity/form-state";
import { LEGAL_ACCEPTANCE_FIELD, readLegalAcceptanceTicks } from "@/features/legal/ticks";
import { isLocale } from "@/i18n/config";
import { getServerI18n } from "@/i18n/server";
import { logger } from "@/lib/logging/logger";
import { getSessionActor } from "@/server/auth/session";
import { getDatabase } from "@/server/db/client";
import {
  LegalAcceptanceConflictError,
  recordAcceptanceDecline,
  recordLegalAcceptances,
  runLegalAcceptanceTransaction,
} from "@/server/legal/acceptance";
import { AUTH_RATE_LIMITS } from "@/server/security/auth-rate-limits";
import { consumeRateLimit } from "@/server/security/rate-limit";

/**
 * The self-service acceptance surface for a signed-in account (§10 row 7): where a person who already
 * holds an account records agreement to the documents that bind their capacity, and where a newly
 * published version arrives for them to accept again.
 *
 * Everything written comes from the session and the registry. The only thing read out of `FormData` is
 * which boxes were ticked, and that is used solely as the affirmation for the set the server computed.
 * A submission that names its own document codes, versions, role or subject id is describing values the
 * server never asked for, and they are ignored rather than validated.
 */

export async function acceptLegalDocumentsAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const { t, locale } = await getServerI18n();
  const actor = await getSessionActor();

  if (!actor) {
    return { status: "error", message: t("account.settings.signInAgain") };
  }

  if (!consumeRateLimit(`legal-acceptance:${actor.id}`, AUTH_RATE_LIMITS.legalAcceptanceByUser)) {
    return { status: "error", message: t("legal.acceptRateLimited") };
  }

  const acceptance = await legalAcceptanceView(actor);
  const { role, controls } = acceptance;

  if (!role) {
    // An administrator acts for the platform rather than as a party to it, and a delivery company is a
    // counterparty whose drivers accept individually, so neither gets a control here and nobody is
    // accepted on their behalf (§14 R5).
    return { status: "error", message: t("legal.acceptUnsupportedCapacity") };
  }

  if (controls.length === 0) {
    // Nothing in the pack is published, or every current version is already on record. Either way no
    // legal act is available here, so none is pretended and no row is written.
    return {
      status: "success",
      message:
        acceptance.publishedCount === 0
          ? t("legal.acceptNothingOutstanding")
          : t("legal.acceptCurrentNote"),
    };
  }

  const ticked = readLegalAcceptanceTicks(formData);

  if (controls.some((control) => !ticked.has(control.code))) {
    // A partial set is a refusal, recorded as one so the question and the answer are not lost — and it
    // writes no evidence row, which is what keeps `a row exists ⟺ they agreed` true.
    await recordAcceptanceDecline({
      subjectReference: actor.id,
      documentCodes: controls.map((control) => control.code),
      source: "ACCOUNT_SETTINGS",
    });

    return {
      status: "error",
      message: t("legal.acceptMissingTick"),
      fieldErrors: { [LEGAL_ACCEPTANCE_FIELD]: t("legal.acceptMissingTick") },
    };
  }

  const acceptedAt = new Date();
  const storedLocale = isLocale(locale) ? locale : "en";

  try {
    const outcomes = await runLegalAcceptanceTransaction(() =>
      getDatabase().$transaction(async (transaction) =>
        recordLegalAcceptances(transaction, {
          subjectReference: actor.id,
          roleAtAcceptance: role,
          source: "ACCOUNT_SETTINGS",
          locale: storedLocale,
          acceptedAt,
          documentCodes: controls.map((control) => control.code),
        }),
      ),
    );

    revalidatePath("/account/settings");
    logger.info("legal.acceptance.recorded", {
      actorId: actor.id,
      recorded: outcomes
        .filter((outcome) => outcome.status === "recorded")
        .map((outcome) => outcome.documentCode),
      alreadyRecorded: outcomes
        .filter((outcome) => outcome.status === "alreadyRecorded")
        .map((outcome) => outcome.documentCode),
    });

    return { status: "success", message: t("legal.acceptSuccess") };
  } catch (error) {
    if (error instanceof LegalAcceptanceConflictError) {
      logger.warn("legal.acceptance.conflict", { actorId: actor.id, reason: error.reason });

      return { status: "error", message: t("legal.acceptConflict") };
    }

    logger.error("legal.acceptance.failed", { actorId: actor.id });

    return { status: "error", message: t("legal.acceptFailed") };
  }
}
