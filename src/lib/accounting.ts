import {
  Prisma,
  type AccountNature,
  type DrCr,
  type PartyType,
  type VoucherType,
} from "@prisma/client";
import { fromPaise, toPaise } from "@/lib/money";
import { prisma } from "@/lib/prisma";

export type TxClient = Prisma.TransactionClient | typeof prisma;

const DEFAULT_GROUPS: Array<{ name: string; nature: AccountNature }> = [
  { name: "Cash-in-Hand", nature: "ASSET" },
  { name: "Bank Accounts", nature: "ASSET" },
  { name: "Sundry Debtors", nature: "ASSET" },
  { name: "Current Assets", nature: "ASSET" },
  { name: "Input Tax Credit", nature: "ASSET" },
  { name: "Sundry Creditors", nature: "LIABILITY" },
  { name: "Duties & Taxes", nature: "LIABILITY" },
  { name: "Current Liabilities", nature: "LIABILITY" },
  { name: "Capital Account", nature: "EQUITY" },
  { name: "Reserves & Surplus", nature: "EQUITY" },
  { name: "Sales Accounts", nature: "INCOME" },
  { name: "Direct Incomes", nature: "INCOME" },
  { name: "Indirect Incomes", nature: "INCOME" },
  { name: "Purchase Accounts", nature: "EXPENSE" },
  { name: "Direct Expenses", nature: "EXPENSE" },
  { name: "Indirect Expenses", nature: "EXPENSE" },
];

const DEFAULT_LEDGERS: Array<{
  name: string;
  code: string;
  groupName: string;
  openingType: DrCr;
}> = [
  { name: "Cash", code: "CASH", groupName: "Cash-in-Hand", openingType: "DR" },
  { name: "Primary Bank", code: "BANK", groupName: "Bank Accounts", openingType: "DR" },
  { name: "Sales Account", code: "SALES", groupName: "Sales Accounts", openingType: "CR" },
  { name: "Purchase Account", code: "PURCHASE", groupName: "Purchase Accounts", openingType: "DR" },
  { name: "CGST Output", code: "CGST_OUT", groupName: "Duties & Taxes", openingType: "CR" },
  { name: "SGST Output", code: "SGST_OUT", groupName: "Duties & Taxes", openingType: "CR" },
  { name: "IGST Output", code: "IGST_OUT", groupName: "Duties & Taxes", openingType: "CR" },
  { name: "CGST Input", code: "CGST_IN", groupName: "Input Tax Credit", openingType: "DR" },
  { name: "SGST Input", code: "SGST_IN", groupName: "Input Tax Credit", openingType: "DR" },
  { name: "IGST Input", code: "IGST_IN", groupName: "Input Tax Credit", openingType: "DR" },
  { name: "Round Off", code: "ROUND_OFF", groupName: "Indirect Expenses", openingType: "DR" },
  { name: "Owner Capital", code: "CAPITAL", groupName: "Capital Account", openingType: "CR" },
  { name: "Rent & Utilities", code: "RENT_EXPENSE", groupName: "Indirect Expenses", openingType: "DR" },
  { name: "Salary Expense", code: "SALARY_EXPENSE", groupName: "Indirect Expenses", openingType: "DR" },
  { name: "Office & Misc Expense", code: "MISC_EXPENSE", groupName: "Indirect Expenses", openingType: "DR" },
];

export async function seedCompanyChartOfAccounts(tx: TxClient, companyId: string) {
  await tx.accountGroup.createMany({
    data: DEFAULT_GROUPS.map((g) => ({
      companyId,
      name: g.name,
      nature: g.nature,
      isSystem: true,
    })),
    skipDuplicates: true,
  });

  const groups = await tx.accountGroup.findMany({
    where: { companyId },
    select: { id: true, name: true },
  });
  const groupByName = new Map(groups.map((g) => [g.name, g.id]));

  const ledgerRows = DEFAULT_LEDGERS.flatMap((l) => {
    const groupId = groupByName.get(l.groupName);
    if (!groupId) return [];
    return [
      {
        companyId,
        groupId,
        name: l.name,
        code: l.code,
        openingBalance: 0,
        openingType: l.openingType,
        isSystem: true,
      },
    ];
  });

  if (ledgerRows.length > 0) {
    await tx.ledger.createMany({
      data: ledgerRows,
      skipDuplicates: true,
    });
  }
}

