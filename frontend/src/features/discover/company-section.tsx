"use client";

import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";

// Keep one observer for the board. Only the sections crossing the margin
// render again. There is no scroll handler and no persistent listing cache.
const listeners = new WeakMap<Element, (near: boolean) => void>();
let observer: IntersectionObserver | undefined;

function observe(section: Element, change: (near: boolean) => void) {
  observer ??= new IntersectionObserver((entries) => {
    for (const entry of entries)
      listeners.get(entry.target)?.(entry.isIntersecting);
  }, { rootMargin: "600px 0px" });
  listeners.set(section, change);
  observer.observe(section);
  return () => {
    observer?.unobserve(section);
    listeners.delete(section);
  };
}

/** Keep the measured space when a company is out of view, including above
 * the reader. Do not construct its cards or load logos until it is nearby. */
export function CompanySection({ id, name, virtual, initial, selected, estimate, children }: {
  id: string;
  name: string;
  virtual: boolean;
  initial: boolean;
  selected: boolean;
  estimate: number;
  children: () => ReactNode;
}) {
  const section = useRef<HTMLElement>(null);
  const [near, setNear] = useState(initial);
  const [focused, setFocused] = useState(false);
  const enter = useRef<"first" | "last" | null>(null);
  const observeScroll = virtual && typeof IntersectionObserver !== "undefined";
  const shown = !observeScroll || near || selected || focused;

  // On close the inspector must be able to return focus to the linked card,
  // even if it was opened by URL or with Next from another company.
  if (selected && !near) setNear(true);
  useEffect(() => {
    const node = section.current;
    if (!node || !observeScroll || selected) return;
    return observe(node, (inside) => {
      // Removing a focused card need not fire a blur event.
      if (!inside && !node.contains(document.activeElement)) setFocused(false);
      setNear(inside);
    });
  }, [observeScroll, selected]);

  useLayoutEffect(() => {
    if (!shown || !enter.current) return;
    const buttons = section.current?.querySelectorAll<HTMLElement>("button:enabled, a[href]");
    buttons?.[enter.current === "last" ? buttons.length - 1 : 0]?.focus();
    enter.current = null;
  }, [shown]);

  return (
    <section ref={section} className="discover-column" data-company-id={id}
      data-deferred={shown ? undefined : "true"}
      aria-label={`${name} opportunities`}
      style={shown ? undefined : { height: `var(--company-height, ${estimate}rem)` }}
      onFocusCapture={observeScroll ? () => setFocused(true) : undefined}
      onBlurCapture={observeScroll ? (event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false);
      } : undefined}
    >
      {shown ? children() : (
        <button type="button" className="visually-hidden"
          onFocus={(event) => {
            // Tabbing in either direction must work across an unmounted section.
            enter.current = event.relatedTarget instanceof Node &&
              (event.target.compareDocumentPosition(event.relatedTarget) & Node.DOCUMENT_POSITION_FOLLOWING)
              ? "last" : "first";
            setNear(true);
          }}
          onClick={() => { enter.current = "first"; setNear(true); }}>
          Show roles at {name}
        </button>
      )}
    </section>
  );
}
