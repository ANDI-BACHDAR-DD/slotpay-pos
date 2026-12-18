import type { Metadata } from "next";
import { AutoRefresh } from "@/components/auto-refresh";
import { PosTerminal } from "@/components/pos-terminal";
import { requireOrg } from "@/lib/auth";
import { getPosDay } from "@/lib/pos";

export const metadata: Metadata = { title: "Kasir" };

export default async function PosPage({ searchParams }: PageProps<"/dashboard/pos">) {
  const ctx = await requireOrg();
  const { branch } = await searchParams;
  const day = await getPosDay(ctx, typeof branch === "string" ? branch : undefined);
  return (
    <>
      <AutoRefresh seconds={30} />
      <PosTerminal day={day} isDemo={ctx.org.isDemo} />
    </>
  );
}
