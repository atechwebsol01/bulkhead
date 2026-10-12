import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { Inter, JetBrains_Mono } from "next/font/google";
import "./globals.css";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

const jetbrains = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-jetbrains",
  display: "swap",
});

export const metadata: Metadata = {
  title: {
    default: "Bulkhead — streaming treasury vaults with a spend firewall",
    template: "%s · Bulkhead",
  },
  description:
    "Programmable streaming treasury vaults for Solana teams. Separate custody from spending authority, cap the blast radius of a compromised key, and pay contributors per second.",
  applicationName: "Bulkhead",
  keywords: [
    "Solana",
    "treasury",
    "token streaming",
    "multisig",
    "DAO payroll",
    "spend firewall",
  ],
  openGraph: {
    title: "Bulkhead — streaming treasury vaults with a spend firewall",
    description:
      "Per-second contributor streams from a program-owned vault, bounded by per-stream, per-epoch and allow-list policy. A compromised key cannot drain the vault.",
    type: "website",
  },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: dark)", color: "#14161c" },
    { media: "(prefers-color-scheme: light)", color: "#f8f7f4" },
  ],
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${inter.variable} ${jetbrains.variable}`}>
      <body className="min-h-dvh bg-canvas text-text">{children}</body>
    </html>
  );
}
