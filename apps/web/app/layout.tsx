import type { Metadata } from "next";
import Link from "next/link";
import { Inter, JetBrains_Mono, Space_Grotesk } from "next/font/google";
import { WalletProviders } from "@/components/WalletProviders";
import { WalletButton } from "@/components/WalletButton";
import { anchorStatus } from "@whymoved/core";
import "./globals.css";

const body = Inter({ subsets: ["latin"], variable: "--font-body" });
const display = Space_Grotesk({ subsets: ["latin"], variable: "--font-display", weight: ["500", "700"] });
const mono = JetBrains_Mono({ subsets: ["latin"], variable: "--font-mono" });

export const metadata: Metadata = {
  title: "WhyMoved: why did my Solana token move?",
  description: "Grounded explanations of Solana token moves. Every figure cites CoinGecko data; every note can be hash-anchored on Solana.",
  openGraph: { title: "WhyMoved", description: "Why did my Solana token move? Grounded answers from CoinGecko data.", images: ["/logo.svg"] },
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const anchor = await anchorStatus().catch(() => undefined);
  const net = anchor?.cluster === "mainnet-beta" ? "" : `?cluster=${anchor?.cluster}`;
  return (
    <html lang="en" className={`${body.variable} ${display.variable} ${mono.variable}`}>
      <body>
        <WalletProviders>
          <div className="wrap">
            <header className="top">
              <Link href="/" className="brand">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/logo.svg" alt="" />
                WhyMoved
              </Link>
              <nav className="nav">
                <WalletButton />
              </nav>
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
              {anchor?.address && (
                <span>
                  Answers recorded on Solana {anchor.cluster === "mainnet-beta" ? "mainnet" : anchor.cluster} by{" "}
                  <a className="mono" href={`https://explorer.solana.com/address/${anchor.address}${net}`} target="_blank" rel="noreferrer">
                    {anchor.address.slice(0, 4)}…{anchor.address.slice(-4)}
                  </a>
                  {!anchor.ready && " (waiting for SOL)"}
                </span>
              )}
              <span>
                Built on Solana ·{" "}
                <a href="https://github.com/abrahamrosas3000/whymoved" target="_blank" rel="noreferrer">
                  GitHub
                </a>
              </span>
            </footer>
          </div>
        </WalletProviders>
      </body>
    </html>
  );
}
