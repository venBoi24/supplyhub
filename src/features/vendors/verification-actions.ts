"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { getServerI18n } from "@/i18n/server";
import type { FormState } from "@/features/identity/form-state";
import { getSessionActor } from "@/server/auth/session";
import { getDatabase } from "@/server/db/client";
import { getStorage } from "@/server/storage/object-storage";

const MAX_BYTES = 10 * 1024 * 1024;

export async function submitVerificationAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const actor = await getSessionActor();
  const { t } = await getServerI18n();
  if (!actor || actor.role !== "VENDOR" || !actor.vendor) {
    return { status: "error", message: t("admin.errors.accessRequired") };
  }

  const vendorId = actor.vendor.id;
  const database = getDatabase();
  const storage = getStorage();

  async function uploadField(field: string, prefix: string): Promise<string | null> {
    const file = formData.get(field);
    if (!(file instanceof File) || file.size === 0) return null;
    if (file.size > MAX_BYTES) throw new Error("file-too-large");
    const bytes = new Uint8Array(await file.arrayBuffer());
    const ext = file.name.split(".").pop()?.toLowerCase() || "bin";
    const key = `vendors/${vendorId}/verification/${prefix}-${Date.now()}.${ext}`;
    await storage.put(key, bytes, file.type || "application/octet-stream");
    return key;
  }

  try {
    const businessLicenceKey = await uploadField("businessLicence", "business-licence");
    const nidaKey = await uploadField("nida", "nida");
    const registrationCertKey = await uploadField("registrationCert", "registration-cert");

    await database.vendor.update({
      where: { id: vendorId },
      data: {
        ...(businessLicenceKey ? { businessLicenceKey } : {}),
        ...(nidaKey ? { nidaKey } : {}),
        ...(registrationCertKey ? { registrationCertKey } : {}),
        verificationStatus: "SUBMITTED",
      },
    });

    revalidatePath("/vendor/verification");
    revalidatePath("/vendor");
    return { status: "success", message: t("studio.verificationSubmitted") };
  } catch (error) {
    if (error instanceof Error && error.message === "file-too-large") {
      return { status: "error", message: t("studio.errors.imageTooLarge") };
    }
    return { status: "error", message: t("admin.errors.accountDeleteFailed") };
  }
}
