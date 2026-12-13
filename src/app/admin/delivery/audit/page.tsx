import type { Metadata } from "next";
import Link from "next/link";
import { SlidersHorizontal } from "lucide-react";
import { Suspense } from "react";

import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { requireAdmin } from "@/server/auth/guards";
import {
  DELIVERY_AUDIT_ACTIONS,
  listAdminDeliveryAudit,
  listDeliveryAuditActors,
} from "@/server/delivery/queries";
import { getServerI18n, type ServerI18n } from "@/i18n/server";

import { DeliveryNav, Empty, Section } from "../_ui/panels";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();
  return {
    title: t("delivery.admin.auditTitle"),
    description: t("delivery.admin.auditIntro"),
    robots: { index: false, follow: false },
  };
}

export default function AdminDeliveryAuditPage(props: PageProps<"/admin/delivery/audit">) {
  return (
    <Suspense fallback={<AuditSkeleton />}>
      <AuditContent searchParams={props.searchParams} />
    </Suspense>
  );
}

function firstParam(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function isDay(value: string | undefined): string | undefined {
  return value && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : undefined;
}

function auditHref(filters: Record<string, string | undefined>, page: number): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (value) search.set(key, value);
  }
  if (page > 1) search.set("page", String(page));
  const qs = search.toString();
  return qs ? `/admin/delivery/audit?${qs}` : "/admin/delivery/audit";
}

