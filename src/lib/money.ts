export function toPaise(value: number | string | { toString(): string } | null | undefined): number {
  if (value === null || value === undefined) return 0;
  const num = typeof value === "number" ? value : Number(value.toString());
  if (!Number.isFinite(num)) return 0;
  return Math.round(num * 100);
}

export function fromPaise(paise: number): number {
  return Math.round(paise) / 100;
}

export function round2(num: number): number {
  return Math.round((num + Number.EPSILON) * 100) / 100;
}

export function formatINR(value: number | string | { toString(): string } | null | undefined): string {
  const num = value === null || value === undefined ? 0 : typeof value === "number" ? value : Number(value.toString());
  const safe = Number.isFinite(num) ? num : 0;
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(safe);
}

export interface ComputedInvoiceLine {
  itemId?: string | null;
  itemName: string;
  hsnCode?: string | null;
  quantity: number;
  unit: string;
  rate: number;
  discountPct: number;
  taxableAmount: number;
  gstRate: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
  lineTotal: number;
}

export function calculateInvoiceLine(
  input: {
    itemId?: string | null;
    itemName: string;
    hsnCode?: string | null;
    quantity: number;
    unit?: string;
    rate: number;
    discountPct?: number;
    gstRate: number;
  },
  isInterState: boolean
): ComputedInvoiceLine {
  const qty = Math.max(0, Number(input.quantity) || 0);
  const ratePaise = toPaise(input.rate);
  const discountPct = Math.min(100, Math.max(0, Number(input.discountPct) || 0));
  const gstRate = Math.max(0, Number(input.gstRate) || 0);

  const grossPaise = Math.round(qty * ratePaise);
  const discountPaise = Math.round((grossPaise * discountPct) / 100);
  const taxablePaise = grossPaise - discountPaise;

  const totalGstPaise = Math.round((taxablePaise * gstRate) / 100);
  let cgstPaise = 0;
  let sgstPaise = 0;
  let igstPaise = 0;

  if (isInterState) {
    igstPaise = totalGstPaise;
  } else {
    cgstPaise = Math.floor(totalGstPaise / 2);
    sgstPaise = totalGstPaise - cgstPaise;
  }

  const lineTotalPaise = taxablePaise + cgstPaise + sgstPaise + igstPaise;

  return {
    itemId: input.itemId?.trim() || null,
    itemName: input.itemName.trim(),
    hsnCode: input.hsnCode?.trim() || null,
    quantity: round2(qty),
    unit: input.unit?.trim() || "PCS",
    rate: fromPaise(ratePaise),
    discountPct: round2(discountPct),
    taxableAmount: fromPaise(taxablePaise),
    gstRate: round2(gstRate),
    cgstAmount: fromPaise(cgstPaise),
    sgstAmount: fromPaise(sgstPaise),
    igstAmount: fromPaise(igstPaise),
    lineTotal: fromPaise(lineTotalPaise),
  };
}
