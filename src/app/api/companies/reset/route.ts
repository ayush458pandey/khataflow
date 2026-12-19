import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireCompanyContext } from "@/lib/auth";
import { logAudit } from "@/lib/accounting";
import { handleApiError } from "@/lib/api-response";

const DEMO_STAFF_EMAILS = [
  "accountant@khataflow.in",
  "billing@khataflow.in",
  "viewer@khataflow.in",
];

export async function POST(req: Request) {
  try {
    const { user, company } = await requireCompanyContext("COMPANY_SETTINGS");
    const body = (await req.json().catch(() => ({}))) as {
      confirmText?: string;
      removeDemoStaff?: boolean;
    };

    if (body.confirmText !== "RESET") {
      return NextResponse.json(
        { error: 'Please type "RESET" to confirm deleting all transactions, parties, and items.' },
        { status: 400 }
      );
    }

    await prisma.$transaction(
      async (tx) => {
        await tx.paymentAllocation.deleteMany({ where: { companyId: company.id } });
        await tx.invoice.deleteMany({ where: { companyId: company.id } });
        await tx.voucher.deleteMany({ where: { companyId: company.id } });
        await tx.ledger.deleteMany({ where: { companyId: company.id, isSystem: false } });
        await tx.ledger.updateMany({
          where: { companyId: company.id, isSystem: true },
          data: { openingBalance: 0 },
        });
        await tx.party.deleteMany({ where: { companyId: company.id } });
        await tx.item.deleteMany({ where: { companyId: company.id } });
        await tx.auditLog.deleteMany({ where: { companyId: company.id } });

        await tx.company.update({
          where: { id: company.id },
          data: {
            nextInvoiceNo: 1,
            nextPurchaseNo: 1,
            nextVoucherNo: 1,
          },
        });

        if (body.removeDemoStaff !== false) {
          const demoUsers = await tx.user.findMany({
            where: {
              email: { in: DEMO_STAFF_EMAILS },
              id: { not: user.id },
            },
            select: { id: true },
          });
          const demoIds = demoUsers.map((u) => u.id);
          if (demoIds.length > 0) {
            await tx.membership.deleteMany({
              where: { companyId: company.id, userId: { in: demoIds } },
            });
            for (const demoId of demoIds) {
              const remaining = await tx.membership.count({ where: { userId: demoId } });
              if (remaining === 0) {
                await tx.user.delete({ where: { id: demoId } });
              }
            }
          }
        }

        await logAudit(tx, {
          companyId: company.id,
          userId: user.id,
          userName: user.name,
          action: "DELETE",
          entityType: "COMPANY",
          entityId: company.id,
          summary: "Cleared all pre-uploaded/demo invoices, vouchers, parties, and items",
        });
      },
      { maxWait: 15000, timeout: 30000 }
    );

    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}
