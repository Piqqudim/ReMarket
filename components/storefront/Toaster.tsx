"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { CheckCircle2, AlertCircle, X } from "lucide-react";

/**
 * Tiny event-driven toast system. Any component can call `showToast(...)`
 * without prop drilling or a context provider; a single <Toaster /> per page
 * renders them. Keeps the dense product grid free of inline status text.
 */

export type ToastInput = {
  kind?: "success" | "error" | "info";
  message: string;
  action?: { label: string; href: string };
};

type Toast = ToastInput & { id: number };

const TOAST_EVENT = "remarket-toast";

export function showToast(toast: ToastInput) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent<ToastInput>(TOAST_EVENT, { detail: toast }));
}

export default function Toaster() {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const nextId = useRef(1);

  useEffect(() => {
    function handle(event: Event) {
      const detail = (event as CustomEvent<ToastInput>).detail;
      if (!detail?.message) return;
      const id = nextId.current++;
      setToasts((current) => [...current.slice(-2), { ...detail, id }]);
      window.setTimeout(() => {
        setToasts((current) => current.filter((toast) => toast.id !== id));
      }, detail.action ? 5200 : 3200);
    }

    window.addEventListener(TOAST_EVENT, handle);
    return () => window.removeEventListener(TOAST_EVENT, handle);
  }, []);

  return (
    <div className="rm2-toaster" aria-live="polite" aria-atomic="false">
      {toasts.map((toast) => {
        const Icon = toast.kind === "error" ? AlertCircle : CheckCircle2;
        return (
          <div key={toast.id} role={toast.kind === "error" ? "alert" : "status"} className="rm2-toast" data-kind={toast.kind ?? "info"}>
            <Icon className="rm2-toast-icon" aria-hidden="true" />
            <span className="min-w-0 flex-1">{toast.message}</span>
            {toast.action && (
              <Link href={toast.action.href} className="rm2-toast-action">
                {toast.action.label}
              </Link>
            )}
            <button
              type="button"
              aria-label="Dismiss"
              className="rm2-toast-close"
              onClick={() => setToasts((current) => current.filter((item) => item.id !== toast.id))}
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
