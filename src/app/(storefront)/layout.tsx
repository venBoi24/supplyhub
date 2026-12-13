import { Suspense } from "react";

import { BottomNav } from "@/components/storefront/bottom-nav";
import { SiteFooter } from "@/components/storefront/site-footer";
import { SiteHeader } from "@/components/storefront/site-header";
import {
  BottomNavSkeleton,
  SiteFooterSkeleton,
  SiteHeaderSkeleton,
} from "@/components/storefront/skeletons";
import { SkipLink } from "@/components/storefront/skip-link";
import { ToasterProvider } from "@/components/ui/toaster";
import { WishlistProvider } from "@/features/wishlist/store";

export default function StorefrontLayout({ children }: LayoutProps<"/">) {
  return (
    <ToasterProvider>
      <WishlistProvider>
        <SkipLink />
        <div className="flex min-h-dvh flex-col">
          <Suspense fallback={<SiteHeaderSkeleton />}>
            <SiteHeader />
          </Suspense>
          {/* A buyer's address, checkout and account fields are typed on a phone, so the whole
              storefront content area carries the app-wide 16px-below-`lg` field rule. */}
          <main id="main" className="mobile-fields bottom-nav-clearance flex-1">
            {children}
          </main>
          <Suspense fallback={<SiteFooterSkeleton />}>
            <SiteFooter />
          </Suspense>
          <Suspense fallback={<BottomNavSkeleton />}>
            <BottomNav />
          </Suspense>
        </div>
      </WishlistProvider>
    </ToasterProvider>
  );
}
