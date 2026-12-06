"use client";

import { LogOut, Store, UserRound } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useI18n } from "@/i18n/client";

import Link from "next/link";

export function StudioAccountMenu({
  name,
  slug,
  signOutAction,
}: {
  name: string;
  slug: string | null;
  signOutAction: () => Promise<void> | void;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);

  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          aria-label={t("account.menu")}
          className="gap-1.5 text-muted-foreground hover:text-foreground"
        >
          <UserRound className="size-4" aria-hidden="true" />
          <span className="hidden sm:inline">{t("account.menu")}</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuLabel>
          <p className="truncate font-medium text-foreground">{name}</p>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link href="/vendor/settings" className="flex w-full items-center gap-2">
            <UserRound className="size-4" aria-hidden="true" />
            {t("account.myAccount")}
          </Link>
        </DropdownMenuItem>
        {slug ? (
          <DropdownMenuItem asChild>
            <Link href={`/vendors/${slug}`} className="flex w-full items-center gap-2">
              <Store className="size-4" aria-hidden="true" />
              {t("studio.viewStorefront")}
            </Link>
          </DropdownMenuItem>
        ) : null}
        <DropdownMenuSeparator />
        <form action={signOutAction}>
          <DropdownMenuItem asChild>
            <button type="submit" className="text-destructive flex w-full items-center gap-2">
              <LogOut className="size-4" aria-hidden="true" />
              {t("account.signOut")}
            </button>
          </DropdownMenuItem>
        </form>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
