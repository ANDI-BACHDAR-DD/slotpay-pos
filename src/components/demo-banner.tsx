"use client";

import { useState, useTransition } from "react";
import { resetDemoBusiness } from "@/app/dashboard/actions";
import { Button } from "./ui/button";
import { Confirm } from "./ui/confirm";

export function DemoBanner() {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string>();
  return (
    <div className="border-b bg-paper">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-x-6 gap-y-1 px-4 py-2 text-sm sm:px-6">
        <p>Ini bisnis demo yang dipakai bersama pengunjung lain. Semua orang dan transaksinya fiktif.</p>
        <span className="flex items-center gap-3">
          {error && <span role="alert" className="text-fail">{error}</span>}
          <Confirm
            trigger={<Button variant="link" size="inline" disabled={pending}>{pending ? "Mengembalikan data" : "Kembalikan data demo"}</Button>}
            title="Kembalikan data demo?" description="Jadwal, transaksi, dan komisi dibuat ulang mengikuti tanggal hari ini. Perubahan pengunjung lain ikut hilang." action="Kembalikan"
            onConfirm={() => start(async () => setError((await resetDemoBusiness()).error))}
          />
        </span>
      </div>
    </div>
  );
}
