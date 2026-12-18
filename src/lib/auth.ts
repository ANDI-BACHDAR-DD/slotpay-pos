import "server-only";
import { and, eq, sql } from "drizzle-orm";
import { redirect } from "next/navigation";
import { cache } from "react";
import { asServer, asUser } from "./db/client";
import { members, organizations } from "./db/schema";
import { AppError } from "./errors";
import { supabaseForUser } from "./supabase/server";

export type User = { id: string; email: string; name: string; business: string; isDemo: boolean };

/** Checks the token's signature. Reading the session cookie alone would trust whatever the browser sent. */
export const currentUser = cache(async (): Promise<User | null> => {
  const { data } = await (await supabaseForUser()).auth.getClaims();
  if (!data) return null;
  const { sub, email, user_metadata: meta, app_metadata: app } = data.claims as { sub: string; email?: string; user_metadata?: Record<string, unknown>; app_metadata?: Record<string, unknown> };
  const text = (value: unknown) => (typeof value === "string" ? value : "");
  return { id: sub, email: email ?? "", name: text(meta?.full_name) || text(meta?.name), business: text(meta?.business_name), isDemo: app?.demo === true };
});

/** For API routes, which answer with a status instead of sending the browser to the login page. */
export async function requireUserId(): Promise<string> {
  const user = await currentUser();
  if (!user) throw new AppError(401, "SIGNED_OUT", "Sesi berakhir. Silakan masuk lagi.");
  return user.id;
}

/** Makes the profile, and for a new owner the business and its first branch. Returns the business id. */
export const ensureAccount = (user: User) =>
  asServer(async (tx) => (await tx.execute<{ id: string | null }>(sql`select slotpay_private.ensure_account(${user.id}, ${user.email}, ${user.name}, ${user.business}) as id`))[0]?.id ?? null);

const loadMembership = (userId: string) =>
  asUser(userId, async (tx) => (await tx.select({ id: organizations.id, name: organizations.name, slug: organizations.slug, isDemo: organizations.isDemo, role: members.role, branchId: members.branchId })
    .from(members).innerJoin(organizations, eq(organizations.id, members.organizationId)).where(and(eq(members.userId, userId))).orderBy(members.createdAt).limit(1))[0]);

/** The signed-in person and the business they work in. Every dashboard page and action starts here. */
export const requireOrg = cache(async () => {
  const user = await currentUser();
  if (!user) redirect("/login");
  let org = await loadMembership(user.id);
  if (!org && (await ensureAccount(user))) org = await loadMembership(user.id);
  if (!org) redirect("/login?error=account");
  return { user, org };
});
