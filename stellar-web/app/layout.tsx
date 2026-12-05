import type { Metadata } from "next";
import "./style.css";

export const metadata: Metadata = {
  title: "Orbital | Stablecoin Liquidity on Stellar",
  description: "Swap USD stablecoins, supply liquidity, and verify every transaction on Stellar.",
  authors: [{ name: "Hemanth Peddada", url: "https://hemanthme.in" }],
  openGraph: { title: "Orbital on Stellar", description: "Concentrated stablecoin liquidity on Soroban.", type: "website" },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}
