"use server";

import { revalidatePath } from "next/cache";
import { attempt } from "@/lib/action";
import { renameBusiness, saveBranch, saveProduct, saveService, saveStaff } from "@/lib/catalog";
import type { branchInput, businessInput, productInput, serviceInput, staffInput } from "@/lib/catalog";
import type { z } from "zod";

// Every page of the dashboard and the public booking page read the catalog, so all of them are refreshed.
const refresh = () => revalidatePath("/", "layout");

export async function renameBusinessAction(input: z.input<typeof businessInput>) {
  const result = await attempt("catalog.rename", (ctx) => renameBusiness(ctx, input));
  if (result.ok) refresh();
  return result;
}
export async function saveBranchAction(input: z.input<typeof branchInput>) {
  const result = await attempt("catalog.branch", (ctx) => saveBranch(ctx, input));
  if (result.ok) refresh();
  return result;
}
export async function saveServiceAction(input: z.input<typeof serviceInput>) {
  const result = await attempt("catalog.service", (ctx) => saveService(ctx, input));
  if (result.ok) refresh();
  return result;
}
export async function saveStaffAction(input: z.input<typeof staffInput>) {
  const result = await attempt("catalog.staff", (ctx) => saveStaff(ctx, input));
  if (result.ok) refresh();
  return result;
}
export async function saveProductAction(input: z.input<typeof productInput>) {
  const result = await attempt("catalog.product", (ctx) => saveProduct(ctx, input));
  if (result.ok) refresh();
  return result;
}
