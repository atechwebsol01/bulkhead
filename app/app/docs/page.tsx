import type { Metadata } from "next";
import Link from "next/link";
import { MarketingShell, Section, SectionHeading } from "@/components/MarketingShell";
import { Markdown } from "@/lib/markdown";
import { getDocs } from "@/lib/docs";
import { Notice } from "@/components/ui/Feedback";
import { buttonClasses } from "@/components/ui/Button";

export const metadata: Metadata = {
  title: "Docs",
  description:
    "Bulkhead protocol documentation: program accounts, instructions, the policy engine, and how each vault operation is enforced on-chain.",
};

export default function DocsPage() {
  const docs = getDocs();

  return (
    <MarketingShell>
      <Section className="border-b border-border py-16">
        <SectionHeading
          eyebrow="Protocol docs"
          title="How the program is put together"
          description="Account layouts, instruction semantics, and the exact rules the policy engine enforces. Rendered from the Markdown in the repository at build time."
        />
      </Section>

      <Section className="py-12">
        {docs.length === 0 ? (
          <div className="flex max-w-2xl flex-col gap-4">
            <Notice tone="warn" title="Docs have not landed yet">
              This page renders every <span className="num">.md</span> file found in the repository&apos;s{" "}
              <span className="num">docs/</span> directory at build time. That directory is currently
              empty or absent, so there is nothing to render.
            </Notice>
            <p className="text-[14px] leading-relaxed text-muted">
              Drop Markdown files into <span className="num">docs/</span> and rebuild. Files are ordered
              by an optional <span className="num">order</span> front-matter key, then by title. A leading{" "}
              <span className="num">#</span> heading becomes the document title and its anchor.
            </p>
            <div className="flex flex-wrap gap-3">
              <Link href="/security" className={buttonClasses("outline", "md")}>
                Read the security posture
              </Link>
              <Link href="/app" className={buttonClasses("secondary", "md")}>
                Open the dashboard
              </Link>
            </div>
          </div>
        ) : (
          <div className="grid gap-10 lg:grid-cols-[220px_1fr] lg:items-start">
            <nav aria-label="Documents" className="lg:sticky lg:top-20">
              <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-faint">Contents</p>
              <ul className="mt-3 flex flex-col gap-1.5">
                {docs.map((doc) => (
                  <li key={doc.slug}>
                    <a
                      href={`#${doc.slug}`}
                      className="block rounded-[6px] px-2 py-1.5 text-[13px] text-muted transition-colors hover:bg-surface-2 hover:text-text"
                    >
                      {doc.title}
                    </a>
                  </li>
                ))}
              </ul>
            </nav>

            <div className="min-w-0 flex-col divide-y divide-border">
              {docs.map((doc) => (
                <article key={doc.slug} id={doc.slug} className="scroll-mt-20 pb-12">
                  <Markdown source={doc.content} />
                </article>
              ))}
            </div>
          </div>
        )}
      </Section>
    </MarketingShell>
  );
}
