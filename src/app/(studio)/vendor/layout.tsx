import { StudioShell } from "@/components/vendor/studio-shell";
import { getVendorForOwner } from "@/features/vendors/queries";
import { studioShopStatus } from "@/features/vendors/studio-trading-status";
import { initialsFor } from "@/lib/utils/initials";
import { getServerI18n } from "@/i18n/server";
import { getSessionActor } from "@/server/auth/session";

// The studio workspace is authenticated per request, so its shell cannot be
// prerendered. Allow the segment to block instead of forcing a static shell.
export const instant = false;

export default async function StudioLayout({ children }: { children: React.ReactNode }) {
  const actor = await getSessionActor();

  // Signed out, there is no frame to draw: the page inside decides where the seller is sent, and a
  // layout-level redirect would fire before that guard had read the request's own `?next`.
  if (!actor) {
    return <>{children}</>;
  }

  const [{ t }, vendor] = await Promise.all([getServerI18n(), getVendorForOwner(actor.id)]);
  const name = vendor?.name ?? (actor.name.trim() || t("studio.fallbackStudioName"));
  const decision = vendor ?? { status: "ONBOARDING", verificationStatus: "NOT_SUBMITTED" };

  return (
    <StudioShell
      shop={{
        name,
        slug: vendor?.slug ?? null,
        monogram: vendor?.monogram ?? initialsFor(name),
        email: actor.email,
      }}
      shopStatus={studioShopStatus(decision)}
      // The one place trading rights are read for the frame. It is derived from the same two columns the
      // server guards use, and it only decides which shortcuts to offer.
      canTrade={vendor?.status === "APPROVED" && vendor.verificationStatus === "APPROVED"}
    >
      {children}
    </StudioShell>
  );
}
