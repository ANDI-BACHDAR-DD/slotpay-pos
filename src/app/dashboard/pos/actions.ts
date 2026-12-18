"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { attempt } from "@/lib/action";
import { cancelPendingWalkIn, completeBooking, createWalkIn, payWalkIn, walkInStatus, type WalkInInput } from "@/lib/pos";

const id = z.uuid();

export async function completeAction(bookingId: string) {
  const result = await attempt("pos.complete", (ctx) => completeBooking(ctx, id.parse(bookingId)));
  revalidatePath("/dashboard", "layout");
  return result;
}

export async function cancelWalkInAction(bookingId: string) {
  const result = await attempt("pos.cancel", (ctx) => cancelPendingWalkIn(ctx, id.parse(bookingId)));
  revalidatePath("/dashboard", "layout");
  return result;
}

export async function walkInAction(input: WalkInInput) {
  const result = await attempt("pos.walk_in", (ctx) => createWalkIn(ctx, input));
  if (result.ok) revalidatePath("/dashboard", "layout");
  return result;
}

export async function payWalkInAction(bookingId: string) {
  return attempt("pos.pay", (ctx) => payWalkIn(ctx, id.parse(bookingId)));
}

export async function walkInStatusAction(bookingId: string) {
  return attempt("pos.status", (ctx) => walkInStatus(ctx, id.parse(bookingId)));
}
