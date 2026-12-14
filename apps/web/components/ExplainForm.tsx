"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

export function ExplainForm({ initial = "", examples = [] }: { initial?: string; examples?: string[] }) {
  const router = useRouter();
  const [q, setQ] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(query: string) {
    if (!query.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/why", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ q: query.trim() }),
      });
      const data = (await res.json()) as { id?: string; error?: string };
      if (!res.ok || !data.id) throw new Error(data.error ?? `HTTP ${res.status}`);
      router.push(`/note/${data.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setBusy(false);
    }
  }

  return (
    <div>
      <form
        className="explain"
        onSubmit={(e) => {
          e.preventDefault();
          void submit(q);
        }}
      >
        <input
          type="text"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="BONK, JUP, a CoinGecko id or a Solana mint"
          aria-label="Token to explain"
        />
        <button disabled={busy}>{busy ? "Investigating…" : "Explain"}</button>
      </form>
      {examples.length > 0 && (
        <div className="chips">
          Try
          {examples.map((x) => (
            <button
              key={x}
              type="button"
              className="chip"
              disabled={busy}
              onClick={() => {
                setQ(x);
                void submit(x);
              }}
            >
              {x}
            </button>
          ))}
        </div>
      )}
      {busy && <p className="muted" style={{ textAlign: "center", fontSize: 14 }}>Checking CoinGecko data… usually a few seconds.</p>}
      {error && <p className="error">{error}</p>}
    </div>
  );
}

/** Small inline trigger used in lists. */
export function ExplainButton({ q }: { q: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <button
      className="ghost"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        const res = await fetch("/api/why", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ q }) });
        const data = (await res.json()) as { id?: string; error?: string };
        if (data.id) router.push(`/note/${data.id}`);
        else {
          alert(data.error ?? "Failed");
          setBusy(false);
        }
      }}
    >
      {busy ? "…" : "Why?"}
    </button>
  );
}
