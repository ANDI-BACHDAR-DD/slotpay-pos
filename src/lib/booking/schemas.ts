import { z } from "zod";

const uuid = z.uuid("Pilihan tidak valid.");
export const date = z.string().regex(/^\d{4}-\d\d-\d\d$/, "Tanggal tidak valid.");

export const slotQuery = z.object({ branchId: uuid, serviceId: uuid, staffId: uuid, date });

/** 0812-3456-789, +62 812 3456 789 and 62812… all become +62812…, the form the database accepts. */
export function normalizePhone(value: string): string {
  const digits = value.replace(/[\s().-]/g, "");
  if (digits.startsWith("+")) return digits;
  if (digits.startsWith("62")) return `+${digits}`;
  if (digits.startsWith("0")) return `+62${digits.slice(1)}`;
  return digits;
}

export const bookingInput = z
  .object({
    branchId: uuid,
    serviceId: uuid,
    staffId: uuid,
    date,
    time: z.string().regex(/^\d\d:\d\d$/, "Jam tidak valid."),
    name: z.string().trim().min(2, "Nama minimal 2 huruf.").max(80, "Nama terlalu panjang."),
    phone: z.string().trim().max(24).transform(normalizePhone).pipe(z.union([z.literal(""), z.string().regex(/^\+?[0-9]{8,15}$/, "Nomor WhatsApp tidak valid.")])),
    email: z.union([z.literal(""), z.email("Email tidak valid.").max(254)]).default(""),
  })
  .refine((v) => v.phone !== "" || v.email !== "", { path: ["phone"], message: "Isi nomor WhatsApp atau email." });

export type BookingInput = z.input<typeof bookingInput>;
