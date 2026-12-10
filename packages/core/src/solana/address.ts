import { PublicKey } from "@solana/web3.js";

const BASE58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

/** True for a syntactically valid Solana public key (wallet or mint). */
export function isSolanaAddress(s: string): boolean {
  if (!BASE58.test(s)) return false;
  try {
    new PublicKey(s);
    return true;
  } catch {
    return false;
  }
}
