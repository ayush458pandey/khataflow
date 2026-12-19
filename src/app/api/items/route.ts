import { NextResponse } from "next/server";
import type { ItemType } from "@prisma/client";
import { prisma, runTx } from "@/lib/prisma";
import { requireCompanyContext } from "@/lib/auth";
import { logAudit } from "@/lib/accounting";
import { handleApiError } from "@/lib/api-response";

export async function GET() {
  try {
    const { company } = await requireCompanyContext("VIEW");
    const items = await prisma.item.findMany({
      where: { companyId: company.id },
      orderBy: { name: "asc" },
    });
    return NextResponse.json({ items });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request) {
  try {
    const { user, company } = await requireCompanyContext("BILLING");
    const body = (await req.json()) as {
      name?: string;
      sku?: string;
      hsnCode?: string;
      itemType?: ItemType;
      unit?: string;
      salePrice?: number;
      purchasePrice?: number;
      gstRate?: number;
      stockQty?: number;
      lowStockAt?: number;
    };

    const name = body.name?.trim();
    if (!name) {
      return NextResponse.json({ error: "Item name is required." }, { status: 400 });
    }

    const item = await runTx(async (tx) => {
      const created = await tx.item.create({
        data: {
          companyId: company.id,
          name,
          sku: body.sku?.trim() || null,
          hsnCode: body.hsnCode?.trim() || null,
          itemType: body.itemType ?? "GOODS",
          unit: body.unit?.trim().toUpperCase() || "PCS",
          salePrice: Number(body.salePrice) || 0,
          purchasePrice: Number(body.purchasePrice) || 0,
          gstRate: Number(body.gstRate ?? 18),
          stockQty: Number(body.stockQty) || 0,
          lowStockAt: Number(body.lowStockAt ?? 5),
        },
      });

      await logAudit(tx, {
        companyId: company.id,
        userId: user.id,
        userName: user.name,
        action: "CREATE",
        entityType: "ITEM",
        entityId: created.id,
        summary: `Added ${created.itemType.toLowerCase()} item ${created.name} (GST ${created.gstRate}%)`,
      });

      return created;
    });

    return NextResponse.json({ item }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(req: Request) {
  try {
    const { user, company } = await requireCompanyContext("BILLING");
    const body = (await req.json()) as {
      id?: string;
      name?: string;
      hsnCode?: string | null;
      itemType?: ItemType;
      unit?: string;
      salePrice?: number;
      purchasePrice?: number;
      gstRate?: number;
      stockQty?: number;
      lowStockAt?: number;
    };

    if (!body.id) {
      return NextResponse.json({ error: "Item id is required." }, { status: 400 });
    }

    const item = await runTx(async (tx) => {
      const existing = await tx.item.findFirst({
        where: { id: body.id, companyId: company.id },
      });
      if (!existing) {
        throw new Error("Item not found.");
      }

      const updated = await tx.item.update({
        where: { id: existing.id },
        data: {
          name: body.name?.trim() || existing.name,
          hsnCode:
            body.hsnCode !== undefined ? body.hsnCode?.trim() || null : existing.hsnCode,
          itemType: body.itemType ?? existing.itemType,
          unit: body.unit?.trim().toUpperCase() || existing.unit,
          salePrice: body.salePrice !== undefined ? Number(body.salePrice) : existing.salePrice,
          purchasePrice:
            body.purchasePrice !== undefined ? Number(body.purchasePrice) : existing.purchasePrice,
          gstRate: body.gstRate !== undefined ? Number(body.gstRate) : existing.gstRate,
          stockQty: body.stockQty !== undefined ? Number(body.stockQty) : existing.stockQty,
          lowStockAt: body.lowStockAt !== undefined ? Number(body.lowStockAt) : existing.lowStockAt,
        },
      });

      await logAudit(tx, {
        companyId: company.id,
        userId: user.id,
        userName: user.name,
        action: "UPDATE",
        entityType: "ITEM",
        entityId: updated.id,
        summary: `Updated item ${updated.name}`,
      });

      return updated;
    });

    return NextResponse.json({ item });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(req: Request) {
  try {
    const { user, company } = await requireCompanyContext("VOID");
    const { searchParams } = new URL(req.url);
    const id = searchParams.get("id");
    if (!id) {
      return NextResponse.json({ error: "Item id is required." }, { status: 400 });
    }

    await runTx(async (tx) => {
      const existing = await tx.item.findFirst({
        where: { id, companyId: company.id },
      });
      if (!existing) {
        throw new Error("Item not found.");
      }

      await tx.item.delete({ where: { id: existing.id } });

      await logAudit(tx, {
        companyId: company.id,
        userId: user.id,
        userName: user.name,
        action: "DELETE",
        entityType: "ITEM",
        entityId: existing.id,
        summary: `Deleted inventory item ${existing.name}`,
      });
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}
