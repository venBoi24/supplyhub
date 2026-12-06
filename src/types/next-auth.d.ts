import type { DefaultSession } from "next-auth";

import type {
  UserRole,
  UserStatus,
  VendorStatus,
  VendorVerificationStatus,
} from "@/generated/prisma/enums";

declare module "next-auth" {
  interface Session {
    user: {
      id: string;
      role: UserRole;
      status: UserStatus;
      vendorId: string | null;
      vendorStatus: VendorStatus | null;
      vendorVerificationStatus: VendorVerificationStatus | null;
      /** Provider id when this session came from a social sign-in. */
      socialProvider: string | null;
      /**
       * True while a social session is waiting for its emailed code. Every server-side
       * guard treats a pending session as signed out; only /verify-sign-in may use it.
       */
      signInPending: boolean;
    } & DefaultSession["user"];
  }
}

// Auth.js augments two different JWT interfaces; both need the same claims or the
// token reads inside the callbacks lose their types.
declare module "@auth/core/jwt" {
  interface JWT {
    sessionVersion?: number;
    role?: UserRole;
    status?: UserStatus;
    vendorId?: string | null;
    vendorStatus?: VendorStatus | null;
    vendorVerificationStatus?: VendorVerificationStatus | null;
    socialProvider?: string;
    otpId?: string;
    otpVerifiedAt?: number | null;
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    sessionVersion?: number;
    role?: UserRole;
    status?: UserStatus;
    vendorId?: string | null;
    vendorStatus?: VendorStatus | null;
    vendorVerificationStatus?: VendorVerificationStatus | null;
    socialProvider?: string;
    otpId?: string;
    otpVerifiedAt?: number | null;
  }
}
