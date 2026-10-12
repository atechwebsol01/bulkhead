import type { ReactNode } from "react";
import { SolanaProviders } from "@/components/Providers";
import { AppHeader } from "@/components/app/AppHeader";

export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <SolanaProviders>
      <div className="flex min-h-dvh flex-col bg-canvas">
        <AppHeader />
        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 sm:py-8">{children}</main>
        <footer className="border-t border-border px-4 py-5 text-[12px] text-faint sm:px-6">
          <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2">
            <span>Bulkhead runs against a deterministic mock in this build. No RPC is contacted.</span>
            <span className="num">Not audited · devnet only</span>
          </div>
        </footer>
      </div>
    </SolanaProviders>
  );
}
