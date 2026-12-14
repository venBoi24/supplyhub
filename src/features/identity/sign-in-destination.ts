import type { CourierLifecycle } from "@/features/delivery/courier-status";
import type { VendorStatus } from "@/generated/prisma/enums";
import { safeNextPath } from "@/lib/security/safe-redirect";

function pathnameOf(path: string): string {
  const boundary = path.search(/[?#]/);
  return boundary === -1 ? path : path.slice(0, boundary);
}

function isCourierWorkspacePath(path: string): boolean {
  const pathname = pathnameOf(path);
  if (pathname !== "/courier" && !pathname.startsWith("/courier/")) return false;
  if (pathname === "/courier/register" || pathname.startsWith("/courier/register/")) return false;
  if (pathname === "/courier/company" || pathname.startsWith("/courier/company/")) return false;
  return true;
}

function isCourierRegistrationPath(path: string): boolean {
  const pathname = pathnameOf(path);
  return pathname === "/courier/register" || pathname.startsWith("/courier/register/");
}

function courierDestination(
  nextPath: string | undefined,
  lifecycle: CourierLifecycle | null | undefined,
): string {
  if (!lifecycle) {
    if (nextPath) {
      const safe = safeNextPath(nextPath, "/courier");
      if (safe.startsWith("/courier")) {
        return safe;
      }
    }
    return "/courier";
  }

  if (lifecycle === "approved") {
    if (nextPath) {
      const safe = safeNextPath(nextPath, "/courier");
      if (isCourierWorkspacePath(safe)) {
        return safe;
      }
    }
    return "/courier";
  }

  if (lifecycle === "not_submitted") {
    if (nextPath) {
      const safe = safeNextPath(nextPath, "/courier/register");
      if (isCourierRegistrationPath(safe)) {
        return safe;
      }
    }
    return "/courier/register";
  }

  // Pending review, rejected/resubmission, and suspended/deactivated accounts all land on the
  // courier status screen, which renders the matching state and never the operational workspace.
  return "/courier";
}

export function getPostSignInDestination(
  nextPath: string | undefined,
  role: "CUSTOMER" | "VENDOR" | "ADMIN" | "COURIER" | "DELIVERY_COMPANY" | null | undefined,
  vendorStatus: VendorStatus | null | undefined,
  hasCourierProfile = false,
  courierLifecycle?: CourierLifecycle | null,
): string {
  if (role === "ADMIN") {
    if (nextPath) {
      const safe = safeNextPath(nextPath, "/admin");
      if (safe.startsWith("/admin")) {
        return safe;
      }
    }
    return "/admin";
  }

  if (role === "COURIER") {
    return courierDestination(nextPath, courierLifecycle);
  }

  if (role === "DELIVERY_COMPANY") {
    if (nextPath) {
      const safe = safeNextPath(nextPath, "/courier/company");
      if (safe.startsWith("/courier/company")) {
        return safe;
      }
    }
    return "/courier/company";
  }

  // An approved delivery person belongs in the courier workspace even when the role column is
  // still CUSTOMER, and even if an explicit buyer return path was requested.
  if (hasCourierProfile && courierLifecycle === "approved") {
    return courierDestination(nextPath, courierLifecycle);
  }

  if (nextPath) {
    return safeNextPath(nextPath, "/account");
  }

  if (vendorStatus === "REJECTED") {
    return "/vendor?appeal=1#appeal";
  }

  // Any application in flight belongs in the studio, whatever the user role says.
  //
  // `role` only flips to VENDOR when an administrator approves the shop (`vendors/actions.ts`),
  // so a seller mid-onboarding is still a CUSTOMER and a suspended seller may be either. Treating
  // the presence of a vendor row as the signal — instead of a status whitelist — means onboarding,
  // review, suspension and the live dashboard all arrive in the workspace, and `/vendor` dispatches
  // them from the persisted state. An explicit `next` still wins above, so a seller sent to
  // sign-in from checkout returns to checkout.
  if (vendorStatus !== null && vendorStatus !== undefined) {
    return "/vendor";
  }

  // A VENDOR role without a readable vendor row is still a seller; the studio re-derives the
  // truth from the database rather than the buyer account page guessing from the session.
  if (role === "VENDOR") {
    return "/vendor";
  }

  // Same reasoning as the seller row above: the COURIER role only lands when the application is
  // submitted, so a buyer whose courier registration is in flight belongs in `/courier`, which
  // forwards them to the step that finishes it.
  if (hasCourierProfile) {
    return courierDestination(undefined, courierLifecycle);
  }

  return "/account";
}

/**
 * Where a social sign-in lands once its emailed code has passed.
 *
 * A social account is created as CUSTOMER whatever the visitor picked, because a studio
 * and a courier profile both need an application an administrator reviews. The picked
 * role is therefore used as a hand-off: send the new seller and courier applicants to the
 * forms that actually grant those roles, and let everyone through to their own area.
 */
export function getSocialSignInDestination(input: {
  intentRole?: string | null;
  nextPath?: string | null;
  role: "CUSTOMER" | "VENDOR" | "ADMIN" | "COURIER" | "DELIVERY_COMPANY" | null | undefined;
  vendorStatus?: VendorStatus | null;
  hasVendor?: boolean;
  hasCourierProfile?: boolean;
  courierLifecycle?: CourierLifecycle | null;
}): string {
  const { intentRole, role, vendorStatus } = input;
  // A pending intent is only honoured for an account that has not been through the
  // application process yet; otherwise the real role decides.
  const next = input.nextPath ?? undefined;

  if (intentRole === "COURIER" && role === "CUSTOMER" && !input.hasCourierProfile) {
    return safeNextPath(next, "/courier/register");
  }

  if (intentRole === "SELLER" && role === "CUSTOMER" && !input.hasVendor) {
    return safeNextPath(next, "/vendor/onboarding");
  }

  return getPostSignInDestination(
    next,
    role,
    vendorStatus,
    input.hasCourierProfile,
    input.courierLifecycle,
  );
}
