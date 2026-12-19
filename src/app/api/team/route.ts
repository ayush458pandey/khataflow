import { NextResponse } from "next/server";
import type { Role } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { hashPassword, requireCompanyContext } from "@/lib/auth";
import { logAudit } from "@/lib/accounting";
import { handleApiError } from "@/lib/api-response";

const VALID_ROLES = new Set<Role>(["OWNER", "ACCOUNTANT", "BILLING_STAFF", "VIEWER"]);

export async function GET() {
  try {
    const { company } = await requireCompanyContext("VIEW");
    const members = await prisma.membership.findMany({
      where: { companyId: company.id },
      include: {
        user: {
          select: { id: true, name: true, email: true, createdAt: true },
        },
      },
      orderBy: { createdAt: "asc" },
    });

    return NextResponse.json({
      members: members.map((m) => ({
        id: m.id,
        role: m.role,
        createdAt: m.createdAt,
        user: m.user,
      })),
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request) {
  try {
    const { user, company } = await requireCompanyContext("TEAM_ADMIN");
    const body = (await req.json()) as {
      name?: string;
      email?: string;
      password?: string;
      role?: Role;
    };

    const email = body.email?.trim().toLowerCase();
    const role = body.role ?? "BILLING_STAFF";
    if (!email || !VALID_ROLES.has(role)) {
      return NextResponse.json({ error: "Valid email and role are required." }, { status: 400 });
    }

    const result = await prisma.$transaction(async (tx) => {
      let targetUser = await tx.user.findUnique({ where: { email } });
      let createdNewUser = false;

      if (!targetUser) {
        const name = body.name?.trim();
        const password = body.password || "welcome123";
        if (!name || password.length < 6) {
          throw new Error("For a new user, name and password (min 6 chars) are required.");
        }
        targetUser = await tx.user.create({
          data: {
            name,
            email,
            passwordHash: hashPassword(password),
          },
        });
        createdNewUser = true;
      }

      const existingMembership = await tx.membership.findUnique({
        where: { userId_companyId: { userId: targetUser.id, companyId: company.id } },
      });
      if (existingMembership) {
        throw new Error("This user is already a member of the company.");
      }

      const membership = await tx.membership.create({
        data: {
          userId: targetUser.id,
          companyId: company.id,
          role,
        },
        include: {
          user: { select: { id: true, name: true, email: true, createdAt: true } },
        },
      });

      await logAudit(tx, {
        companyId: company.id,
        userId: user.id,
        userName: user.name,
        action: "CREATE",
        entityType: "MEMBERSHIP",
        entityId: membership.id,
        summary: `Added ${targetUser.name} (${targetUser.email}) as ${role}`,
      });

      return { membership, createdNewUser };
    });

    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(req: Request) {
  try {
    const { user, company } = await requireCompanyContext("TEAM_ADMIN");
    const body = (await req.json()) as {
      membershipId?: string;
      role?: Role;
      name?: string;
      email?: string;
      newPassword?: string;
    };
    const nextName = body.name?.trim();
    const nextEmail = body.email?.trim().toLowerCase();

    if (!body.membershipId || (!body.role && !body.newPassword && !nextName && !nextEmail)) {
      return NextResponse.json(
        { error: "membershipId and an update field (name, email, role, or password) are required." },
        { status: 400 }
      );
    }
    if (body.role && !VALID_ROLES.has(body.role)) {
      return NextResponse.json({ error: "Invalid role." }, { status: 400 });
    }
    if (body.newPassword && body.newPassword.length < 6) {
      return NextResponse.json(
        { error: "Password must be at least 6 characters." },
        { status: 400 }
      );
    }

    const updated = await prisma.$transaction(async (tx) => {
      const target = await tx.membership.findFirst({
        where: { id: body.membershipId, companyId: company.id },
        include: { user: true },
      });
      if (!target) {
        throw new Error("Team member not found.");
      }

      if (body.role && target.role === "OWNER" && body.role !== "OWNER") {
        const ownerCount = await tx.membership.count({
          where: { companyId: company.id, role: "OWNER" },
        });
        if (ownerCount <= 1) {
          throw new Error("Cannot demote the last OWNER of the company.");
        }
      }

      if (nextEmail && nextEmail !== target.user.email) {
        const emailOwner = await tx.user.findUnique({ where: { email: nextEmail } });
        if (emailOwner) {
          throw new Error("That email is already used by another account.");
        }
      }

      if (nextName || nextEmail || body.newPassword) {
        await tx.user.update({
          where: { id: target.userId },
          data: {
            ...(nextName ? { name: nextName } : {}),
            ...(nextEmail ? { email: nextEmail } : {}),
            ...(body.newPassword ? { passwordHash: hashPassword(body.newPassword) } : {}),
          },
        });
      }

      const next = await tx.membership.update({
        where: { id: target.id },
        data: body.role ? { role: body.role } : {},
        include: {
          user: { select: { id: true, name: true, email: true, createdAt: true } },
        },
      });

      const summaryParts: string[] = [];
      if (nextName && nextName !== target.user.name) {
        summaryParts.push(`renamed ${target.user.name} to ${nextName}`);
      }
      if (nextEmail && nextEmail !== target.user.email) {
        summaryParts.push(`updated email to ${nextEmail}`);
      }
      if (body.role && body.role !== target.role) {
        summaryParts.push(`changed role from ${target.role} to ${body.role}`);
      }
      if (body.newPassword) {
        summaryParts.push(`reset password for ${nextName || target.user.name}`);
      }

      await logAudit(tx, {
        companyId: company.id,
        userId: user.id,
        userName: user.name,
        action: body.role ? "ROLE_CHANGE" : "UPDATE",
        entityType: "MEMBERSHIP",
        entityId: target.id,
        summary: summaryParts.join(", ") || `Updated team member ${target.user.name}`,
      });

      return next;
    });

    return NextResponse.json({ membership: updated });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(req: Request) {
  try {
    const { user, company } = await requireCompanyContext("TEAM_ADMIN");
    const { searchParams } = new URL(req.url);
    const membershipId = searchParams.get("membershipId");
    if (!membershipId) {
      return NextResponse.json({ error: "membershipId is required." }, { status: 400 });
    }

    await prisma.$transaction(async (tx) => {
      const target = await tx.membership.findFirst({
        where: { id: membershipId, companyId: company.id },
        include: { user: true },
      });
      if (!target) {
        throw new Error("Team member not found.");
      }
      if (target.role === "OWNER") {
        const ownerCount = await tx.membership.count({
          where: { companyId: company.id, role: "OWNER" },
        });
        if (ownerCount <= 1) {
          throw new Error("Cannot remove the last OWNER of the company.");
        }
      }

      await tx.membership.delete({ where: { id: target.id } });
      const remainingMemberships = await tx.membership.count({
        where: { userId: target.userId },
      });
      if (remainingMemberships === 0) {
        // Also revoke global login if the user belongs to no other company
        const activityCount =
          (await tx.voucher.count({ where: { createdById: target.userId } })) +
          (await tx.invoice.count({ where: { createdById: target.userId } })) +
          (await tx.paymentAllocation.count({ where: { createdById: target.userId } }));
        if (activityCount === 0) {
          await tx.user.delete({ where: { id: target.userId } });
        }
      }
      await logAudit(tx, {
        companyId: company.id,
        userId: user.id,
        userName: user.name,
        action: "DELETE",
        entityType: "MEMBERSHIP",
        entityId: target.id,
        summary: `Removed ${target.user.name} (${target.role}) from company`,
      });
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}
