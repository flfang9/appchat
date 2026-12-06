import { NextResponse } from "next/server";
import { getInboxIntelligenceReport } from "@/lib/intelligence";

export async function GET() {
  return NextResponse.json(getInboxIntelligenceReport());
}
