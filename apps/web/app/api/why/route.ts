import { NextResponse, type NextRequest } from "next/server";
import { explainCached, isBusy } from "@whymoved/core";
import { rateLimited, services } from "@/lib/server";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
  if (rateLimited(ip)) return NextResponse.json({ error: "Too many requests, try again in a minute." }, { status: 429 });

  const body = (await req.json().catch(() => ({}))) as { q?: unknown };
  const q = typeof body.q === "string" ? body.q.trim().slice(0, 64) : "";
  if (q && !/^[\p{L}\p{N} ._$-]+$/u.test(q)) return NextResponse.json({ error: "Use a ticker, CoinGecko id or Solana mint." }, { status: 400 });
  if (!q) return NextResponse.json({ error: "Give a ticker, CoinGecko id or Solana mint." }, { status: 400 });

  const { cg, store } = services();
  try {
    const { note, reused } = await explainCached(cg, store, q);
    return NextResponse.json({ id: note.id, reused });
  } catch (err) {
    if (isBusy(err)) return NextResponse.json({ error: err.message }, { status: 503 });
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 502 });
  }
}
