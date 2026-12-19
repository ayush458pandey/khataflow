import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionContext, requireCompanyContext, setActiveCompanyCookie } from "@/lib/auth";
import { logAudit, seedCompanyChartOfAccounts } from "@/lib/accounting";
import { getStateName } from "@/lib/states";
import { handleApiError } from "@/lib/api-response";

export async function GET() {
  try {
    const ctx = await getSessionContext();
    if (!ctx) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    return NextResponse.json({
      activeCompany: ctx.activeCompany,
      activeRole: ctx.activeRole,
      memberships: ctx.memberships,
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request) {
  try {
    const ctx = await getSessionContext();
    if (!ctx) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = (await req.json()) as {
      name?: string;
      legalName?: string;
      gstin?: string;
      pan?: string;
      stateCode?: string;
      address?: string;
      phone?: string;
      email?: string;
    };

    const name = body.name?.trim();
    if (!name) {
      return NextResponse.json({ error: "Company name is required." }, { status: 400 });
    }

    const stateCode = body.stateCode || "27";

    const company = await prisma.$transaction(async (tx) => {
      const created = await tx.company.create({
        data: {
          name,
          legalName: body.legalName?.trim() || name,
          gstin: body.gstin?.trim().toUpperCase() || null,
          pan: body.pan?.trim().toUpperCase() || null,
          stateCode,
          state: getStateName(stateCode),
          address: body.address?.trim() || null,
          phone: body.phone?.trim() || null,
          email: body.email?.trim() || null,
        },
      });

      await tx.membership.create({
        data: {
          userId: ctx.user.id,
          companyId: created.id,
          role: "OWNER",
        },
      });

      await seedCompanyChartOfAccounts(tx, created.id);
      await logAudit(tx, {
        companyId: created.id,
        userId: ctx.user.id,
        userName: ctx.user.name,
        action: "CREATE",
        entityType: "COMPANY",
        entityId: created.id,
        summary: `Created new company ${created.name}`,
      });

      return created;
    });

    await setActiveCompanyCookie(company.id);
    return NextResponse.json({ company }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(req: Request) {
  try {
    const { user, company } = await requireCompanyContext("COMPANY_SETTINGS");
    const body = (await req.json()) as {
      name?: string;
      legalName?: string;
      gstin?: string;
      pan?: string;
      stateCode?: string;
      address?: string;
      phone?: string;
      email?: string;
      invoicePrefix?: string;
      purchasePrefix?: string;
    };

    const stateCode = body.stateCode || company.stateCode;
    const updated = await prisma.$transaction(async (tx) => {
      const next = await tx.company.update({
        where: { id: company.id },
        data: {
          name: body.name?.trim() || company.name,
          legalName: body.legalName?.trim() ?? company.legalName,
          gstin: body.gstin !== undefined ? body.gstin.trim().toUpperCase() || null : company.gstin,
          pan: body.pan !== undefined ? body.pan.trim().toUpperCase() || null : company.pan,
          stateCode,
          state: getStateName(stateCode),
          address: body.address !== undefined ? body.address.trim() || null : company.address,
          phone: body.phone !== undefined ? body.phone.trim() || null : company.phone,
          email: body.email !== undefined ? body.email.trim() || null : company.email,
          invoicePrefix: body.invoicePrefix?.trim().toUpperCase() || company.invoicePrefix,
          purchasePrefix: body.purchasePrefix?.trim().toUpperCase() || company.purchasePrefix,
        },
      });

      await logAudit(tx, {
        companyId: company.id,
        userId: user.id,
        userName: user.name,
        action: "UPDATE",
        entityType: "COMPANY",
        entityId: company.id,
        summary: `Updated business profile & GST settings for ${next.name}`,
      });

      return next;
    });

    return NextResponse.json({ company: updated });
  } catch (err) {
    return handleApiError(err);
  }
}
