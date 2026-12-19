import crypto from "node:crypto";
import { cookies } from "next/headers";
import { prisma } from "@/lib/prisma";
import type { Role } from "@prisma/client";

const SESSION_COOKIE = "khataflow_session";
const COMPANY_COOKIE = "khataflow_company";

function getSecret(): string {
  return process.env.AUTH_SECRET || "khataflow-local-dev-secret-change-in-production";
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${hash}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [salt, originalHash] = stored.split(":");
  if (!salt || !originalHash) return false;
  const hashBuffer = crypto.scryptSync(password, salt, 64);
  const originalBuffer = Buffer.from(originalHash, "hex");
  if (hashBuffer.length !== originalBuffer.length) return false;
  return crypto.timingSafeEqual(hashBuffer, originalBuffer);
}

function signToken(payload: string): string {
  const sig = crypto.createHmac("sha256", getSecret()).update(payload).digest("base64url");
  return `${payload}.${sig}`;
}

function verifyToken(token: string): string | null {
  const idx = token.lastIndexOf(".");
  if (idx <= 0) return null;
  const payload = token.slice(0, idx);
  const sig = token.slice(idx + 1);
  const expected = crypto.createHmac("sha256", getSecret()).update(payload).digest("base64url");
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  return payload;
}

export function createSessionValue(userId: string): string {
  const exp = Date.now() + 1000 * 60 * 60 * 24 * 14;
  const raw = Buffer.from(JSON.stringify({ userId, exp }), "utf8").toString("base64url");
  return signToken(raw);
}

export function parseSessionValue(token: string | undefined): { userId: string } | null {
  if (!token) return null;
  const payload = verifyToken(token);
  if (!payload) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as {
      userId: string;
      exp: number;
    };
    if (!parsed.userId || Date.now() > parsed.exp) return null;
    return { userId: parsed.userId };
  } catch {
    return null;
  }
}

export async function setAuthCookies(userId: string, companyId?: string) {
  const store = await cookies();
  const isSecure = process.env.VERCEL === "1";
  store.set(SESSION_COOKIE, createSessionValue(userId), {
    httpOnly: true,
    sameSite: "lax",
    secure: isSecure,
    path: "/",
    maxAge: 60 * 60 * 24 * 14,
  });
  if (companyId) {
    store.set(COMPANY_COOKIE, companyId, {
      httpOnly: true,
      sameSite: "lax",
      secure: isSecure,
      path: "/",
      maxAge: 60 * 60 * 24 * 14,
    });
  }
}

export async function setActiveCompanyCookie(companyId: string) {
  const store = await cookies();
  store.set(COMPANY_COOKIE, companyId, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.VERCEL === "1",
    path: "/",
    maxAge: 60 * 60 * 24 * 14,
  });
}

export async function clearAuthCookies() {
  const store = await cookies();
  store.delete(SESSION_COOKIE);
  store.delete(COMPANY_COOKIE);
}

export type Permission =
  | "VIEW"
  | "BILLING"
  | "ACCOUNTING"
  | "VOID"
  | "AUDIT"
  | "TEAM_ADMIN"
  | "COMPANY_SETTINGS";

const ROLE_PERMISSIONS: Record<Role, Set<Permission>> = {
  OWNER: new Set([
    "VIEW",
    "BILLING",
    "ACCOUNTING",
    "VOID",
    "AUDIT",
    "TEAM_ADMIN",
    "COMPANY_SETTINGS",
  ]),
  ACCOUNTANT: new Set(["VIEW", "BILLING", "ACCOUNTING", "VOID", "AUDIT"]),
  BILLING_STAFF: new Set(["VIEW", "BILLING"]),
  VIEWER: new Set(["VIEW"]),
};

export function hasPermission(role: Role, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role]?.has(permission) ?? false;
}

export async function getSessionContext() {
  const store = await cookies();
  const session = parseSessionValue(store.get(SESSION_COOKIE)?.value);
  if (!session) return null;

  const user = await prisma.user.findUnique({
    where: { id: session.userId },
    select: {
      id: true,
      name: true,
      email: true,
      memberships: {
        include: {
          company: true,
        },
        orderBy: { createdAt: "asc" },
      },
    },
  });

  if (!user) return null;

  const requestedCompanyId = store.get(COMPANY_COOKIE)?.value;
  const activeMembership =
    user.memberships.find((m) => m.companyId === requestedCompanyId) ?? user.memberships[0] ?? null;

  return {
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
    },
    memberships: user.memberships.map((m) => ({
      id: m.id,
      role: m.role,
      company: m.company,
    })),
    activeCompany: activeMembership?.company ?? null,
    activeRole: activeMembership?.role ?? null,
  };
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export async function requireCompanyContext(permission: Permission = "VIEW") {
  const ctx = await getSessionContext();
  if (!ctx) {
    throw new ApiError("Authentication required", 401);
  }
  if (!ctx.activeCompany || !ctx.activeRole) {
    throw new ApiError("No active company selected", 400);
  }
  if (!hasPermission(ctx.activeRole, permission)) {
    throw new ApiError(
      `Role ${ctx.activeRole} does not have ${permission} permission`,
      403
    );
  }
  return {
    user: ctx.user,
    company: ctx.activeCompany,
    role: ctx.activeRole,
    memberships: ctx.memberships,
  };
}
