import { describe, expect, it } from "vitest";
import { commissionFor, formatRupiah, splitRevenue } from "@/lib/money";

describe("splitRevenue", () => {
  it("membagi harga layanan sesuai persen komisi", () => {
    expect(splitRevenue({ grossAmount: 120_000, servicePrice: 120_000, commissionPercent: 40 })).toEqual({ grossAmount: 120_000, staffAmount: 48_000, ownerAmount: 72_000, commissionPercent: 40 });
  });

  it("membulatkan ke rupiah terdekat dan sisanya selalu milik pemilik", () => {
    for (const [price, pct] of [[85_001, 45], [33_333, 35], [1, 50], [99_999, 33], [100_000_000, 100]] as const) {
      const split = splitRevenue({ grossAmount: price, servicePrice: price, commissionPercent: pct });
      expect(split.staffAmount + split.ownerAmount).toBe(price);
      expect(Math.abs(split.staffAmount - (price * pct) / 100)).toBeLessThanOrEqual(0.5);
    }
  });

  it("komisi dihitung dari harga layanan, bukan dari biaya tambahan", () => {
    const split = splitRevenue({ grossAmount: 125_000, servicePrice: 120_000, commissionPercent: 40 });
    expect(split.staffAmount).toBe(48_000);
    expect(split.ownerAmount).toBe(77_000);
  });

  it("menolak nominal pecahan atau persen di luar 0..100", () => {
    expect(() => splitRevenue({ grossAmount: 100.5, servicePrice: 100, commissionPercent: 40 })).toThrow();
    expect(() => splitRevenue({ grossAmount: 100, servicePrice: 200, commissionPercent: 40 })).toThrow();
    expect(() => splitRevenue({ grossAmount: 100, servicePrice: 100, commissionPercent: 101 })).toThrow();
  });

  it("persen barber mengalahkan persen layanan", () => {
    expect(commissionFor(45, 40)).toBe(45);
    expect(commissionFor(null, 40)).toBe(40);
  });

  it("menulis rupiah tanpa desimal", () => {
    expect(formatRupiah(1_250_000)).toBe("Rp 1.250.000");
  });
});
