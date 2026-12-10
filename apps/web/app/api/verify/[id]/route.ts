import { NextResponse } from "next/server";
import { noteHash, verifyAnchor } from "@whymoved/core";
import { services } from "@/lib/server";

export const runtime = "nodejs";

/** Recomputes the note's hash from its stored content and checks it against the Solana memo. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const note = services().store.getNote(id);
  if (!note) return NextResponse.json({ error: "Note not found" }, { status: 404 });

  const hashMatches = noteHash(note) === note.hash;
  let anchorMatches: boolean | null = null;
  if (note.anchor) {
    try {
      anchorMatches = await verifyAnchor(note.anchor.signature, note.id, note.hash);
    } catch (err) {
      return NextResponse.json({ error: `Could not read the Solana transaction: ${String(err)}` }, { status: 502 });
    }
  }
  return NextResponse.json({ hashMatches, anchorMatches, hash: note.hash, anchor: note.anchor ?? null });
}
