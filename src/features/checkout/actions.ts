"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { firstFieldErrors, submittedValues, type FormState } from "@/features/identity/form-state";
import { getServerI18n } from "@/i18n/server";
import { getServerEnv } from "@/lib/config/env";
import { logger } from "@/lib/logging/logger";
import { canCheckout } from "@/server/auth/policies";
import { getSessionActor } from "@/server/auth/session";
import { getDatabase } from "@/server/db/client";
import { AUTH_RATE_LIMITS } from "@/server/security/auth-rate-limits";
import { consumeRateLimit } from "@/server/security/rate-limit";

import { CheckoutError, placeOrder, releaseExpiredReservations } from "./service";
import { CHECKOUT_PRESERVED_FIELDS, createCheckoutAddressSchema } from "./validation";

export async function placeOrderAction(
  _previousState: FormState,
  formData: FormData,
): Promise<FormState> {
  const actor = await getSessionActor();
  const { t } = await getServerI18n();
  const values = submittedValues(formData, CHECKOUT_PRESERVED_FIELDS);

  if (!actor) {
    redirect("/sign-in?next=%2Fcheckout");
  }

  if (!canCheckout(actor)) {
    return {
      status: "error",
      message: t("checkout.errors.customerOnly"),
      values,
    };
  }

  if (!consumeRateLimit(`checkout:user:${actor.id}`, AUTH_RATE_LIMITS.checkoutByUser)) {
    return {
      status: "error",
      message: t("checkout.errors.rateLimited"),
      values,
    };
  }

  const parsed = createCheckoutAddressSchema(t).safeParse(values);

  if (!parsed.success) {
    return { status: "error", fieldErrors: firstFieldErrors(parsed.error), values };
  }

  const database = getDatabase();
  const cart = await database.cart.findUnique({
    where: { userId: actor.id },
    select: { id: true },
  });

  if (!cart) {
    return { status: "error", message: t("checkout.errors.cartEmpty"), values };
  }

  let placedOrderNumber: string;
  let vendorCount: number;

  try {
    await releaseExpiredReservations(database);

    const placed = await placeOrder(database, {
      customerId: actor.id,
      cartId: cart.id,
      address: parsed.data,
      reservationMinutes: getServerEnv().CHECKOUT_RESERVATION_MINUTES,
    });
    placedOrderNumber = placed.orderNumber;
    vendorCount = placed.vendorCount;
  } catch (error) {
    if (error instanceof CheckoutError) {
      revalidatePath("/cart");
      return {
        status: "error",
        message:
          error.details.length > 0 ? `${error.message} ${error.details.join(" ")}` : error.message,
        values,
      };
    }

    // An unexpected API or database failure must still hand the buyer's answers back instead of
    // throwing away the form, and the internal error text never reaches the client.
    logger.error("checkout.failed", {
      actorId: actor.id,
      errorName: error instanceof Error ? error.name : "unknown",
    });
    revalidatePath("/cart");
    return { status: "error", message: t("checkout.errors.failed"), values };
  }

  logger.info("checkout.completed", {
    actorId: actor.id,
    orderNumber: placedOrderNumber,
    vendorCount,
  });
  revalidatePath("/", "layout");
  redirect(`/orders/${placedOrderNumber}?placed=1`);
}
