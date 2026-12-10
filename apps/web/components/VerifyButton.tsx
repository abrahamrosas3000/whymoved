"use client";

import { useState } from "react";

export function VerifyButton({ id }: { id: string }) {
  const [state, setState] = useState<"idle" | "busy" | { ok: boolean; detail: string }>("idle");
  return (
    <span>
      <button
        className="ghost"
        disabled={state === "busy"}
        onClick={async () => {
          setState("busy");
          try {
            const r = await fetch(`/api/verify/${id}`);
            const d = (await r.json()) as { hashMatches: boolean; anchorMatches: boolean | null; error?: string };
            if (!r.ok) throw new Error(d.error ?? `HTTP ${r.status}`);
            const ok = d.hashMatches && d.anchorMatches !== false;
            setState({
              ok,
              detail: ok
                ? d.anchorMatches
                  ? "Content hash matches the memo on Solana."
                  : "Content hash matches (note not anchored on Solana)."
                : "Mismatch: this note was changed after it was written.",
            });
          } catch (e) {
            setState({ ok: false, detail: (e as Error).message });
          }
        }}
      >
        {state === "busy" ? "Verifying…" : "Verify"}
      </button>{" "}
      {typeof state === "object" && <span className={state.ok ? "ok" : "bad"}>{state.detail}</span>}
    </span>
  );
}
