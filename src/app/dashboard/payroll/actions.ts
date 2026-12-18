"use server";

import { revalidatePath } from "next/cache";
import { attempt } from "@/lib/action";
import { markPaidOut, type payoutInput } from "@/lib/payroll";
import type { z } from "zod";

export async function payoutAction(input: z.input<typeof payoutInput>) {
  const result = await attempt("payroll.payout", (ctx) => markPaidOut(ctx, input));
  if (result.ok) revalidatePath("/dashboard", "layout");
  return result;
}
