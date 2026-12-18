import Link from "next/link";
import type { ReactNode } from "react";
import { QueryProvider } from "@/components/query-provider";

export default function BookLayout({ children }: { children: ReactNode }) {
  return (
    <QueryProvider>
      <div className="flex min-h-dvh flex-col">
        <div className="flex-1">{children}</div>
        <footer className="border-t bg-paper">
          <p className="mx-auto max-w-5xl px-4 py-5 text-sm text-muted sm:px-6">Booking dan pembayaran lewat <Link href="/" className="font-semibold text-ink underline-offset-4 hover:underline">SlotPay</Link></p>
        </footer>
      </div>
    </QueryProvider>
  );
}
