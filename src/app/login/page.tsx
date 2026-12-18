import type { Metadata } from "next";
import Link from "next/link";
import { AuthCard } from "@/components/auth-card";
import { DemoButton, GoogleButton, LoginForm } from "@/components/auth-forms";
import { FormMessage } from "@/components/ui/field";

export const metadata: Metadata = { title: "Masuk" };

const errors: Record<string, string> = {
  demo: "Demo sedang tidak tersedia. Coba lagi beberapa menit lagi.",
  busy: "Demo dibuka terlalu sering dari jaringan ini. Coba lagi satu jam lagi.",
  google: "Masuk dengan Google gagal. Coba lagi atau pakai email.",
  link: "Tautan ini sudah dipakai atau kedaluwarsa. Silakan masuk atau daftar ulang.",
  account: "Akun ini belum terhubung dengan bisnis mana pun. Coba masuk lagi, atau daftar dengan email lain.",
};

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const { error, next } = await searchParams;
  return (
    <AuthCard title="Masuk">
      {typeof error === "string" && <FormMessage>{errors[error]}</FormMessage>}
      <div className="space-y-2">
        <DemoButton className="w-full" />
        <p className="text-sm text-muted">Masuk sebagai pemilik Klasik Cut & Grooming: 2 cabang, 4 barber, jadwal, transaksi, dan komisi yang belum dibayar.</p>
      </div>
      <hr />
      <GoogleButton />
      <LoginForm next={typeof next === "string" ? next : undefined} />
      <p className="text-muted">Belum punya akun? <Link href="/signup" className="font-medium underline underline-offset-4">Daftar</Link></p>
    </AuthCard>
  );
}
