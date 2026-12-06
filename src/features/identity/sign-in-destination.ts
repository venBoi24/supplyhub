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
