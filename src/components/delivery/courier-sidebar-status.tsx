import { getServerI18n } from "@/i18n/server";
import { cn } from "@/lib/utils/cn";
import { getCourierProfileByUser } from "@/server/delivery/queries";

const STATUS_DOT: Record<string, string> = {
  ONLINE: "bg-success",
  ON_DELIVERY: "bg-warning",
  OFFLINE: "bg-muted-foreground/60",
};

/** Read-only mirror of the stored availability shown in the workspace header, for the sidebar footer. */
export async function CourierSidebarStatus({ userId }: { userId: string }) {
  const [{ t }, profile] = await Promise.all([getServerI18n(), getCourierProfileByUser(userId)]);
  const availability = profile?.availability ?? "OFFLINE";
  const dot = STATUS_DOT[availability] ?? STATUS_DOT.OFFLINE;

  return (
    <p
      className="flex items-center gap-2 px-1 text-[0.6875rem] font-medium text-muted-foreground"
      title={t("delivery.courierApp.home.availability")}
    >
      <span aria-hidden="true" className={cn("size-2 shrink-0 rounded-full", dot)} />
      <span>{t(`delivery.statuses.availability.${availability}`)}</span>
    </p>
  );
}
