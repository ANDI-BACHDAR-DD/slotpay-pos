"use server";

import { revalidatePath } from "next/cache";
import { requireOrg } from "@/lib/auth";
import { resetDemo } from "@/lib/demo/reset";
import { log } from "@/lib/log";

/** Only for the shared demo business, and only for someone signed in to it. */
export async function resetDemoBusiness(): Promise<{ error?: string }> {
  const { user, org } = await requireOrg();
  if (!org.isDemo) return { error: "Hanya data demo yang bisa dikembalikan." };
  try {
    await resetDemo({ ownerId: user.id });
  } catch (error) {
    log("error", "demo.reset_failed", { error });
    return { error: "Data demo belum bisa dikembalikan. Coba lagi sebentar lagi." };
  }
  revalidatePath("/dashboard", "layout");
  return {};
}
