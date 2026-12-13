import type { Metadata, Viewport } from "next";
import { JetBrains_Mono, Space_Grotesk } from "next/font/google";
import type { ReactNode } from "react";

import { SolanaProvider } from "../components/SolanaProvider";
import { APP_NAME } from "../lib/brand";
import "./globals.css";

const spaceGrotesk = Space_Grotesk({ subsets: ["latin"], variable: "--font-space-grotesk" });
const jetBrainsMono = JetBrains_Mono({ subsets: ["latin"], variable: "--font-jetbrains-mono" });

export const metadata: Metadata = {
  applicationName: APP_NAME,
  title: `${APP_NAME} — Daily 5 & Pre-Swap Check`,
  description:
    "Practice reading five real Solana tokens each day. Check liquidity, large holders and token permissions before a swap.",
};

export const viewport: Viewport = {
  themeColor: "#07080C",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${spaceGrotesk.variable} ${jetBrainsMono.variable}`}>
      <body className="antialiased">
        <SolanaProvider>{children}</SolanaProvider>
      </body>
    </html>
  );
}
