import type { Metadata } from "next";
import Link from "next/link";
import { WalletProviders } from "@/components/WalletProviders";
import { WalletButton } from "@/components/WalletButton";
import "./globals.css";

export const metadata: Metadata = {
  title: "WhyMoved: why did my Solana token move?",
  description: "Grounded explanations of Solana token moves. Every figure cites CoinGecko data; every note is hash-anchored on Solana.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <WalletProviders>
          <div className="wrap">
            <header className="top">
              <Link href="/" className="brand">
                WhyMoved<span>grounded answers to "why did it move?"</span>
              </Link>
              <WalletButton />
            </header>
            {children}
            <footer className="attr">
              <span>
                Data provided by{" "}
                <a href="https://www.coingecko.com/en/api" target="_blank" rel="noreferrer">
                  CoinGecko
                </a>
                . Not financial advice.
              </span>
              <span>Notes are hash-anchored on Solana with the Memo program.</span>
            </footer>
          </div>
        </WalletProviders>
      </body>
    </html>
  );
}
