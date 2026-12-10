import { NextResponse, type NextRequest } from "next/server";
import { config, isSolanaAddress, walletMovers } from "@whymoved/core";
import { rateLimited, services } from "@/lib/server";

export const runtime = "nodejs";

export async function GET(req: NextRequest, { params }: { params: Promise<{ address: string }> }) {
  const { address } = await params;
  if (!isSolanaAddress(address)) return NextResponse.json({ error: "Not a Solana address." }, { status: 400 });
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
  if (rateLimited(`w:${ip}`, 20)) return NextResponse.json({ error: "Too many requests." }, { status: 429 });

  try {
    const r = await walletMovers(services().cg, address);
    return NextResponse.json({ ...r, threshold: config.agent.moveThresholdPct });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 502 });
  }
}
