"use client";

import { LoaderCircle, Pencil, Plus } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Dialog } from "radix-ui";
import { useState, useTransition, type ComponentProps, type ReactNode } from "react";
import { renameBusinessAction, saveBranchAction, saveProductAction, saveServiceAction, saveStaffAction } from "@/app/dashboard/settings/actions";
import type { Result } from "@/lib/action";
import type { Catalog } from "@/lib/catalog";
import { formatRupiah } from "@/lib/money";
import { cn } from "@/lib/utils";
import { Button } from "./ui/button";
import { Field, FormMessage, Input, Select, Textarea } from "./ui/field";

type Failure = Extract<Result<unknown>, { ok: false }>;
const DAYS = [["1", "Sen"], ["2", "Sel"], ["3", "Rab"], ["4", "Kam"], ["5", "Jum"], ["6", "Sab"], ["7", "Min"]] as const;
const digits = (value: string) => value.replace(/\D/g, "");
const toNumber = (value: string) => (value === "" ? Number.NaN : Number(value));

/**
 * A dialog that owns the save: it runs the action, keeps the dialog open with the errors when the server says no,
 * and refreshes the page data when it says yes.
 */
function EditDialog({ title, trigger, onSave, children, failure, setFailure }: {
  title: string;
  trigger: ReactNode;
  onSave: () => Promise<Result<unknown>>;
  children: ReactNode;
  failure: Failure | null;
  setFailure: (f: Failure | null) => void;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const save = () => start(async () => {
    const result = await onSave();
    if (result.ok) { setFailure(null); setOpen(false); router.refresh(); } else setFailure(result);
  });
  return (
    <Dialog.Root open={open} onOpenChange={(next) => { setOpen(next); if (!next) setFailure(null); }}>
      <Dialog.Trigger asChild>{trigger}</Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-ink/50" />
        <Dialog.Content className="fixed top-1/2 left-1/2 z-50 max-h-[calc(100dvh-2rem)] w-[min(32rem,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-lg bg-paper p-6">
          <Dialog.Title className="text-xl font-bold">{title}</Dialog.Title>
          <Dialog.Description className="sr-only">Isi data lalu simpan.</Dialog.Description>
          <form className="mt-5 space-y-4" noValidate onSubmit={(e) => { e.preventDefault(); if (!pending) save(); }}>
            {children}
            {failure && (!failure.fields || failure.code !== "INVALID_INPUT") && <FormMessage>{failure.message}</FormMessage>}
            <div className="flex justify-end gap-3 pt-2">
              <Dialog.Close asChild><Button type="button" variant="outline">Batal</Button></Dialog.Close>
              <Button type="submit" disabled={pending}>{pending && <LoaderCircle className="animate-spin" aria-hidden />}Simpan</Button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

// Dialog.Trigger (asChild) hands its click handler, ref and aria props to these, so they must pass them on.
const AddButton = ({ label, ...props }: ComponentProps<typeof Button> & { label: string }) => <Button size="sm" variant="outline" {...props}><Plus aria-hidden />{label}</Button>;
const EditButton = ({ label, ...props }: ComponentProps<typeof Button> & { label: string }) => <Button size="sm" variant="ghost" aria-label={label} {...props}><Pencil aria-hidden />Ubah</Button>;
const Status = ({ active }: { active: boolean }) => (
  <span className={cn("rounded-full px-2 py-0.5 text-xs font-semibold", active ? "bg-pass-soft text-pass" : "bg-mist text-muted")}>{active ? "Aktif" : "Nonaktif"}</span>
);
const Active = ({ value, onChange }: { value: boolean; onChange: (v: boolean) => void }) => (
  <label className="flex items-center gap-2 font-medium"><input type="checkbox" checked={value} onChange={(e) => onChange(e.target.checked)} className="size-4 accent-[var(--color-brand)]" />Aktif, tampil di halaman booking dan kasir</label>
);

function Section({ id, title, note, action, children }: { id: string; title: string; note?: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="rounded-lg bg-paper p-5 sm:p-6">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id={id} className="text-xl font-bold">{title}</h2>
          {note && <p className="mt-1 max-w-2xl text-sm text-muted">{note}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

function BusinessForm({ name, isDemo }: { name: string; isDemo: boolean }) {
  const router = useRouter();
  const [value, setValue] = useState(name);
  const [message, setMessage] = useState<{ tone: "error" | "success"; text: string } | null>(null);
  const [pending, start] = useTransition();
  return (
    <form className="flex flex-wrap items-end gap-3" noValidate onSubmit={(e) => {
      e.preventDefault();
      start(async () => {
        const result = await renameBusinessAction({ name: value });
        setMessage(result.ok ? { tone: "success", text: "Nama bisnis disimpan." } : { tone: "error", text: result.fields?.name ?? result.message });
        if (result.ok) router.refresh();
      });
    }}>
      <div className="min-w-64 flex-1">
        <Field id="business-name" label="Nama bisnis" {...(isDemo && { hint: "Nama bisnis demo dikunci supaya pengunjung lain tetap melihat nama yang sama." })}>
          {(p) => <Input value={value} onChange={(e) => setValue(e.target.value)} disabled={isDemo} maxLength={80} {...p} />}
        </Field>
      </div>
      <Button type="submit" variant="outline" disabled={isDemo || pending || value.trim() === name}>Simpan nama</Button>
      {message && <div className="w-full"><FormMessage tone={message.tone}>{message.text}</FormMessage></div>}
    </form>
  );
}

function BranchDialog({ branch }: { branch?: Catalog["branches"][number] }) {
  const [form, setForm] = useState({ name: branch?.name ?? "", address: branch?.address ?? "", openTime: branch?.openTime.slice(0, 5) ?? "09:00", closeTime: branch?.closeTime.slice(0, 5) ?? "21:00" });
  const [failure, setFailure] = useState<Failure | null>(null);
  const f = failure?.fields;
  return (
    <EditDialog title={branch ? `Ubah ${branch.name}` : "Tambah cabang"} trigger={branch ? <EditButton label={`Ubah cabang ${branch.name}`} /> : <AddButton label="Tambah cabang" />}
      failure={failure} setFailure={setFailure} onSave={() => saveBranchAction({ ...(branch && { id: branch.id }), ...form })}>
      <Field id="branch-name" label="Nama cabang" error={f?.name}>{(p) => <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} {...p} />}</Field>
      <Field id="branch-address" label="Alamat" error={f?.address}>{(p) => <Textarea value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} className="min-h-20" {...p} />}</Field>
      <div className="grid grid-cols-2 gap-3">
        <Field id="branch-open" label="Jam buka" error={f?.openTime}>{(p) => <Input type="time" step={1800} value={form.openTime} onChange={(e) => setForm({ ...form, openTime: e.target.value })} {...p} />}</Field>
        <Field id="branch-close" label="Jam tutup" error={f?.closeTime}>{(p) => <Input type="time" step={1800} value={form.closeTime} onChange={(e) => setForm({ ...form, closeTime: e.target.value })} {...p} />}</Field>
      </div>
      <p className="text-sm text-muted">Slot booking dibuat tiap 30 menit mulai dari jam buka.</p>
    </EditDialog>
  );
}

function ServiceDialog({ service }: { service?: Catalog["services"][number] }) {
  const [form, setForm] = useState({
    name: service?.name ?? "", description: service?.description ?? "", duration: String(service?.durationMinutes ?? 60),
    price: String(service?.priceIdr ?? ""), commission: String(service?.commissionPercent ?? 40), isActive: service?.isActive ?? true,
  });
  const [failure, setFailure] = useState<Failure | null>(null);
  const f = failure?.fields;
  return (
    <EditDialog title={service ? `Ubah ${service.name}` : "Tambah layanan"} trigger={service ? <EditButton label={`Ubah layanan ${service.name}`} /> : <AddButton label="Tambah layanan" />}
      failure={failure} setFailure={setFailure}
      onSave={() => saveServiceAction({ ...(service && { id: service.id }), name: form.name, description: form.description, durationMinutes: toNumber(form.duration), priceIdr: toNumber(form.price), commissionPercent: toNumber(form.commission), isActive: form.isActive })}>
      <Field id="service-name" label="Nama layanan" error={f?.name}>{(p) => <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} {...p} />}</Field>
      <Field id="service-description" label="Keterangan" error={f?.description}>{(p) => <Textarea value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} className="min-h-20" {...p} />}</Field>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field id="service-duration" label="Durasi" error={f?.durationMinutes}>{(p) => (
          <Select value={form.duration} onChange={(e) => setForm({ ...form, duration: e.target.value })} {...p}>
            {Array.from({ length: 16 }, (_, i) => (i + 1) * 15).map((m) => <option key={m} value={m}>{m} menit</option>)}
          </Select>
        )}</Field>
        <Field id="service-price" label="Harga (Rp)" error={f?.priceIdr}>{(p) => <Input inputMode="numeric" value={form.price} onChange={(e) => setForm({ ...form, price: digits(e.target.value) })} {...p} />}</Field>
        <Field id="service-commission" label="Komisi (%)" error={f?.commissionPercent}>{(p) => <Input inputMode="numeric" value={form.commission} onChange={(e) => setForm({ ...form, commission: digits(e.target.value) })} {...p} />}</Field>
      </div>
      <p className="text-sm text-muted">Harga baru hanya berlaku untuk booking berikutnya. Booking yang sudah dibuat tetap memakai harga lamanya.</p>
      <Active value={form.isActive} onChange={(isActive) => setForm({ ...form, isActive })} />
    </EditDialog>
  );
}

function StaffDialog({ person, branches }: { person?: Catalog["staff"][number]; branches: Catalog["branches"] }) {
  const [form, setForm] = useState({
    name: person?.name ?? "", roleTitle: person?.roleTitle ?? "Barber", branchId: person?.branchId ?? branches[0]?.id ?? "",
    commission: person?.commissionPercent == null ? "" : String(person.commissionPercent), days: person?.workingDays ?? [1, 2, 3, 4, 5, 6], isActive: person?.isActive ?? true,
  });
  const [failure, setFailure] = useState<Failure | null>(null);
  const f = failure?.fields;
  const toggleDay = (day: number) => setForm({ ...form, days: form.days.includes(day) ? form.days.filter((d) => d !== day) : [...form.days, day] });
  return (
    <EditDialog title={person ? `Ubah ${person.name}` : "Tambah barber"} trigger={person ? <EditButton label={`Ubah barber ${person.name}`} /> : <AddButton label="Tambah barber" />}
      failure={failure} setFailure={setFailure}
      onSave={() => saveStaffAction({ ...(person && { id: person.id }), name: form.name, roleTitle: form.roleTitle, branchId: form.branchId, commissionPercent: form.commission === "" ? null : toNumber(form.commission), workingDays: form.days, isActive: form.isActive })}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field id="staff-name" label="Nama" error={f?.name}>{(p) => <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} {...p} />}</Field>
        <Field id="staff-title" label="Jabatan" error={f?.roleTitle}>{(p) => <Input value={form.roleTitle} onChange={(e) => setForm({ ...form, roleTitle: e.target.value })} {...p} />}</Field>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field id="staff-branch" label="Cabang" error={f?.branchId}>{(p) => (
          <Select value={form.branchId} onChange={(e) => setForm({ ...form, branchId: e.target.value })} {...p}>
            {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </Select>
        )}</Field>
        <Field id="staff-commission" label="Komisi khusus (%)" hint="Kosongkan untuk memakai komisi tiap layanan." error={f?.commissionPercent}>{(p) => <Input inputMode="numeric" value={form.commission} onChange={(e) => setForm({ ...form, commission: digits(e.target.value) })} {...p} />}</Field>
      </div>
      <fieldset>
        <legend className="font-medium">Hari kerja</legend>
        <div className="mt-2 flex flex-wrap gap-2">
          {DAYS.map(([value, label]) => {
            const day = Number(value);
            return (
              <label key={value} className="relative cursor-pointer rounded-md border px-3 py-1.5 font-medium has-checked:border-brand has-checked:bg-pass-soft has-focus-visible:outline-3 has-focus-visible:outline-ink">
                <input type="checkbox" className="sr-only" checked={form.days.includes(day)} onChange={() => toggleDay(day)} />{label}
              </label>
            );
          })}
        </div>
        {f?.workingDays && <p className="mt-1.5 text-sm font-medium text-fail">{f.workingDays}</p>}
      </fieldset>
      <Active value={form.isActive} onChange={(isActive) => setForm({ ...form, isActive })} />
    </EditDialog>
  );
}

function ProductDialog({ product }: { product?: Catalog["products"][number] }) {
  const [form, setForm] = useState({ name: product?.name ?? "", price: String(product?.priceIdr ?? ""), isActive: product?.isActive ?? true });
  const [failure, setFailure] = useState<Failure | null>(null);
  const f = failure?.fields;
  return (
    <EditDialog title={product ? `Ubah ${product.name}` : "Tambah produk"} trigger={product ? <EditButton label={`Ubah produk ${product.name}`} /> : <AddButton label="Tambah produk" />}
      failure={failure} setFailure={setFailure}
      onSave={() => saveProductAction({ ...(product && { id: product.id }), name: form.name, priceIdr: toNumber(form.price), isActive: form.isActive })}>
      <Field id="product-name" label="Nama produk" error={f?.name}>{(p) => <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} {...p} />}</Field>
      <Field id="product-price" label="Harga (Rp)" error={f?.priceIdr}>{(p) => <Input inputMode="numeric" value={form.price} onChange={(e) => setForm({ ...form, price: digits(e.target.value) })} {...p} />}</Field>
      <Active value={form.isActive} onChange={(isActive) => setForm({ ...form, isActive })} />
    </EditDialog>
  );
}

const th = "py-2 pr-4 font-medium";
const td = "py-2.5 pr-4";

export function CatalogSettings({ catalog, slug }: { catalog: Catalog; slug: string }) {
  const branchName = (id: string) => catalog.branches.find((b) => b.id === id)?.name ?? "";
  const days = (list: number[]) => (list.length === 7 ? "Setiap hari" : DAYS.filter(([d]) => list.includes(Number(d))).map(([, l]) => l).join(", "));
  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-extrabold">Pengaturan</h1>
          <p className="mt-1 max-w-2xl text-muted">Perubahan di sini langsung terlihat di halaman booking pelanggan dan di kasir.</p>
        </div>
        <Link href={`/${slug}/book`} target="_blank" className="font-semibold underline underline-offset-4">Lihat halaman booking</Link>
      </div>
      {catalog.isDemo && <p className="mt-4 rounded-md bg-wait-soft px-4 py-2.5 text-sm">Ini bisnis demo. Silakan ubah apa saja; tombol &ldquo;Kembalikan data demo&rdquo; mengembalikan semuanya.</p>}

      <div className="mt-6 space-y-6">
        <Section id="business" title="Bisnis"><BusinessForm name={catalog.name} isDemo={catalog.isDemo} /></Section>

        <Section id="branches" title="Cabang" action={<BranchDialog />}>
          <div className="relative overflow-x-auto"><table className="w-full min-w-[36rem] text-left">
            <thead className="text-sm text-muted"><tr className="border-b"><th scope="col" className={th}>Nama</th><th scope="col" className={th}>Alamat</th><th scope="col" className={th}>Jam buka</th><th scope="col" className="py-2"><span className="sr-only">Aksi</span></th></tr></thead>
            <tbody className="divide-y">
              {catalog.branches.map((b) => (
                <tr key={b.id}><td className={cn(td, "font-semibold")}>{b.name}</td><td className={cn(td, "text-muted")}>{b.address || "–"}</td><td className={cn(td, "tabular-nums")}>{b.openTime.slice(0, 5).replace(":", ".")}–{b.closeTime.slice(0, 5).replace(":", ".")}</td><td className="py-2.5 text-right"><BranchDialog branch={b} /></td></tr>
              ))}
            </tbody>
          </table></div>
        </Section>

        <Section id="services" title="Layanan" note="Komisi barber dihitung dari harga layanan dengan persen ini, kecuali barber punya komisi khusus." action={<ServiceDialog />}>
          <div className="relative overflow-x-auto"><table className="w-full min-w-[40rem] text-left">
            <thead className="text-sm text-muted"><tr className="border-b"><th scope="col" className={th}>Layanan</th><th scope="col" className={th}>Durasi</th><th scope="col" className={th}>Harga</th><th scope="col" className={th}>Komisi</th><th scope="col" className={th}>Status</th><th scope="col" className="py-2"><span className="sr-only">Aksi</span></th></tr></thead>
            <tbody className="divide-y">
              {catalog.services.map((s) => (
                <tr key={s.id}><td className={cn(td, "font-semibold")}>{s.name}</td><td className={td}>{s.durationMinutes} menit</td><td className={cn(td, "money")}>{formatRupiah(s.priceIdr)}</td><td className={td}>{s.commissionPercent}%</td><td className={td}><Status active={s.isActive} /></td><td className="py-2.5 text-right"><ServiceDialog service={s} /></td></tr>
              ))}
            </tbody>
          </table></div>
        </Section>

        <Section id="staff" title="Barber" note="Barber yang masih punya booking mendatang tidak bisa dinonaktifkan atau dipindah cabang sampai booking itu selesai." action={catalog.branches.length ? <StaffDialog branches={catalog.branches} /> : undefined}>
          <div className="relative overflow-x-auto"><table className="w-full min-w-[44rem] text-left">
            <thead className="text-sm text-muted"><tr className="border-b"><th scope="col" className={th}>Nama</th><th scope="col" className={th}>Cabang</th><th scope="col" className={th}>Komisi</th><th scope="col" className={th}>Hari kerja</th><th scope="col" className={th}>Status</th><th scope="col" className="py-2"><span className="sr-only">Aksi</span></th></tr></thead>
            <tbody className="divide-y">
              {catalog.staff.map((s) => (
                <tr key={s.id}><td className={td}><span className="font-semibold">{s.name}</span><span className="block text-sm text-muted">{s.roleTitle}</span></td><td className={td}>{branchName(s.branchId)}</td><td className={td}>{s.commissionPercent == null ? <span className="text-muted">Ikut layanan</span> : `${s.commissionPercent}%`}</td><td className={cn(td, "text-sm")}>{days(s.workingDays)}</td><td className={td}><Status active={s.isActive} /></td><td className="py-2.5 text-right"><StaffDialog person={s} branches={catalog.branches} /></td></tr>
              ))}
            </tbody>
          </table></div>
        </Section>

        <Section id="products" title="Produk" note="Dijual di kasir bersama layanan. Hasil penjualan produk seluruhnya untuk pemilik." action={<ProductDialog />}>
          <div className="relative overflow-x-auto"><table className="w-full min-w-[30rem] text-left">
            <thead className="text-sm text-muted"><tr className="border-b"><th scope="col" className={th}>Produk</th><th scope="col" className={th}>Harga</th><th scope="col" className={th}>Status</th><th scope="col" className="py-2"><span className="sr-only">Aksi</span></th></tr></thead>
            <tbody className="divide-y">
              {catalog.products.length ? catalog.products.map((p) => (
                <tr key={p.id}><td className={cn(td, "font-semibold")}>{p.name}</td><td className={cn(td, "money")}>{formatRupiah(p.priceIdr)}</td><td className={td}><Status active={p.isActive} /></td><td className="py-2.5 text-right"><ProductDialog product={p} /></td></tr>
              )) : <tr><td colSpan={4} className="py-3 text-muted">Belum ada produk.</td></tr>}
            </tbody>
          </table></div>
        </Section>
      </div>
    </>
  );
}