async function AuditContent({
  searchParams,
}: {
  searchParams: PageProps<"/admin/delivery/audit">["searchParams"];
}) {
  const { t, formatDate } = await getServerI18n();
  await requireAdmin();
  const params = await searchParams;
  const q = (firstParam(params.q) ?? "").trim().slice(0, 120);
  const action = DELIVERY_AUDIT_ACTIONS.find((value) => value === firstParam(params.action));
  const from = isDay(firstParam(params.from));
  const to = isDay(firstParam(params.to));
  const actors = await listDeliveryAuditActors();
  const actorId = actors.find((actor) => actor.id === firstParam(params.actor))?.id;
  const pageNumber = Number.parseInt(firstParam(params.page) ?? "", 10);
  const { events, total, page, pageCount } = await listAdminDeliveryAudit({
    q: q || undefined,
    action,
    actorId,
    from,
    to,
    page: Number.isFinite(pageNumber) && pageNumber > 0 ? pageNumber : 1,
  });
  const filterValues = { q: q || undefined, action, actor: actorId, from, to };
  const filtered = Boolean(q || action || actorId || from || to);

  return (
    <div className="px-4 py-6 sm:px-6 lg:px-8">
      <div className="min-w-0">
        <h1 className="font-display text-2xl font-semibold tracking-[-0.03em] sm:text-[1.75rem]">
          {t("delivery.admin.auditTitle")}
        </h1>
        <p className="mt-1 max-w-2xl text-xs leading-5 text-muted-foreground sm:text-[0.8125rem]">
          {t("delivery.admin.auditIntro")}
        </p>
      </div>

      <div className="mt-4">
        <DeliveryNav active="/admin/delivery/audit" t={t} />
      </div>

      <div className="mt-4">
        <Section icon={SlidersHorizontal} title={t("delivery.admin.auditCount", { count: total })}>
          <form
            method="get"
            className="flex flex-wrap items-end gap-3 border-b border-border px-4 py-3"
          >
            <Field label={t("delivery.admin.auditSearch")} htmlFor="audit-q">
              <Input
                id="audit-q"
                name="q"
                type="search"
                defaultValue={q}
                maxLength={120}
                placeholder={t("delivery.admin.auditSearchPlaceholder")}
              />
            </Field>
            <Field label={t("delivery.admin.auditEventType")} htmlFor="audit-action">
              <Select id="audit-action" name="action" defaultValue={action ?? ""}>
                <option value="">{t("delivery.admin.auditAllTypes")}</option>
                {DELIVERY_AUDIT_ACTIONS.map((value) => (
                  <option key={value} value={value}>
                    {value}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={t("delivery.admin.auditActor")} htmlFor="audit-actor">
              <Select id="audit-actor" name="actor" defaultValue={actorId ?? ""}>
                <option value="">{t("delivery.admin.auditAllActors")}</option>
                {actors.map((actor) => (
                  <option key={actor.id} value={actor.id}>
                    {actor.name || actor.email}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={t("delivery.admin.auditFrom")} htmlFor="audit-from">
              <Input id="audit-from" name="from" type="date" defaultValue={from ?? ""} />
            </Field>
            <Field label={t("delivery.admin.auditTo")} htmlFor="audit-to">
              <Input id="audit-to" name="to" type="date" defaultValue={to ?? ""} />
            </Field>
            <Button type="submit" variant="secondary" size="sm">
              {t("delivery.admin.applyFilters")}
            </Button>
            {filtered ? (
              <Link
                href="/admin/delivery/audit"
                className="inline-flex min-h-8 items-center rounded-md px-2 text-xs font-medium text-muted-foreground underline-offset-4 hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              >
                {t("delivery.admin.auditClear")}
              </Link>
            ) : null}
          </form>

          {events.length === 0 ? (
            <Empty label={t("delivery.admin.auditEmpty")} />
          ) : (
            <ul className="divide-y divide-border">
              {events.map((event) => (
                <AuditEventRow
                  key={event.id}
                  event={event}
                  t={t}
                  when={formatDate(event.createdAt, {
                    dateStyle: "medium",
                    timeStyle: "short",
                  })}
                />
              ))}
            </ul>
          )}

          {pageCount > 1 ? (
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-4 py-3">
              <p className="text-[0.6875rem] text-muted-foreground">
                {t("delivery.admin.auditPage", { page, pages: pageCount })}
              </p>
              <div className="flex items-center gap-2">
                {page > 1 ? (
                  <Link
                    href={auditHref(filterValues, page - 1)}
                    className="inline-flex min-h-8 items-center rounded-md border border-border px-3 text-xs font-medium text-muted-foreground transition-colors hover:border-border-strong hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                  >
                    {t("delivery.admin.auditPrevious")}
                  </Link>
                ) : null}
                {page < pageCount ? (
                  <Link
                    href={auditHref(filterValues, page + 1)}
                    className="inline-flex min-h-8 items-center rounded-md border border-border px-3 text-xs font-medium text-muted-foreground transition-colors hover:border-border-strong hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                  >
                    {t("delivery.admin.auditNext")}
                  </Link>
                ) : null}
              </div>
            </div>
          ) : null}
        </Section>
      </div>
    </div>
  );
}

type AuditEvent = Awaited<ReturnType<typeof listAdminDeliveryAudit>>["events"][number];

function metadataEntries(metadata: AuditEvent["metadata"]): [string, string][] {
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) return [];
  return Object.entries(metadata).map(([key, value]) => [
    key,
    typeof value === "string" ? value : (JSON.stringify(value) ?? ""),
  ]);
}

function AuditEventRow({
  event,
  t,
  when,
}: {
  event: AuditEvent;
  t: ServerI18n["t"];
  when: string;
}) {
  const details = metadataEntries(event.metadata);

  return (
    <li className="px-4 py-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-xs font-medium [overflow-wrap:anywhere]">{event.action}</p>
          <p className="mt-1 text-[0.6875rem] text-muted-foreground">
            {t("delivery.admin.auditBy")} ·{" "}
            {event.actor?.name || event.actor?.email || t("delivery.admin.auditSystem")}
          </p>
          <p className="text-[0.6875rem] text-muted-foreground">
            {t("delivery.admin.auditTarget")} · {event.targetType}
            {event.targetId ? ` · ${event.targetId}` : ""}
          </p>
        </div>
        <p className="text-[0.6875rem] text-muted-foreground">{when}</p>
      </div>

      {details.length > 0 ? (
        <details className="mt-2 rounded-xl border border-border">
          <summary className="cursor-pointer px-3 py-2 text-xs font-medium">
            {t("delivery.admin.auditDetails")}
          </summary>
          <dl className="grid gap-1.5 border-t border-border px-3 py-2 text-[0.6875rem] sm:grid-cols-2">
            {details.map(([key, value]) => (
              <div key={key} className="flex min-w-0 gap-2">
                <dt className="shrink-0 font-mono text-muted-foreground">{key}</dt>
                <dd className="min-w-0 [overflow-wrap:anywhere]">{value}</dd>
              </div>
            ))}
          </dl>
        </details>
      ) : null}
    </li>
  );
}

async function AuditSkeleton() {
  const { t } = await getServerI18n();
  return (
    <div role="status" aria-label={t("common.loading")} className="px-4 py-6 sm:px-6 lg:px-8">
      <Skeleton className="h-7 w-48" />
      <Skeleton className="mt-2 h-3.5 w-80 max-w-full" />
      <Skeleton className="mt-4 h-9 w-full max-w-2xl" />
      <Skeleton className="mt-4 h-[28rem] w-full rounded-xl" />
      <span className="sr-only">{t("common.loading")}</span>
    </div>
  );
}

export const instant = false;
