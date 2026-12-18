/** Whole rupiah only. Anything else would mean a bug upstream, so it is refused rather than rounded away. */
function assertRupiah(value: number, name: string) {
  if (!Number.isSafeInteger(value) || value < 0) throw new RangeError(`${name} must be a whole, non-negative number of rupiah`);
}

export type Split = { grossAmount: number; staffAmount: number; ownerAmount: number; commissionPercent: number };

/**
 * The commission is a share of the service price only; retail add-ons stay with the owner. Half a rupiah rounds up,
 * like Math.round, but in integers: (price × percent + 50) ÷ 100, so no floating point is ever involved.
 * The owner gets the rest, which makes the two parts add up to the gross amount exactly, every time.
 */
export function splitRevenue({ grossAmount, servicePrice, commissionPercent }: { grossAmount: number; servicePrice: number; commissionPercent: number }): Split {
  assertRupiah(grossAmount, "grossAmount");
  assertRupiah(servicePrice, "servicePrice");
  if (!Number.isInteger(commissionPercent) || commissionPercent < 0 || commissionPercent > 100) throw new RangeError("commissionPercent must be 0 to 100");
  if (servicePrice > grossAmount) throw new RangeError("servicePrice cannot be more than grossAmount");
  const staffAmount = Number((BigInt(servicePrice) * BigInt(commissionPercent) + 50n) / 100n);
  return { grossAmount, staffAmount, ownerAmount: grossAmount - staffAmount, commissionPercent };
}

/** The staff member's own rate wins over the service's. */
export const commissionFor = (staffPercent: number | null, servicePercent: number) => staffPercent ?? servicePercent;

const idr = new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", maximumFractionDigits: 0 });
export const formatRupiah = (value: number) => idr.format(value).replace(/\u00a0/g, " ");
