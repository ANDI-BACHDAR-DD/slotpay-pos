"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { payoutAction } from "@/app/dashboard/payroll/actions";
import { formatRupiah } from "@/lib/money";
import { Button } from "./ui/button";
import { Confirm } from "./ui/confirm";

export function PayoutButton({ staffId, name, amount, count, asOf }: { staffId: string; name: string; amount: number; count: number; asOf: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [message, setMessage] = useState<{ tone: "error" | "ok"; text: string }>();
  if (amount === 0) return <span className="w-28 text-right text-sm text-muted">Sudah lunas</span>;
  return (
    <span className="flex flex-col items-end gap-1">
      <Confirm
        trigger={<Button size="sm" disabled={pending}>{pending ? "Menyimpan" : "Tandai dibayar"}</Button>}
        title={`Bayar komisi ${name}?`}
        description={`${count} catatan komisi senilai ${formatRupiah(amount)} ditandai sudah dibayar dan dikelompokkan dalam satu bukti pembayaran. Tandanya tidak bisa dibatalkan.`}
        action={`Tandai ${formatRupiah(amount)} dibayar`}
        onConfirm={() => start(async () => {
          const result = await payoutAction({ staffId, asOf, expectedAmount: amount });
          setMessage(result.ok ? { tone: "ok", text: `${formatRupiah(result.data.total)} dibayar.` } : { tone: "error", text: result.message });
          router.refresh();
        })}
      />
      {message && <span role={message.tone === "error" ? "alert" : "status"} className={message.tone === "error" ? "max-w-56 text-right text-sm text-fail" : "text-sm text-pass"}>{message.text}</span>}
    </span>
  );
}
