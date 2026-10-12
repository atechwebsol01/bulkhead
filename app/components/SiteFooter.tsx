import Link from "next/link";
import { Logo } from "./Logo";

const COLUMNS: Array<{ heading: string; links: Array<{ href: string; label: string }> }> = [
  {
    heading: "Product",
    links: [
      { href: "/app", label: "Dashboard" },
      { href: "/#features", label: "Features" },
      { href: "/#roadmap", label: "Roadmap" },
      { href: "/#faq", label: "FAQ" },
    ],
  },
  {
    heading: "Engineering",
    links: [
      { href: "/docs", label: "Docs" },
      { href: "/security", label: "Security" },
      { href: "/security#invariants", label: "Invariants" },
      { href: "/security#disclosure", label: "Disclosure policy" },
    ],
  },
  {
    heading: "On-chain",
    links: [
      { href: "/docs#program", label: "Program" },
      { href: "/docs#accounts", label: "Accounts" },
      { href: "/docs#instructions", label: "Instructions" },
      { href: "/docs#policy", label: "Policy engine" },
    ],
  },
];

export function SiteFooter() {
  return (
    <footer className="border-t border-border bg-surface/40">
      <div className="mx-auto grid max-w-6xl gap-10 px-5 py-12 md:grid-cols-[1.4fr_repeat(3,1fr)]">
        <div className="max-w-sm">
          <Logo />
          <p className="mt-3 text-[13px] leading-relaxed text-muted">
            Programmable streaming treasury vaults for Solana teams, with a spend firewall.
            Custody and spending authority are separate keys by construction.
          </p>
          <p className="mt-4 text-[12px] leading-relaxed text-faint">
            Bulkhead is unaudited software running on a public blockchain. Read the threat model
            before you put treasury funds behind it.
          </p>
        </div>

        {COLUMNS.map((column) => (
          <div key={column.heading}>
            <h2 className="text-[11px] font-semibold uppercase tracking-[0.1em] text-faint">
              {column.heading}
            </h2>
            <ul className="mt-3 flex flex-col gap-2">
              {column.links.map((link) => (
                <li key={link.href + link.label}>
                  <Link
                    href={link.href}
                    className="rounded-[6px] text-[13px] text-muted transition-colors hover:text-text"
                  >
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>

      <div className="border-t border-border">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-5 py-5 text-[12px] text-faint">
          <span>© {new Date().getFullYear()} Bulkhead contributors. Open source, Apache-2.0.</span>
          <span className="num">Cluster: reads default to devnet</span>
        </div>
      </div>
    </footer>
  );
}
