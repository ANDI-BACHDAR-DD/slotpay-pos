import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { CatalogSettings } from "@/components/catalog-settings";
import { requireOrg } from "@/lib/auth";
import { getCatalog } from "@/lib/catalog";

export const metadata: Metadata = { title: "Pengaturan" };

export default async function SettingsPage() {
  const ctx = await requireOrg();
  if (ctx.org.role !== "OWNER") redirect("/dashboard");
  const catalog = await getCatalog(ctx);
  return <CatalogSettings catalog={catalog} slug={ctx.org.slug} />;
}
