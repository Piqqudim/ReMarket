import { NextResponse } from "next/server";

import { autoConfirmDeliveredOrders } from "@/lib/auto-confirm";
import { cronGuard, cronNoStore } from "@/lib/cron-auth";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const runtime = "nodejs";

async function handle(request: Request) {
  const denied = cronGuard(request);
  if (denied) return denied;
  try {
    const result = await autoConfirmDeliveredOrders(25);
    return NextResponse.json({ success: true, ...result }, { headers: cronNoStore });
  } catch (error) {
    console.error("AUTO_CONFIRM_CRON_ERROR:", error);
    return NextResponse.json({ error: "Unable to auto-confirm deliveries." }, { status: 500, headers: cronNoStore });
  }
}

export async function GET(request: Request) {
  return handle(request);
}

export async function POST(request: Request) {
  return handle(request);
}