export async function getSystemLedgerMap(tx: TxClient, companyId: string) {
  const ledgers = await tx.ledger.findMany({
    where: { companyId, code: { not: null } },
  });
  const map = new Map<string, string>();
  for (const l of ledgers) {
    if (l.code) map.set(l.code, l.id);
  }
  return map;
}

export async function createPartyWithLedger(
  tx: TxClient,
  params: {
    companyId: string;
    name: string;
    type: PartyType;
    phone?: string | null;
    email?: string | null;
    gstin?: string | null;
    state?: string;
    stateCode?: string;
    address?: string | null;
    creditLimit?: number;
  }
) {
  const party = await tx.party.create({
    data: {
      companyId: params.companyId,
      name: params.name.trim(),
      type: params.type,
      phone: params.phone?.trim() || null,
      email: params.email?.trim() || null,
      gstin: params.gstin?.trim().toUpperCase() || null,
      state: params.state || "Maharashtra",
      stateCode: params.stateCode || "27",
      address: params.address?.trim() || null,
      creditLimit: params.creditLimit ?? 0,
    },
  });

  const groupName = params.type === "SUPPLIER" ? "Sundry Creditors" : "Sundry Debtors";
  let group = await tx.accountGroup.findUnique({
    where: { companyId_name: { companyId: params.companyId, name: groupName } },
  });
  if (!group) {
    group = await tx.accountGroup.create({
      data: {
        companyId: params.companyId,
        name: groupName,
        nature: params.type === "SUPPLIER" ? "LIABILITY" : "ASSET",
        isSystem: true,
      },
    });
  }

  const ledger = await tx.ledger.create({
    data: {
      companyId: params.companyId,
      groupId: group.id,
      name: params.name.trim(),
      openingBalance: 0,
      openingType: params.type === "SUPPLIER" ? "CR" : "DR",
      isSystem: false,
      partyId: party.id,
    },
  });

  return { party, ledger };
}

export interface VoucherLineInput {
  ledgerId: string;
  debit: number;
  credit: number;
  description?: string | null;
}

export async function createBalancedVoucher(
  tx: TxClient,
  params: {
    companyId: string;
    voucherType: VoucherType;
    date: Date;
    narration?: string | null;
    referenceNo?: string | null;
    createdById: string;
    lines: VoucherLineInput[];
  }
) {
  const cleanLines = params.lines
    .map((l) => ({
      ledgerId: l.ledgerId,
      debitPaise: toPaise(l.debit),
      creditPaise: toPaise(l.credit),
      description: l.description?.trim() || null,
    }))
    .filter((l) => l.debitPaise > 0 || l.creditPaise > 0);

  if (cleanLines.length < 2) {
    throw new Error("A double-entry voucher requires at least 2 non-zero lines.");
  }

  let totalDebitPaise = 0;
  let totalCreditPaise = 0;

  for (const line of cleanLines) {
    if (line.debitPaise > 0 && line.creditPaise > 0) {
      throw new Error("A single voucher line cannot have both Debit and Credit amounts.");
    }
    totalDebitPaise += line.debitPaise;
    totalCreditPaise += line.creditPaise;
  }

  if (totalDebitPaise <= 0 || totalDebitPaise !== totalCreditPaise) {
    throw new Error(
      `Voucher is unbalanced: Debit ₹${fromPaise(totalDebitPaise).toFixed(2)} != Credit ₹${fromPaise(totalCreditPaise).toFixed(2)}`
    );
  }

  const company = await tx.company.update({
    where: { id: params.companyId },
    data: { nextVoucherNo: { increment: 1 } },
    select: { voucherPrefix: true, nextVoucherNo: true },
  });

  const num = company.nextVoucherNo - 1;
  const voucherNo = `${company.voucherPrefix}-${String(num).padStart(4, "0")}`;

  return tx.voucher.create({
    data: {
      companyId: params.companyId,
      voucherNo,
      voucherType: params.voucherType,
      date: params.date,
      narration: params.narration?.trim() || null,
      referenceNo: params.referenceNo?.trim() || null,
      createdById: params.createdById,
      lines: {
        create: cleanLines.map((l) => ({
          ledgerId: l.ledgerId,
          debit: fromPaise(l.debitPaise),
          credit: fromPaise(l.creditPaise),
          description: l.description,
        })),
      },
    },
    include: {
      lines: {
        include: { ledger: true },
      },
    },
  });
}

