"use client";

import { Menu } from "lucide-react";
import { useState } from "react";

import {
  ADMIN_NAV_GLASS,
  ADMIN_NAV_GLASS_HIGHLIGHT,
  AdminNavLinks,
} from "@/components/admin/admin-sidebar";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { useI18n } from "@/i18n/client";
import { cn } from "@/lib/utils/cn";

/**
 * The one glass sheet the mobile navigation opens, shared verbatim by both entry points — the menu
 * trigger in the floating top bar and the More cell in the floating bottom bar — so the two can never
 * show different lists or drift apart visually.
 *
 * The same floating glass object as the desktop rail, inset from every screen edge so all four corners
 * show, and capped to the viewport width so it never overflows or clips on a phone. The panel itself
 * never scrolls: the list scrolls inside it, so the close control and the rounded frame stay put on a
 * short screen.
 */
export function AdminNavDrawer({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useI18n();

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        className={cn(
          "admin-nav-sheet inset-y-3 left-3 w-[min(20rem,calc(100vw-1.5rem))] overflow-hidden p-4",
          ADMIN_NAV_GLASS,
        )}
      >
        <span aria-hidden="true" className={ADMIN_NAV_GLASS_HIGHLIGHT} />
        <SheetTitle className="sr-only">{t("admin.nav")}</SheetTitle>
        <SheetDescription className="sr-only">{t("admin.navDescription")}</SheetDescription>
        {/* pt-9 clears the close control the primitive pins to the panel corner, so the first
            destination is never under its tap target. */}
        <div className="min-h-0 flex-1 scrollbar-thin overflow-y-auto pt-9">
          <AdminNavLinks onNavigate={() => onOpenChange(false)} />
        </div>
      </SheetContent>
    </Sheet>
  );
}

/** The menu trigger that opens it, from the mobile top bar. Never rendered at desktop widths. */
export function AdminTopNav() {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);

  return (
    <>
      <Button
        variant="ghost"
        size="icon"
        className="shrink-0 text-muted-foreground hover:bg-surface-muted hover:text-foreground lg:hidden"
        aria-label={t("nav.openMenu")}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(true)}
      >
        <Menu className="size-5" aria-hidden="true" />
      </Button>
      <AdminNavDrawer open={open} onOpenChange={setOpen} />
    </>
  );
}
