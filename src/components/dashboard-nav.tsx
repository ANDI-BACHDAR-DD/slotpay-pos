"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

export function DashboardNav({ owner }: { owner: boolean }) {
  const path = usePathname();
  const items = [["/dashboard", "Ringkasan"], ["/dashboard/pos", "Kasir"], ...(owner ? [["/dashboard/payroll", "Komisi"], ["/dashboard/settings", "Pengaturan"]] : [])] as const;
  return (
    <nav aria-label="Dashboard" className="border-b bg-paper">
      <div className="mx-auto flex max-w-7xl gap-1 px-2 sm:px-4">
        {items.map(([href, label]) => {
          const active = href === "/dashboard" ? path === href : path.startsWith(href);
          return <Link key={href} href={href} aria-current={active ? "page" : undefined} className={cn("border-b-[3px] border-transparent px-3 py-3 font-semibold text-muted hover:text-ink", active && "border-brand text-ink")}>{label}</Link>;
        })}
      </div>
    </nav>
  );
}