export async function logAudit(
  tx: TxClient,
  params: {
    companyId: string;
    userId: string;
    userName: string;
    action: string;
    entityType: string;
    entityId: string;
    summary: string;
    metadata?: Record<string, unknown>;
  }
) {
  return tx.auditLog.create({
    data: {
      companyId: params.companyId,
      userId: params.userId,
      userName: params.userName,
      action: params.action,
      entityType: params.entityType,
      entityId: params.entityId,
      summary: params.summary,
      metadataJson: params.metadata ? JSON.stringify(params.metadata) : null,
    },
  });
}

export interface LedgerBalanceRow {
  ledgerId: string;
  ledgerName: string;
  code: string | null;
  groupId: string;
  groupName: string;
  nature: AccountNature;
  partyId: string | null;
  openingSigned: number;
  periodDebit: number;
  periodCredit: number;
  closingSigned: number; // +ve = DR, -ve = CR
  closingDr: number;
  closingCr: number;
}

export async function computeLedgerBalances(
  companyId: string,
  options?: { fromDate?: Date; toDate?: Date }
): Promise<LedgerBalanceRow[]> {
  const ledgers = await prisma.ledger.findMany({
    where: { companyId },
    include: { group: true },
    orderBy: [{ group: { nature: "asc" } }, { name: "asc" }],
  });

  const voucherDateFilter: Prisma.DateTimeFilter | undefined =
    options?.fromDate || options?.toDate
      ? {
          ...(options.fromDate ? { gte: options.fromDate } : {}),
          ...(options.toDate ? { lte: options.toDate } : {}),
        }
      : undefined;

  const lines = await prisma.voucherLine.findMany({
    where: {
      voucher: {
        companyId,
        status: "POSTED",
        ...(voucherDateFilter ? { date: voucherDateFilter } : {}),
      },
    },
    select: {
      ledgerId: true,
      debit: true,
      credit: true,
    },
  });

  const totals = new Map<string, { drPaise: number; crPaise: number }>();
  for (const line of lines) {
    const cur = totals.get(line.ledgerId) ?? { drPaise: 0, crPaise: 0 };
    cur.drPaise += toPaise(line.debit);
    cur.crPaise += toPaise(line.credit);
    totals.set(line.ledgerId, cur);
  }

  return ledgers.map((l) => {
    const openPaise = toPaise(l.openingBalance);
    const openingSignedPaise = l.openingType === "DR" ? openPaise : -openPaise;
    const period = totals.get(l.id) ?? { drPaise: 0, crPaise: 0 };
    const closingSignedPaise = openingSignedPaise + period.drPaise - period.crPaise;

    return {
      ledgerId: l.id,
      ledgerName: l.name,
      code: l.code,
      groupId: l.groupId,
      groupName: l.group.name,
      nature: l.group.nature,
      partyId: l.partyId,
      openingSigned: fromPaise(openingSignedPaise),
      periodDebit: fromPaise(period.drPaise),
      periodCredit: fromPaise(period.crPaise),
      closingSigned: fromPaise(closingSignedPaise),
      closingDr: closingSignedPaise > 0 ? fromPaise(closingSignedPaise) : 0,
      closingCr: closingSignedPaise < 0 ? fromPaise(-closingSignedPaise) : 0,
    };
  });
}
