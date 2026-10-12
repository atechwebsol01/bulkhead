import Link from "next/link";
import { buttonClasses } from "@/components/ui/Button";

export default function NotFound() {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-5 px-6 text-center">
      <p className="num text-[12px] uppercase tracking-[0.14em] text-faint">404</p>
      <h1 className="text-[24px] font-semibold tracking-[-0.02em] text-text">
        That page is not part of this vault
      </h1>
      <p className="max-w-md text-[14px] leading-relaxed text-muted">
        The route you asked for does not exist. The dashboard, the docs and the security posture all
        do.
      </p>
      <div className="flex flex-wrap justify-center gap-3">
        <Link href="/app" className={buttonClasses("primary", "md")}>
          Open the dashboard
        </Link>
        <Link href="/" className={buttonClasses("outline", "md")}>
          Back to the landing page
        </Link>
      </div>
    </div>
  );
}
