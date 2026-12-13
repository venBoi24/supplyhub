"use client";

import { FlaskConical, type LucideIcon } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Notice } from "@/components/ui/notice";
import { useT } from "@/i18n/client";
import { cn } from "@/lib/utils/cn";

/**
 * Chrome shared by the three delivery workflow previews. A preview never talks to the server:
 * it renders mock data behind a visible demo banner, and every button only moves local state.
 */
export const PREVIEW_PANEL = "overflow-hidden rounded-xl border border-border bg-surface";

export function DemoBanner() {
  const t = useT();
  return (
    <Notice tone="warning" className="flex items-start gap-2">
      <FlaskConical className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      <span>
        <span className="font-semibold">{t("delivery.preview.bannerTitle")}</span>
        <span className="mt-0.5 block text-xs leading-5">{t("delivery.preview.bannerBody")}</span>
      </span>
    </Notice>
  );
}

export function PreviewBadge() {
  const t = useT();
  return <Badge tone="clay">{t("delivery.preview.badge")}</Badge>;
}

export function PreviewPanel({
  icon: Icon,
  title,
  action,
  id,
  children,
  className,
}: {
  icon?: LucideIcon;
  title: string;
  action?: React.ReactNode;
  id?: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section id={id} className={cn(PREVIEW_PANEL, "scroll-mt-6", className)}>
      <div className="flex items-center gap-2 border-b border-border px-4 py-3.5">
        {Icon ? (
          <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        ) : null}
        <h2 className="min-w-0 flex-1 truncate text-[0.8125rem] font-semibold">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

export function StageSwitcher({
  stages,
  value,
  onChange,
}: {
  stages: readonly { id: string; label: string }[];
  value: string;
  onChange: (id: string) => void;
}) {
  const t = useT();
  return (
    <section className={cn(PREVIEW_PANEL, "px-4 py-3")}>
      <p className="text-[0.8125rem] font-semibold">{t("delivery.preview.jumpTitle")}</p>
      <p className="mt-0.5 text-xs leading-5 text-muted-foreground">
        {t("delivery.preview.jumpHint")}
      </p>
      <div className="mt-2.5 flex flex-wrap gap-1.5">
        {stages.map((stage) => (
          <button
            key={stage.id}
            type="button"
            aria-pressed={value === stage.id}
            onClick={() => onChange(stage.id)}
            className={cn(
              "rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
              value === stage.id
                ? "border-border-strong bg-surface-muted text-foreground"
                : "border-border text-muted-foreground hover:border-border-strong hover:text-foreground",
            )}
          >
            {stage.label}
          </button>
        ))}
      </div>
    </section>
  );
}

export function DemoStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-border bg-background px-3 py-2.5">
      <p className="text-[0.6875rem] leading-4 text-muted-foreground">{label}</p>
      <p className="mt-0.5 font-display text-lg font-semibold tabular-nums">{value}</p>
    </div>
  );
}

export function DemoNote({ children }: { children: React.ReactNode }) {
  const t = useT();
  return (
    <p className="px-4 py-3 text-[0.6875rem] leading-4 text-muted-foreground">
      {t("delivery.preview.demoNote")} {children}
    </p>
  );
}
