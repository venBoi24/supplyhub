import type { VendorStatus } from "@/generated/prisma/enums";
import { safeNextPath } from "@/lib/security/safe-redirect";

export function getPostSignInDestination(
  nextPath: string | undefined,
  role: "CUSTOMER" | "VENDOR" | "ADMIN" | "COURIER" | "DELIVERY_COMPANY" | null | undefined,
  vendorStatus: VendorStatus | null | undefined,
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
    if (nextPath) {
      const safe = safeNextPath(nextPath, "/courier");
      if (safe.startsWith("/courier")) {
        return safe;
      }
    }
    return "/courier";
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

  if (nextPath) {
    return safeNextPath(nextPath, "/account");
  }

  if (vendorStatus === "REJECTED") {
    return "/vendor?appeal=1#appeal";
  }

  if (vendorStatus === "PENDING" || vendorStatus === "APPROVED") {
    return "/vendor";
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
}): string {
  const { intentRole, role, vendorStatus } = input;
  // A pending intent is only honoured for an account that has not been through the
  // application process yet; otherwise the real role decides.
  const next = input.nextPath ?? undefined;

  if (intentRole === "COURIER" && role === "CUSTOMER" && !input.hasCourierProfile) {
    return safeNextPath(next, "/courier/register");
  }

  if (intentRole === "SELLER" && role === "CUSTOMER" && !input.hasVendor) {
    return safeNextPath(next, "/vendor/apply");
  }

  return getPostSignInDestination(next, role, vendorStatus);
}
