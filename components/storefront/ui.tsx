"use client";

import { useEffect, useId, useRef, type CSSProperties, type ReactNode } from "react";
import Link from "next/link";
import { AlertTriangle, ChevronLeft, ChevronRight, Package, RotateCcw, X } from "lucide-react";

/* -------------------------------------------------------------------------- */
/* Small presentational building blocks shared by the storefront pages.       */
/* No data fetching here — pages keep their own logic and API calls.          */
/* -------------------------------------------------------------------------- */

export type Crumb = { label: string; href?: string };

export function Breadcrumbs({ items }: { items: Crumb[] }) {
  return (
    <nav aria-label="Breadcrumb" className="rm2-crumbs">
      <ol>
        {items.map((item, index) => {
          const last = index === items.length - 1;
          return (
            <li key={`${item.label}-${index}`}>
              {item.href && !last ? (
                <Link href={item.href}>{item.label}</Link>
              ) : (
                <span aria-current={last ? "page" : undefined}>{item.label}</span>
              )}
              {!last && <ChevronRight aria-hidden="true" />}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

export function PageHeading({
  title,
  subtitle,
  eyebrow,
  actions,
  crumbs,
  icon,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  eyebrow?: ReactNode;
  actions?: ReactNode;
  crumbs?: Crumb[];
  icon?: ReactNode;
}) {
  return (
    <header className="rm2-pagehead">
      {crumbs && crumbs.length > 0 && <Breadcrumbs items={crumbs} />}
      <div className="rm2-pagehead-row">
        <div className="rm2-pagehead-copy">
          {eyebrow && <p className="rm2-eyebrow">{eyebrow}</p>}
          <h1 className="rm2-pagehead-title">
            {icon && <span className="rm2-pagehead-icon">{icon}</span>}
            <span className="min-w-0">{title}</span>
          </h1>
          {subtitle && <p className="rm2-pagehead-sub">{subtitle}</p>}
        </div>
        {actions && <div className="rm2-pagehead-actions">{actions}</div>}
      </div>
    </header>
  );
}

export function EmptyState({
  icon,
  title,
  body,
  action,
  tone = "neutral",
}: {
  icon?: ReactNode;
  title: ReactNode;
  body?: ReactNode;
  action?: ReactNode;
  tone?: "neutral" | "error";
}) {
  return (
    <div className="rm2-empty" data-tone={tone} role={tone === "error" ? "alert" : undefined}>
      <span className="rm2-empty-icon" aria-hidden="true">
        {icon ?? (tone === "error" ? <AlertTriangle /> : <Package />)}
      </span>
      <h2 className="rm2-empty-title">{title}</h2>
      {body && <p className="rm2-empty-body">{body}</p>}
      {action && <div className="rm2-empty-actions">{action}</div>}
    </div>
  );
}

export function ErrorState({
  title = "Something went wrong",
  message,
  onRetry,
}: {
  title?: string;
  message: ReactNode;
  onRetry?: () => void;
}) {
  return (
    <EmptyState
      tone="error"
      title={title}
      body={message}
      action={
        onRetry ? (
          <button type="button" onClick={onRetry} className="rm2-btn rm2-btn-primary">
            <RotateCcw className="h-4 w-4" aria-hidden="true" /> Try again
          </button>
        ) : undefined
      }
    />
  );
}

export function Notice({
  tone = "info",
  children,
  onDismiss,
  role,
}: {
  tone?: "info" | "success" | "warning" | "error";
  children: ReactNode;
  onDismiss?: () => void;
  role?: "status" | "alert";
}) {
  return (
    <div className="rm2-notice" data-tone={tone} role={role ?? (tone === "error" ? "alert" : "status")}>
      <div className="min-w-0 flex-1">{children}</div>
      {onDismiss && (
        <button type="button" onClick={onDismiss} aria-label="Dismiss message" className="rm2-notice-close">
          <X aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

export function Pager({
  page,
  totalPages,
  onPage,
  canNext = true,
  summary,
}: {
  page: number;
  totalPages: number;
  onPage: (page: number) => void;
  canNext?: boolean;
  summary?: ReactNode;
}) {
  if (totalPages <= 1) return null;

  // Compact numbered window: 1 … 4 5 [6] 7 8 … 20
  const pages: Array<number | "gap"> = [];
  const windowSize = 1;
  for (let value = 1; value <= totalPages; value += 1) {
    if (value === 1 || value === totalPages || Math.abs(value - page) <= windowSize) pages.push(value);
    else if (pages[pages.length - 1] !== "gap") pages.push("gap");
  }

  return (
    <nav className="rm2-pager" aria-label="Pagination">
      {summary && <p className="rm2-pager-summary">{summary}</p>}
      <div className="rm2-pager-controls">
        <button type="button" onClick={() => onPage(page - 1)} disabled={page <= 1} aria-label="Previous page" className="rm2-pager-btn">
          <ChevronLeft aria-hidden="true" />
        </button>
        {pages.map((value, index) =>
          value === "gap" ? (
            <span key={`gap-${index}`} className="rm2-pager-gap" aria-hidden="true">…</span>
          ) : (
            <button
              key={value}
              type="button"
              onClick={() => onPage(value)}
              aria-current={value === page ? "page" : undefined}
              aria-label={`Page ${value}`}
              disabled={value > page && !canNext && value !== page}
              className="rm2-pager-num"
            >
              {value}
            </button>
          ),
        )}
        <button
          type="button"
          onClick={() => onPage(page + 1)}
          disabled={page >= totalPages || !canNext}
          aria-label="Next page"
          className="rm2-pager-btn"
        >
          <ChevronRight aria-hidden="true" />
        </button>
      </div>
    </nav>
  );
}

/**
 * Bottom sheet on phones, centred dialog on tablets, optional right-hand
 * panel on desktop. Locks body scroll, closes on Esc / backdrop, restores focus.
 */
export function Sheet({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  side = "bottom",
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  description?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  side?: "bottom" | "right";
}) {
  const titleId = useId();
  const panelRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!open) return;
    const previousOverflow = document.body.style.overflow;
    const previousFocus = document.activeElement as HTMLElement | null;
    document.body.style.overflow = "hidden";
    const timer = window.setTimeout(() => panelRef.current?.focus(), 30);
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onCloseRef.current();
    };
    window.addEventListener("keydown", handleKey);
    return () => {
      window.clearTimeout(timer);
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", handleKey);
      previousFocus?.focus?.();
    };
  }, [open]);

  return (
    <div className="rm2-sheet-root" data-open={open} data-side={side} aria-hidden={!open}>
      <div className="rm2-sheet-backdrop" onClick={onClose} />
      <section
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className="rm2-sheet"
        inert={!open}
      >
        <span className="rm2-sheet-grip" aria-hidden="true" />
        <header className="rm2-sheet-head">
          <div className="min-w-0">
            <h2 id={titleId} className="rm2-sheet-title">{title}</h2>
            {description && <p className="rm2-sheet-desc">{description}</p>}
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="rm2-icon-btn">
            <X aria-hidden="true" />
          </button>
        </header>
        <div className="rm2-sheet-body">{children}</div>
        {footer && <footer className="rm2-sheet-foot">{footer}</footer>}
      </section>
    </div>
  );
}

export function StatusPill({
  tone = "neutral",
  children,
}: {
  tone?: "neutral" | "success" | "warning" | "danger" | "info" | "brand";
  children: ReactNode;
}) {
  return (
    <span className="rm2-status" data-tone={tone}>
      {children}
    </span>
  );
}

export function SkeletonBlock({ className = "", style }: { className?: string; style?: CSSProperties }) {
  return <span className={`rm2-shimmer block rounded-xl ${className}`} style={style} aria-hidden="true" />;
}

export function Panel({
  title,
  action,
  children,
  className = "",
  padded = true,
  id,
}: {
  title?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
  padded?: boolean;
  id?: string;
}) {
  return (
    <section className={`rm2-panel ${padded ? "rm2-panel--pad" : ""} ${className}`} id={id}>
      {(title || action) && (
        <header className="rm2-panel-head">
          {title && <h2 className="rm2-panel-title">{title}</h2>}
          {action}
        </header>
      )}
      {children}
    </section>
  );
}
