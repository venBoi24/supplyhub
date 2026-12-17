"use client";

import { LogOut, Store, UserRound } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { SignOutMenuItem } from "@/components/auth/sign-out-menu-item";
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

export function StudioAccountMenu({ name, slug }: { name: string; slug: string | null }) {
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
        <SignOutMenuItem
          className="text-destructive"
          pendingLabel={t("account.signingOut")}
          errorLabel={t("account.signOutFailed")}
        >
          <LogOut className="size-4" aria-hidden="true" />
          {t("account.signOut")}
        </SignOutMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
