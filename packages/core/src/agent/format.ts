import type { Fact } from "../evidence.ts";

export function fmtUsd(v: number): string {
  const a = Math.abs(v);
  const s = v < 0 ? "-" : "";
  if (a >= 1e9) return `${s}$${trim(a / 1e9, 2)}B`;
  if (a >= 1e6) return `${s}$${trim(a / 1e6, 2)}M`;
  if (a >= 1e4) return `${s}$${trim(a / 1e3, 1)}K`;
  if (a >= 1000) return `${s}$${Math.round(a).toLocaleString("en-US")}`;
  if (a >= 1) return `${s}$${trim(a, 2)}`;
  if (a === 0) return "$0";
  // Small token prices: 4 significant digits.
  return `${s}$${Number(a.toPrecision(4)).toString()}`;
}

export function fmtPct(v: number, signed = true): string {
  const t = trim(Math.abs(v), Math.abs(v) >= 10 ? 1 : 2);
  return `${signed ? (v > 0 ? "+" : v < 0 ? "-" : "") : v < 0 ? "-" : ""}${t}%`;
}

export function fmtCount(v: number): string {
  return Math.round(v).toLocaleString("en-US");
}

export function fmtFact(f: Fact): string {
  if (typeof f.value === "string") return f.value;
  switch (f.unit) {
    case "usd":
      return fmtUsd(f.value);
    case "pct":
      return fmtPct(f.value, false);
    case "pct_change":
      return fmtPct(f.value);
    case "pp":
      return `${fmtPct(f.value).replace("%", "")} pp`;
    case "ratio":
      return `${trim(f.value, 2)}x`;
    case "count":
      return Number.isInteger(f.value) ? fmtCount(f.value) : trim(f.value, 1);
    default:
      return String(f.value);
  }
}

function trim(n: number, digits: number): string {
  return Number(n.toFixed(digits)).toString();
}
