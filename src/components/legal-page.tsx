import Link from "next/link";
import type { ReactNode } from "react";
import { Logo } from "@/components/logo";

export const CONTACT_URL = "https://www.linkedin.com/in/andi-bachdar-dd-62084a380";

/** Kerangka halaman kebijakan: judul, tanggal berlaku, lalu bagian-bagian teks. */
export function LegalPage({ title, updated, children }: { title: string; updated: string; children: ReactNode }) {
  return (
    <main className="mx-auto max-w-3xl px-4 py-8 sm:px-6">
      <Logo />
      <h1 className="mt-14 text-4xl font-extrabold">{title}</h1>
      <p className="mt-2 text-muted">Berlaku sejak {updated}</p>
      <div className="mt-10 space-y-8 text-lg leading-relaxed [&_h2]:text-2xl [&_h2]:font-bold [&_h2]:mb-2 [&_li]:mt-1 [&_ul]:list-disc [&_ul]:pl-6">{children}</div>
      <p className="mt-14 border-t pt-6 text-muted"><Link href="/" className="font-medium underline underline-offset-4">Ke halaman depan</Link></p>
    </main>
  );
}
