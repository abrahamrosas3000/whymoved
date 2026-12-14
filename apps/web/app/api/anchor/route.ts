import { NextResponse } from "next/server";
import { anchorStatus } from "@whymoved/core";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Public status of the wallet that records answers on Solana (address and balance only). */
export async function GET() {
  return NextResponse.json(await anchorStatus());
}
