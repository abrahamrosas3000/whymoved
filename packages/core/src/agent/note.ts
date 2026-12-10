import { z } from "zod";
import type { Fact, Source } from "../evidence.ts";
import type { Analysis } from "./analyze.ts";
import type { Target } from "./investigate.ts";

/** What the writer (Claude or template) produces. Citations look like [F3]. */
export const NoteBodySchema = z.object({
  headline: z.string().describe("One line, under 90 characters, with the move and its main reason, cited."),
  summary: z.string().describe("Two or three sentences explaining the most likely reason for the move. Cite every figure."),
  bullets: z
    .array(
      z.object({
        text: z.string().describe("One piece of evidence, with inline citations like [F3]."),
        factIds: z.array(z.string()).describe("Ids of the facts this bullet relies on, e.g. [\"F3\", \"F7\"]."),
      }),
    )
    .describe("Three to six evidence bullets, strongest first."),
  caveats: z.array(z.string()).describe("What the data cannot tell us, and risk flags. Cite figures."),
});

export type NoteBody = z.infer<typeof NoteBodySchema>;

export interface Note {
  id: string;
  createdAt: string;
  target: Target;
  analysis: Analysis;
  body: NoteBody;
  writer: "claude" | "template";
  writerModel?: string;
  facts: Fact[];
  sources: Source[];
  gaps: string[];
  /** sha256 of the canonical note content, anchored on Solana when configured. */
  hash: string;
  anchor?: { cluster: string; signature: string; explorerUrl: string };
}
