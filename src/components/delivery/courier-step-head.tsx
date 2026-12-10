import { Skeleton } from "@/components/ui/skeleton";
import { getServerI18n } from "@/i18n/server";

/**
 * The heading every courier registration page shares, so one edit moves the whole flow. It is a
 * server component on purpose: the copy is translated on the server like the rest of the page, and
 * nothing here needs client state.
 */
export function CourierStepHead({
  title,
  description,
  note,
}: {
  title: string;
  description?: string;
  note?: string;
}) {
  return (
    <header className="mb-5">
      <h1 className="font-display text-2xl font-semibold tracking-[-0.03em] sm:text-[1.75rem]">
        {title}
      </h1>
      {description ? (
        <p className="mt-1 max-w-2xl text-xs leading-5 text-muted-foreground sm:text-[0.8125rem]">
          {description}
        </p>
      ) : null}
      {note ? (
        <p className="mt-2 max-w-2xl text-xs leading-5 text-muted-foreground">{note}</p>
      ) : null}
    </header>
  );
}

/** One loading shape for every step, so a slow read never shows a half-built form. */
export async function CourierStepSkeleton() {
  const { t } = await getServerI18n();

  return (
    <div role="status" aria-label={t("common.loading")}>
      <Skeleton className="h-4 w-56" />
      <Skeleton className="mt-2 h-1.5 w-full max-w-md rounded-full" />
      <Skeleton className="mt-5 h-7 w-52" />
      <Skeleton className="mt-2 h-3.5 w-72 max-w-full" />
      <Skeleton className="mt-5 h-[26rem] w-full max-w-3xl rounded-xl" />
      <span className="sr-only">{t("common.loading")}</span>
    </div>
  );
}
