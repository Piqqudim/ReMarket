import type { ReactNode } from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";

/** Minimal page frame for seller tools (disputes, offers, promotions). */
export default function SellerToolShell({ title, subtitle, children }: { title: string; subtitle?: string; children: ReactNode }) {
  return (
    <main className="min-h-dvh bg-[var(--rm-surface-muted,#FAF7F3)] pb-16">
      <div className="mx-auto w-full max-w-4xl px-4 pt-5 sm:px-6">
        <Link href="/seller" className="inline-flex items-center gap-1.5 text-xs font-bold text-[var(--rm-coral-dark,#9F2D18)]">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Seller dashboard
        </Link>
        <h1 className="mt-3 text-xl font-black text-[var(--rm-ink,#17202A)]">{title}</h1>
        {subtitle && <p className="mt-1 text-xs leading-5 text-[var(--rm-muted,#786E65)] sm:text-sm">{subtitle}</p>}
        <div className="mt-5">{children}</div>
      </div>
    </main>
  );
}
