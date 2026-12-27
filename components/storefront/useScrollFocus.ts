"use client";

import { useEffect, type RefObject } from "react";

/**
 * Mobile "scroll-focus" zoom.
 *
 * On touch devices there is no hover, so we give cards a gentle lift when they
 * settle in the middle band of the viewport. One IntersectionObserver is shared
 * by every card on the page (cheap on low-end Android), and the visual change
 * is pure CSS on `[data-focused="true"]` — transform/shadow only, so it never
 * triggers layout. A short CSS transition-delay creates the "pause" feel:
 * cards that fly past during a fast fling never animate.
 */

let sharedObserver: IntersectionObserver | null = null;
let observedCount = 0;

function shouldEnable(): boolean {
  if (typeof window === "undefined" || !("IntersectionObserver" in window)) return false;
  const coarse = window.matchMedia("(hover: none) and (pointer: coarse)").matches;
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  return coarse && !reduced;
}

function getObserver(): IntersectionObserver {
  if (!sharedObserver) {
    sharedObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          (entry.target as HTMLElement).dataset.focused = entry.isIntersecting
            ? "true"
            : "false";
        }
      },
      // Only a ~24% horizontal band through the middle of the screen counts.
      { rootMargin: "-38% 0px -38% 0px", threshold: 0 },
    );
  }
  return sharedObserver;
}

export function useScrollFocus<T extends HTMLElement>(ref: RefObject<T | null>) {
  useEffect(() => {
    const node = ref.current;
    if (!node || !shouldEnable()) return;

    const observer = getObserver();
    observer.observe(node);
    observedCount += 1;

    return () => {
      observer.unobserve(node);
      node.dataset.focused = "false";
      observedCount -= 1;
      if (observedCount <= 0 && sharedObserver) {
        sharedObserver.disconnect();
        sharedObserver = null;
        observedCount = 0;
      }
    };
  }, [ref]);
}
