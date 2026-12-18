import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";

const site = process.env.APP_URL ?? (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "http://localhost:3000");
const description = "Booking online, kasir, dan pembagian komisi otomatis untuk barbershop, klinik, dan studio dengan banyak cabang.";

export const metadata: Metadata = {
  metadataBase: new URL(site),
  title: { default: "SlotPay POS: booking dan kasir untuk bisnis jasa", template: "%s | SlotPay POS" },
  description,
  openGraph: { type: "website", locale: "id_ID", siteName: "SlotPay POS", description },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return <html lang="id"><body>{children}</body></html>;
}
