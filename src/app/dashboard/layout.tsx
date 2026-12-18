import type { ReactNode } from "react";
import { logout } from "@/app/auth/actions";
import { DashboardNav } from "@/components/dashboard-nav";
import { DemoBanner } from "@/components/demo-banner";
import { Logo } from "@/components/logo";
import { QueryProvider } from "@/components/query-provider";
import { requireOrg } from "@/lib/auth";

export default async function DashboardLayout({ children }: { children: ReactNode }) {
  const { user, org } = await requireOrg();
  return (
    <>
      <header className="on-pine bg-pine text-white">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-x-6 gap-y-2 px-4 py-3 sm:px-6">
          <Logo href="/dashboard" light />
          <div className="flex min-w-0 items-center gap-4 text-sm">
            <p className="min-w-0 truncate text-[#b8d6c9]"><span className="font-semibold text-white">{org.name}</span> · {org.role === "OWNER" ? "Pemilik" : "Kasir"}</p>
            <form action={logout}><button className="font-semibold text-white underline-offset-4 hover:underline">Keluar</button></form>
          </div>
        </div>
      </header>
      <DashboardNav owner={org.role === "OWNER"} />
      {org.isDemo && <DemoBanner />}
      <main className="mx-auto max-w-7xl px-4 py-7 sm:px-6 sm:py-9" aria-label={`Dashboard ${org.name}, masuk sebagai ${user.email}`}><QueryProvider>{children}</QueryProvider></main>
    </>
  );
}
