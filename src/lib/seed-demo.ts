import { prisma } from "@/lib/prisma";
import { hashPassword } from "@/lib/auth";
import {
  createBalancedVoucher,
  createPartyWithLedger,
  getSystemLedgerMap,
  logAudit,
  seedCompanyChartOfAccounts,
} from "@/lib/accounting";
import { calculateInvoiceLine, fromPaise, toPaise } from "@/lib/money";

export async function ensureDemoData() {
  const existingUsers = await prisma.user.count();
  if (existingUsers > 0) {
    return { seeded: false };
  }

  const passwordHash = hashPassword("demo1234");

  await prisma.$transaction(async (tx) => {
    const owner = await tx.user.create({
      data: { name: "Aarav Mehta", email: "owner@khataflow.in", passwordHash },
    });
    const accountant = await tx.user.create({
      data: { name: "Priya Sharma", email: "accountant@khataflow.in", passwordHash },
    });
    const billing = await tx.user.create({
      data: { name: "Rohan Verma", email: "billing@khataflow.in", passwordHash },
    });
    const viewer = await tx.user.create({
      data: { name: "Neha Kapoor", email: "viewer@khataflow.in", passwordHash },
    });

    const company = await tx.company.create({
      data: {
        name: "Apex Electronics & Traders",
        legalName: "Apex Electronics & Traders Pvt Ltd",
        gstin: "27AABCA1234F1Z5",
        pan: "AABCA1234F",
        state: "Maharashtra",
        stateCode: "27",
        address: "402, Trade Center, Andheri East, Mumbai - 400069",
        phone: "+91 98200 11223",
        email: "accounts@apextraders.in",
      },
    });

    await tx.membership.createMany({
      data: [
        { userId: owner.id, companyId: company.id, role: "OWNER" },
        { userId: accountant.id, companyId: company.id, role: "ACCOUNTANT" },
        { userId: billing.id, companyId: company.id, role: "BILLING_STAFF" },
        { userId: viewer.id, companyId: company.id, role: "VIEWER" },
      ],
    });

    await seedCompanyChartOfAccounts(tx, company.id);
    const sys = await getSystemLedgerMap(tx, company.id);

    // 1. Opening Capital Contribution (Owner puts ₹5,00,000 in Bank + ₹50,000 Cash)
    await createBalancedVoucher(tx, {
      companyId: company.id,
      voucherType: "JOURNAL",
      date: new Date("2026-12-01T10:00:00Z"),
      narration: "Initial business capital introduced by promoter",
      referenceNo: "CAP-001",
      createdById: owner.id,
      lines: [
        { ledgerId: sys.get("BANK")!, debit: 500000, credit: 0, description: "HDFC Current A/c deposit" },
        { ledgerId: sys.get("CASH")!, debit: 50000, credit: 0, description: "Petty cash float" },
        { ledgerId: sys.get("CAPITAL")!, debit: 0, credit: 550000, description: "Owner Capital" },
      ],
    });

    // 2. Parties (Customers & Suppliers)
    const { party: c1, ledger: c1Ledger } = await createPartyWithLedger(tx, {
      companyId: company.id,
      name: "Bharat Retail Mart",
      type: "CUSTOMER",
      phone: "9811122334",
      email: "billing@bharatmart.in",
      gstin: "27AAACB2211D1Z2",
      state: "Maharashtra",
      stateCode: "27",
      address: "MG Road, Pune",
      creditLimit: 200000,
    });

    const { party: c2, ledger: c2Ledger } = await createPartyWithLedger(tx, {
      companyId: company.id,
      name: "Deccan Tech Solutions",
      type: "CUSTOMER",
      phone: "9900112233",
      email: "ap@deccantech.in",
      gstin: "29AAACD7788K1Z9",
      state: "Karnataka",
      stateCode: "29",
      address: "Indiranagar, Bengaluru",
      creditLimit: 300000,
    });

    const { party: s1, ledger: s1Ledger } = await createPartyWithLedger(tx, {
      companyId: company.id,
      name: "Mahalaxmi Wholesale Distributors",
      type: "SUPPLIER",
      phone: "9820445566",
      email: "sales@mahalaxmiwholesale.in",
      gstin: "27AAACM9988L1Z1",
      state: "Maharashtra",
      stateCode: "27",
      address: "Lamington Road, Mumbai",
    });

    // 3. Inventory Items
    const item1 = await tx.item.create({
      data: {
        companyId: company.id,
        name: "Dell 24-inch IPS Monitor",
        sku: "MON-DELL-24",
        hsnCode: "8528",
        itemType: "GOODS",
        unit: "PCS",
        salePrice: 14500,
        purchasePrice: 11800,
        gstRate: 18,
        stockQty: 25,
        lowStockAt: 5,
      },
    });

    const item2 = await tx.item.create({
      data: {
        companyId: company.id,
        name: "Logitech MX Mechanical Keyboard",
        sku: "KEY-LOG-MX",
        hsnCode: "8471",
        itemType: "GOODS",
        unit: "PCS",
        salePrice: 9500,
        purchasePrice: 7400,
        gstRate: 18,
        stockQty: 18,
        lowStockAt: 5,
      },
    });

    const item3 = await tx.item.create({
      data: {
        companyId: company.id,
        name: "Annual IT Maintenance AMC",
        sku: "SRV-AMC-01",
        hsnCode: "9987",
        itemType: "SERVICE",
        unit: "HRS",
        salePrice: 2500,
        purchasePrice: 0,
        gstRate: 18,
        stockQty: 0,
        lowStockAt: 0,
      },
    });

    // 4. Purchase Bill from Mahalaxmi Wholesale (Intra-state)
    const purLine = calculateInvoiceLine(
      {
        itemId: item1.id,
        itemName: item1.name,
        hsnCode: item1.hsnCode,
        quantity: 10,
        unit: item1.unit,
        rate: 11800,
        gstRate: 18,
      },
      false
    );
    const purVoucher = await createBalancedVoucher(tx, {
      companyId: company.id,
      voucherType: "PURCHASE",
      date: new Date("2026-12-03T11:00:00Z"),
      narration: "Purchase Bill PUR-0001 from Mahalaxmi Wholesale Distributors",
      referenceNo: "PUR-0001",
      createdById: accountant.id,
      lines: [
        { ledgerId: sys.get("PURCHASE")!, debit: purLine.taxableAmount, credit: 0 },
        { ledgerId: sys.get("CGST_IN")!, debit: purLine.cgstAmount, credit: 0 },
        { ledgerId: sys.get("SGST_IN")!, debit: purLine.sgstAmount, credit: 0 },
        { ledgerId: s1Ledger.id, debit: 0, credit: purLine.lineTotal },
      ],
    });
    const purInv = await tx.invoice.create({
      data: {
        companyId: company.id,
        invoiceNo: "PUR-0001",
        kind: "PURCHASE",
        partyId: s1.id,
        voucherId: purVoucher.id,
        date: new Date("2026-12-03T11:00:00Z"),
        placeOfSupplyStateCode: "27",
        isInterState: false,
        subtotal: purLine.taxableAmount,
        discountTotal: 0,
        cgstTotal: purLine.cgstAmount,
        sgstTotal: purLine.sgstAmount,
        igstTotal: 0,
        roundOff: 0,
        grandTotal: purLine.lineTotal,
        paidAmount: purLine.lineTotal,
        status: "PAID",
        createdById: accountant.id,
        lines: { create: [purLine] },
      },
    });
    await tx.company.update({
      where: { id: company.id },
      data: { nextPurchaseNo: 2 },
    });

    // Payment Out for Purchase Bill
    const payOutVoucher = await createBalancedVoucher(tx, {
      companyId: company.id,
      voucherType: "PAYMENT",
      date: new Date("2026-12-04T14:00:00Z"),
      narration: "NEFT Payment for PUR-0001",
      referenceNo: "NEFT-88412",
      createdById: accountant.id,
      lines: [
        { ledgerId: s1Ledger.id, debit: purLine.lineTotal, credit: 0 },
        { ledgerId: sys.get("BANK")!, debit: 0, credit: purLine.lineTotal },
      ],
    });
    await tx.paymentAllocation.create({
      data: {
        companyId: company.id,
        invoiceId: purInv.id,
        voucherId: payOutVoucher.id,
        amount: purLine.lineTotal,
        date: new Date("2026-12-04T14:00:00Z"),
        mode: "BANK",
        reference: "NEFT-88412",
        createdById: accountant.id,
      },
    });

    // 5. Sales Invoice 1 (Intra-state CGST+SGST, Partial Payment) created by Billing Staff
    const sLine1 = calculateInvoiceLine(
      {
        itemId: item1.id,
        itemName: item1.name,
        hsnCode: item1.hsnCode,
        quantity: 6,
        unit: item1.unit,
        rate: 14500,
        gstRate: 18,
      },
      false
    );
    const sLine2 = calculateInvoiceLine(
      {
        itemId: item2.id,
        itemName: item2.name,
        hsnCode: item2.hsnCode,
        quantity: 4,
        unit: item2.unit,
        rate: 9500,
        gstRate: 18,
      },
      false
    );
    const inv1Sub = fromPaise(toPaise(sLine1.taxableAmount) + toPaise(sLine2.taxableAmount));
    const inv1Cgst = fromPaise(toPaise(sLine1.cgstAmount) + toPaise(sLine2.cgstAmount));
    const inv1Sgst = fromPaise(toPaise(sLine1.sgstAmount) + toPaise(sLine2.sgstAmount));
    const inv1Grand = fromPaise(toPaise(sLine1.lineTotal) + toPaise(sLine2.lineTotal));

    const saleVoucher1 = await createBalancedVoucher(tx, {
      companyId: company.id,
      voucherType: "SALES",
      date: new Date("2026-12-08T10:30:00Z"),
      narration: "Tax Invoice INV-0001 to Bharat Retail Mart",
      referenceNo: "INV-0001",
      createdById: billing.id,
      lines: [
        { ledgerId: c1Ledger.id, debit: inv1Grand, credit: 0 },
        { ledgerId: sys.get("SALES")!, debit: 0, credit: inv1Sub },
        { ledgerId: sys.get("CGST_OUT")!, debit: 0, credit: inv1Cgst },
        { ledgerId: sys.get("SGST_OUT")!, debit: 0, credit: inv1Sgst },
      ],
    });
    const inv1 = await tx.invoice.create({
      data: {
        companyId: company.id,
        invoiceNo: "INV-0001",
        kind: "SALE",
        partyId: c1.id,
        voucherId: saleVoucher1.id,
        date: new Date("2026-12-08T10:30:00Z"),
        dueDate: new Date("2026-12-23T10:30:00Z"),
        placeOfSupplyStateCode: "27",
        isInterState: false,
        subtotal: inv1Sub,
        discountTotal: 0,
        cgstTotal: inv1Cgst,
        sgstTotal: inv1Sgst,
        igstTotal: 0,
        roundOff: 0,
        grandTotal: inv1Grand,
        paidAmount: 100000,
        status: "PARTIAL",
        createdById: billing.id,
        lines: { create: [sLine1, sLine2] },
      },
    });
    await tx.item.update({ where: { id: item1.id }, data: { stockQty: { decrement: 6 } } });
    await tx.item.update({ where: { id: item2.id }, data: { stockQty: { decrement: 4 } } });

    const receipt1 = await createBalancedVoucher(tx, {
      companyId: company.id,
      voucherType: "RECEIPT",
      date: new Date("2026-12-09T12:00:00Z"),
      narration: "Part payment received for INV-0001 via UPI",
      referenceNo: "UPI-664321",
      createdById: billing.id,
      lines: [
        { ledgerId: sys.get("BANK")!, debit: 100000, credit: 0 },
        { ledgerId: c1Ledger.id, debit: 0, credit: 100000 },
      ],
    });
    await tx.paymentAllocation.create({
      data: {
        companyId: company.id,
        invoiceId: inv1.id,
        voucherId: receipt1.id,
        amount: 100000,
        date: new Date("2026-12-09T12:00:00Z"),
        mode: "UPI",
        reference: "UPI-664321",
        createdById: billing.id,
      },
    });

    // 6. Sales Invoice 2 (Inter-state IGST to Karnataka, Unpaid)
    const sLine3 = calculateInvoiceLine(
      {
        itemId: item3.id,
        itemName: item3.name,
        hsnCode: item3.hsnCode,
        quantity: 12,
        unit: item3.unit,
        rate: 2500,
        gstRate: 18,
      },
      true
    );
    const saleVoucher2 = await createBalancedVoucher(tx, {
      companyId: company.id,
      voucherType: "SALES",
      date: new Date("2026-12-14T15:15:00Z"),
      narration: "Tax Invoice INV-0002 to Deccan Tech Solutions (IGST)",
      referenceNo: "INV-0002",
      createdById: billing.id,
      lines: [
        { ledgerId: c2Ledger.id, debit: sLine3.lineTotal, credit: 0 },
        { ledgerId: sys.get("SALES")!, debit: 0, credit: sLine3.taxableAmount },
        { ledgerId: sys.get("IGST_OUT")!, debit: 0, credit: sLine3.igstAmount },
      ],
    });
    await tx.invoice.create({
      data: {
        companyId: company.id,
        invoiceNo: "INV-0002",
        kind: "SALE",
        partyId: c2.id,
        voucherId: saleVoucher2.id,
        date: new Date("2026-12-14T15:15:00Z"),
        dueDate: new Date("2026-12-29T15:15:00Z"),
        placeOfSupplyStateCode: "29",
        isInterState: true,
        subtotal: sLine3.taxableAmount,
        discountTotal: 0,
        cgstTotal: 0,
        sgstTotal: 0,
        igstTotal: sLine3.igstAmount,
        roundOff: 0,
        grandTotal: sLine3.lineTotal,
        paidAmount: 0,
        status: "UNPAID",
        createdById: billing.id,
        lines: { create: [sLine3] },
      },
    });
    await tx.company.update({
      where: { id: company.id },
      data: { nextInvoiceNo: 3 },
    });

    // 7. Monthly Office Rent Expense
    await createBalancedVoucher(tx, {
      companyId: company.id,
      voucherType: "EXPENSE",
      date: new Date("2026-12-10T09:30:00Z"),
      narration: "December office rent paid via Bank",
      referenceNo: "RENT-DEC",
      createdById: accountant.id,
      lines: [
        { ledgerId: sys.get("RENT_EXPENSE")!, debit: 28000, credit: 0 },
        { ledgerId: sys.get("BANK")!, debit: 0, credit: 28000 },
      ],
    });

    // 8. Audit trail entries showing multi-user activity
    await logAudit(tx, {
      companyId: company.id,
      userId: owner.id,
      userName: owner.name,
      action: "CREATE",
      entityType: "COMPANY",
      entityId: company.id,
      summary: "Created company Apex Electronics & Traders and invited 3 team members",
    });
    await logAudit(tx, {
      companyId: company.id,
      userId: accountant.id,
      userName: accountant.name,
      action: "CREATE",
      entityType: "INVOICE",
      entityId: purInv.id,
      summary: "Recorded Purchase Bill PUR-0001 and settled payment via NEFT",
    });
    await logAudit(tx, {
      companyId: company.id,
      userId: billing.id,
      userName: billing.name,
      action: "CREATE",
      entityType: "INVOICE",
      entityId: inv1.id,
      summary: "Issued Sales Invoice INV-0001 (₹1,47,500) and recorded ₹1,00,000 UPI receipt",
    });
  }, { maxWait: 15000, timeout: 30000 });

  return { seeded: true };
}
