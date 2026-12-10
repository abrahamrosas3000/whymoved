import { NextResponse, type NextRequest } from "next/server";
import { explainMove } from "@whymoved/core";
import { rateLimited, services } from "@/lib/server";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
  if (rateLimited(ip)) return NextResponse.json({ error: "Too many requests, try again in a minute." }, { status: 429 });

  const body = (await req.json().catch(() => ({}))) as { q?: unknown };
  const q = typeof body.q === "string" ? body.q.trim().slice(0, 64) : "";
  if (!q) return NextResponse.json({ error: "Give a ticker, CoinGecko id or Solana mint." }, { status: 400 });

  const { cg, store } = services();
  try {
    const note = await explainMove(cg, q);
    store.saveNote(note);
    return NextResponse.json({ id: note.id });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 502 });
  }
}
