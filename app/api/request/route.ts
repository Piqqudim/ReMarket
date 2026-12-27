import { NextResponse } from "next/server";

function retiredFeatureResponse() {
  return NextResponse.json(
    {
      error: "This feature is no longer available.",
      code: "FEATURE_RETIRED",
    },
    { status: 410, headers: { "Cache-Control": "no-store" } },
  );
}

export async function GET() {
  return retiredFeatureResponse();
}

export async function POST() {
  return retiredFeatureResponse();
}
