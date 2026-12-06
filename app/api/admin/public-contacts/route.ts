import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin-auth";
import { writeAdminAuditLog } from "@/lib/admin-audit";
import { prisma } from "@/lib/prisma";

type ContactInput = {
  id?: unknown;
  label?: unknown;
  phone?: unknown;
  whatsappEnabled?: unknown;
  isActive?: unknown;
  sortOrder?: unknown;
};

const MAX_LABEL_LENGTH = 80;
const MAX_PHONE_LENGTH = 50;
const NO_STORE = { "Cache-Control": "no-store, max-age=0, must-revalidate", Pragma: "no-cache", Expires: "0" };

function error(message: string, status: number) {
  return NextResponse.json({ error: message }, { status, headers: NO_STORE });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isBoolean(value: unknown): value is boolean {
  return typeof value === "boolean";
}

function normalizePhone(value: unknown): string | null {
  if (typeof value !== "string") return null;
  let raw = value.trim().replace(/[\s().-]/g, "");
  if (!raw || raw.length > MAX_PHONE_LENGTH) return null;
  if (raw.startsWith("00")) raw = `+${raw.slice(2)}`;
  const digits = raw.replace(/\D/g, "");
  if (!digits) return null;

  let normalized: string;
  if (raw.startsWith("+")) normalized = `+${digits}`;
  else if (digits.startsWith("234")) normalized = `+${digits}`;
  else if (digits.startsWith("0") && digits.length === 11) normalized = `+234${digits.slice(1)}`;
  else if (digits.length === 10) normalized = `+234${digits}`;
  else return null;

  return /^\+[1-9]\d{7,14}$/.test(normalized) ? normalized : null;
}

function parseLabel(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const label = value.trim();
  return label && label.length <= MAX_LABEL_LENGTH ? label : null;
}

function parseSortOrder(value: unknown, fallback = 0): number | null {
  const sortOrder = value === undefined ? fallback : Number(value);
  return Number.isSafeInteger(sortOrder) && sortOrder >= 0 && sortOrder <= 10000 ? sortOrder : null;
}

function maskPhone(phone: string) {
  return phone.length > 6 ? `${phone.slice(0, 5)}••••${phone.slice(-3)}` : "••••";
}

export async function GET() {
  const auth = await requireAdmin();
  if (!auth.authorized) return auth.response;

  const contacts = await prisma.adminPublicContact.findMany({
    orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
    select: { id: true, label: true, phone: true, whatsappEnabled: true, isActive: true, sortOrder: true, createdAt: true, updatedAt: true },
  });
  return NextResponse.json({ contacts }, { headers: NO_STORE });
}

export async function POST(request: NextRequest) {
  const auth = await requireAdmin();
  if (!auth.authorized) return auth.response;

  let parsedBody: unknown;
  try { parsedBody = await request.json(); } catch { return error("Invalid JSON body.", 400); }
  if (!isRecord(parsedBody)) return error("The request body must be a JSON object.", 400);
  const body = parsedBody as ContactInput;
  const label = parseLabel(body.label);
  const phone = normalizePhone(body.phone);
  if (!label) return error(`Enter a contact label (maximum ${MAX_LABEL_LENGTH} characters).`, 400);
  if (!phone) return error("Enter a valid phone number. Use a Nigerian number or an international number in E.164 format.", 400);
  if (body.whatsappEnabled !== undefined && !isBoolean(body.whatsappEnabled)) return error("whatsappEnabled must be true or false.", 400);
  if (body.isActive !== undefined && !isBoolean(body.isActive)) return error("isActive must be true or false.", 400);
  const sortOrder = parseSortOrder(body.sortOrder);
  if (sortOrder === null) return error("sortOrder must be a whole number between 0 and 10000.", 400);

  const created = await prisma.$transaction(async (tx) => {
    const contact = await tx.adminPublicContact.create({
      data: {
        label,
        phone,
        whatsappEnabled: body.whatsappEnabled === true,
        isActive: body.isActive !== false,
        sortOrder,
        createdById: auth.user.id,
      },
    });
    await writeAdminAuditLog(tx, {
      adminId: auth.user.id,
      action: "CREATE",
      entityType: "ADMIN_PUBLIC_CONTACT",
      entityId: contact.id,
      afterData: { label, phone: maskPhone(phone), whatsappEnabled: contact.whatsappEnabled, isActive: contact.isActive },
    });
    return contact;
  });

  return NextResponse.json({ contact: created }, { status: 201, headers: NO_STORE });
}

export async function PATCH(request: NextRequest) {
  const auth = await requireAdmin();
  if (!auth.authorized) return auth.response;

  let parsedBody: unknown;
  try { parsedBody = await request.json(); } catch { return error("Invalid JSON body.", 400); }
  if (!isRecord(parsedBody)) return error("The request body must be a JSON object.", 400);
  const body = parsedBody as ContactInput;
  const contactId = typeof body.id === "string" ? body.id.trim() : "";
  if (!contactId || contactId.length > 100) return error("A valid contact id is required.", 400);

  const existing = await prisma.adminPublicContact.findUnique({ where: { id: contactId } });
  if (!existing) return error("Contact not found.", 404);

  const data: { label?: string; phone?: string; whatsappEnabled?: boolean; isActive?: boolean; sortOrder?: number } = {};
  if (body.label !== undefined) {
    const label = parseLabel(body.label);
    if (!label) return error(`Enter a contact label (maximum ${MAX_LABEL_LENGTH} characters).`, 400);
    data.label = label;
  }
  if (body.phone !== undefined) {
    const phone = normalizePhone(body.phone);
    if (!phone) return error("Enter a valid phone number. Use a Nigerian number or an international number in E.164 format.", 400);
    data.phone = phone;
  }
  if (body.whatsappEnabled !== undefined) {
    if (!isBoolean(body.whatsappEnabled)) return error("whatsappEnabled must be true or false.", 400);
    data.whatsappEnabled = body.whatsappEnabled;
  }
  if (body.isActive !== undefined) {
    if (!isBoolean(body.isActive)) return error("isActive must be true or false.", 400);
    data.isActive = body.isActive;
  }
  if (body.sortOrder !== undefined) {
    const sortOrder = parseSortOrder(body.sortOrder);
    if (sortOrder === null) return error("sortOrder must be a whole number between 0 and 10000.", 400);
    data.sortOrder = sortOrder;
  }
  if (!Object.keys(data).length) return error("No valid contact changes were provided.", 400);

  const updated = await prisma.$transaction(async (tx) => {
    const contact = await tx.adminPublicContact.update({ where: { id: contactId }, data });
    await writeAdminAuditLog(tx, {
      adminId: auth.user.id,
      action: "UPDATE",
      entityType: "ADMIN_PUBLIC_CONTACT",
      entityId: contact.id,
      beforeData: { label: existing.label, phone: maskPhone(existing.phone), whatsappEnabled: existing.whatsappEnabled, isActive: existing.isActive },
      afterData: { label: contact.label, phone: maskPhone(contact.phone), whatsappEnabled: contact.whatsappEnabled, isActive: contact.isActive },
    });
    return contact;
  });

  return NextResponse.json({ contact: updated }, { headers: NO_STORE });
}

export async function DELETE(request: NextRequest) {
  const auth = await requireAdmin();
  if (!auth.authorized) return auth.response;

  const contactId = request.nextUrl.searchParams.get("contactId")?.trim() ?? "";
  if (!contactId || contactId.length > 100) return error("A valid contactId query parameter is required.", 400);

  const existing = await prisma.adminPublicContact.findUnique({ where: { id: contactId } });
  if (!existing) return error("Contact not found.", 404);
  if (!existing.isActive) return NextResponse.json({ success: true, isActive: false }, { headers: NO_STORE });

  await prisma.$transaction(async (tx) => {
    await tx.adminPublicContact.update({ where: { id: contactId }, data: { isActive: false } });
    await writeAdminAuditLog(tx, {
      adminId: auth.user.id,
      action: "DEACTIVATE",
      entityType: "ADMIN_PUBLIC_CONTACT",
      entityId: contactId,
      beforeData: { label: existing.label, phone: maskPhone(existing.phone), isActive: true },
      afterData: { label: existing.label, phone: maskPhone(existing.phone), isActive: false },
    });
  });

  return NextResponse.json({ success: true, isActive: false }, { headers: NO_STORE });
}
