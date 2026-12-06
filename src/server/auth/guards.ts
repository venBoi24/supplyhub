import "server-only";

import { redirect } from "next/navigation";

import { safeNextPath } from "@/lib/security/safe-redirect";

import type { Actor } from "./actor";
import { canCheckout, canPerformAdminAction, isApprovedVendor } from "./policies";
import { getPendingSignIn, getSessionActor } from "./session";
import { getDatabase } from "@/server/db/client";

export async function requireActor(nextPath = "/account"): Promise<Actor> {
  const actor = await getSessionActor();

  if (!actor) {
    // A social session that has not entered its emailed code is signed out everywhere
    // except here, where it is sent back to the step that finishes it.
    if (await getPendingSignIn()) {
      redirect("/verify-sign-in");
    }

    redirect(`/sign-in?next=${encodeURIComponent(safeNextPath(nextPath, "/account"))}`);
  }

  return actor;
}

export async function requireCustomer(nextPath = "/checkout"): Promise<Actor> {
  const actor = await requireActor(nextPath);

  if (!canCheckout(actor)) {
    redirect("/account?denied=checkout");
  }

  return actor;
}

export async function requireAdmin(): Promise<Actor> {
  const actor = await requireActor("/admin/vendors");

  if (!canPerformAdminAction(actor)) {
    redirect("/account?denied=admin");
  }

  return actor;
}

export async function requireApprovedVendor(
  nextPath = "/vendor",
): Promise<{ actor: Actor; vendorId: string }> {
  const actor = await requireActor(nextPath);

  if (actor.role === "ADMIN") {
    redirect("/admin/products");
  }

  if (!isApprovedVendor(actor) || !actor.vendor) {
    redirect("/vendor");
  }

  const verificationGatedPaths = ["/vendor/products"];
  const needsVerification = verificationGatedPaths.some((path) => nextPath.startsWith(path));

  if (needsVerification && actor.vendor.verificationStatus !== "APPROVED") {
    redirect("/vendor/verification");
  }

  return { actor, vendorId: actor.vendor.id };
}

export async function requireCourier(
  nextPath = "/courier",
): Promise<{ actor: Actor; courierId: string }> {
  const actor = await requireActor(nextPath);

  if (actor.role !== "COURIER") {
    redirect("/account?denied=courier");
  }

  const database = getDatabase();
  const courier = await database.courierProfile.findUnique({
    where: { userId: actor.id },
    select: { id: true, status: true },
  });

  if (!courier) {
    redirect("/courier/register");
  }

  return { actor, courierId: courier.id };
}

export async function requireApprovedCourier(
  nextPath = "/courier",
): Promise<{ actor: Actor; courierId: string }> {
  const { actor, courierId } = await requireCourier(nextPath);

  const database = getDatabase();
  const courier = await database.courierProfile.findUnique({
    where: { id: courierId },
    select: { status: true },
  });

  if (!courier || courier.status !== "APPROVED") {
    redirect("/courier?denied=notApproved");
  }

  if (actor.status !== "ACTIVE") {
    redirect("/courier?denied=suspended");
  }

  return { actor, courierId };
}

export async function requireDeliveryCompany(
  nextPath = "/courier/company",
): Promise<{ actor: Actor; companyId: string }> {
  const actor = await requireActor(nextPath);

  if (actor.role !== "DELIVERY_COMPANY") {
    redirect("/account?denied=company");
  }

  const database = getDatabase();
  const company = await database.deliveryCompany.findUnique({
    where: { userId: actor.id },
    select: { id: true, status: true },
  });

  if (!company) {
    redirect("/courier/company/register");
  }

  return { actor, companyId: company.id };
}

export async function requireApprovedDeliveryCompany(
  nextPath = "/courier/company",
): Promise<{ actor: Actor; companyId: string }> {
  const { actor, companyId } = await requireDeliveryCompany(nextPath);

  const database = getDatabase();
  const company = await database.deliveryCompany.findUnique({
    where: { id: companyId },
    select: { status: true },
  });

  if (!company || company.status !== "APPROVED") {
    redirect("/courier/company?denied=notApproved");
  }

  if (actor.status !== "ACTIVE") {
    redirect("/courier/company?denied=suspended");
  }

  return { actor, companyId };
}
