import { Skeleton } from "@/components/ui/skeleton";
import { getServerI18n } from "@/i18n/server";

/**
 * Segment-level fallback for the whole studio. Every seller page streams its own richer skeleton,
 * so this only shows while the layout's session and vendor queries resolve — without it, tapping a
 * tab below `lg` leaves the content column blank with no sign the app heard the click.
 */
export default async function StudioLoading() {
  const { t } = await getServerI18n();

  return (
    <div role="status" aria-label={t("studio.loadingWorkspace")}>
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <Skeleton className="h-7 w-40 max-w-full" />
          <Skeleton className="mt-2 h-3.5 w-64 max-w-full" />
        </div>
        <Skeleton className="h-8 w-24 rounded-md" />
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, index) => (
          <Skeleton key={index} className="h-24 w-full rounded-xl" />
        ))}
      </div>
      <Skeleton className="mt-3 h-64 w-full max-w-3xl rounded-xl" />
      <span className="sr-only">{t("common.loading")}</span>
    </div>
  );
}
