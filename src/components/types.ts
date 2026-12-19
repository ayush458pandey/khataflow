export type Role = "OWNER" | "ACCOUNTANT" | "BILLING_STAFF" | "VIEWER";

export interface Company {
  id: string;
  name: string;
  legalName: string | null;
  gstin: string | null;
  pan: string | null;
  state: string;
  stateCode: string;
  address: string | null;
  phone: string | null;
  email: string | null;
  currency: string;
  invoicePrefix: string;
  purchasePrefix: string;
}

export interface MembershipSummary {
  id: string;
  role: Role;
  company: Company;
}

export interface AuthSession {
  authenticated: boolean;
  setupRequired?: boolean;
  allowSignup?: boolean;
  user?: { id: string; name: string; email: string };
  activeCompany?: Company | null;
  activeRole?: Role | null;
  memberships?: MembershipSummary[];
}

export interface Party {
  id: string;
  name: string;
  type: "CUSTOMER" | "SUPPLIER" | "BOTH";
  phone: string | null;
  email: string | null;
  gstin: string | null;
  state: string;
  stateCode: string;
  address: string | null;
  creditLimit: number | string;
  balance: number;
  balanceType: "DR" | "CR";
  netSigned: number;
  ledger?: { id: string; name: string } | null;
}

export interface Item {
  id: string;
  name: string;
  sku: string | null;
  hsnCode: string | null;
  itemType: "GOODS" | "SERVICE";
  unit: string;
  salePrice: number | string;
  purchasePrice: number | string;
  gstRate: number | string;
  stockQty: number | string;
  lowStockAt: number | string;
}

export interface InvoiceLine {
  id: string;
  itemId: string | null;
  itemName: string;
  hsnCode: string | null;
  quantity: number | string;
  unit: string;
  rate: number | string;
  discountPct: number | string;
  taxableAmount: number | string;
  gstRate: number | string;
  cgstAmount: number | string;
  sgstAmount: number | string;
  igstAmount: number | string;
  lineTotal: number | string;
}

export interface Invoice {
  id: string;
  invoiceNo: string;
  kind: "SALE" | "PURCHASE";
  partyId: string;
  date: string;
  dueDate: string | null;
  placeOfSupplyStateCode: string;
  isInterState: boolean;
  subtotal: number | string;
  discountTotal: number | string;
  cgstTotal: number | string;
  sgstTotal: number | string;
  igstTotal: number | string;
  roundOff: number | string;
  grandTotal: number | string;
  paidAmount: number | string;
  status: "UNPAID" | "PARTIAL" | "PAID" | "VOID";
  notes: string | null;
  party: {
    id: string;
    name: string;
    gstin: string | null;
    stateCode: string;
    phone: string | null;
    address?: string | null;
    state?: string;
  };
  createdBy: { id: string; name: string };
  lines: InvoiceLine[];
  payments: Array<{
    id: string;
    amount: number | string;
    date: string;
    mode: string;
    reference: string | null;
    createdBy?: { name: string };
  }>;
  voucher?: {
    id: string;
    voucherNo: string;
    lines: Array<{
      id: string;
      debit: number | string;
      credit: number | string;
      ledger: { id: string; name: string };
    }>;
  } | null;
}

export interface AccountGroup {
  id: string;
  name: string;
  nature: "ASSET" | "LIABILITY" | "INCOME" | "EXPENSE" | "EQUITY";
}

export interface LedgerBalance {
  ledgerId: string;
  ledgerName: string;
  code: string | null;
  isSystem: boolean;
  groupId: string;
  groupName: string;
  nature: "ASSET" | "LIABILITY" | "INCOME" | "EXPENSE" | "EQUITY";
  partyId: string | null;
  openingBalance: number;
  openingType: "DR" | "CR";
  openingSigned: number;
  periodDebit: number;
  periodCredit: number;
  closingSigned: number;
  closingDr: number;
  closingCr: number;
}

export interface Voucher {
  id: string;
  voucherNo: string;
  voucherType: string;
  date: string;
  narration: string | null;
  referenceNo: string | null;
  status: "POSTED" | "VOID";
  invoice?: { id: string; invoiceNo: string } | null;
  createdBy: { id: string; name: string };
  lines: Array<{
    id: string;
    debit: number | string;
    credit: number | string;
    description: string | null;
    ledger: { id: string; name: string };
  }>;
}

export interface AuditLog {
  id: string;
  userName: string;
  action: string;
  entityType: string;
  summary: string;
  createdAt: string;
}

export interface TeamMember {
  id: string;
  role: Role;
  createdAt: string;
  user: { id: string; name: string; email: string; createdAt: string };
}

export interface ReportsPayload {
  restrictedFinancials: boolean;
  kpis: {
    cashAndBank: number;
    receivables: number;
    payables: number;
    totalSales: number;
    totalPurchases: number;
    netProfit?: number;
  };
  lowStock: Array<{
    id: string;
    name: string;
    stockQty: number;
    lowStockAt: number;
    unit: string;
  }>;
  recentLogs: AuditLog[];
  openInvoices: Array<{
    id: string;
    invoiceNo: string;
    kind: "SALE" | "PURCHASE";
    grandTotal: number | string;
    paidAmount: number | string;
    party: { name: string };
  }>;
  trialBalance?: {
    rows: LedgerBalance[];
    totalDebit: number;
    totalCredit: number;
    isBalanced: boolean;
  };
  profitAndLoss?: {
    income: Array<{ ledgerId: string; name: string; groupName: string; amount: number }>;
    expenses: Array<{ ledgerId: string; name: string; groupName: string; amount: number }>;
    totalIncome: number;
    totalExpenses: number;
    netProfit: number;
  };
  balanceSheet?: {
    assets: Array<{ ledgerId: string; name: string; groupName: string; amount: number }>;
    liabilitiesAndEquity: Array<{ ledgerId: string; name: string; groupName: string; amount: number }>;
    currentPeriodNetProfit: number;
    totalAssets: number;
    totalLiabilitiesAndEquity: number;
    isBalanced: boolean;
  };
  gstSummary?: {
    output: { cgst: number; sgst: number; igst: number; total: number };
    input: { cgst: number; sgst: number; igst: number; total: number };
    netPayable: number;
  };
}
