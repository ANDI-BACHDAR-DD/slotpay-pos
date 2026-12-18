import Link from "next/link";
import { cn } from "@/lib/utils";

/** Four time slots in a day, one of them booked. */
export const Logo = ({ href = "/", className, light }: { href?: string; className?: string; light?: boolean }) => (
  <Link href={href} className={cn("inline-flex items-center gap-2 text-xl font-extrabold tracking-tight", light && "text-white", className)}>
    <svg viewBox="0 0 28 28" className="size-7" aria-hidden>
      <rect width="28" height="28" rx="6" fill={light ? "#ffffff" : "#0d3a2f"} />
      {[5, 10.5, 16, 21.5].map((x, i) => (
        <rect key={x} x={x} y={i === 2 ? 6 : 9} width="3.5" height={i === 2 ? 16 : 10} rx="1.75" fill={i === 2 ? "#34c27f" : light ? "#0d3a2f" : "#ffffff"} opacity={i === 2 ? 1 : 0.55} />
      ))}
    </svg>
    SlotPay
  </Link>
);
