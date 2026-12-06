"use client";

import { StellarProvider } from "./StellarProvider";

export function Web3Provider({ children }: { children: React.ReactNode }) {
  return <StellarProvider>{children}</StellarProvider>;
}
