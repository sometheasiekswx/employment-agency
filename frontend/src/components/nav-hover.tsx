"use client";

import { useEffect, useRef } from "react";

function isBetweenControls(
  position: number,
  spans: [start: number, end: number][],
  gap: string,
) {
  let before = -Infinity;
  let after = Infinity;
  for (const [start, end] of spans) {
    if (end <= position) before = Math.max(before, end);
    if (start >= position) after = Math.min(after, start);
  }
  // Widths and wrapping can place unrelated controls on either side.
  return after - before <= parseFloat(gap) + 0.5;
}

function isInControlGap(
  group: HTMLElement,
  { clientX, clientY }: PointerEvent,
) {
  const boxes = Array.from(
    group.querySelectorAll(":scope > .nav-item"),
    (item) => item.getBoundingClientRect(),
  );
  const { columnGap, rowGap } = getComputedStyle(group);
  return (
    isBetweenControls(
      clientX,
      boxes
        .filter(({ top, bottom }) => top <= clientY && clientY <= bottom)
        .map(({ left, right }) => [left, right]),
      columnGap,
    ) ||
    isBetweenControls(
      clientY,
      boxes
        .filter(({ left, right }) => left <= clientX && clientX <= right)
        .map(({ top, bottom }) => [top, bottom]),
      rowGap,
    )
  );
}

/** Moves one decorative layer behind a group of native links or buttons. */
export function NavHover() {
  const layerRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const layer = layerRef.current;
    const group = layer?.parentElement;
    if (!layer || !group || typeof PointerEvent === "undefined") return;

    let hoveredItem: HTMLElement | null = null;

    const positionLayer = (animate: boolean) => {
      if (!hoveredItem) return;
      const itemBounds = hoveredItem.getBoundingClientRect();
      const groupBounds = group.getBoundingClientRect();
      const x = itemBounds.left - groupBounds.left;
      const y = itemBounds.top - groupBounds.top;
      layer.toggleAttribute("data-moving", animate);
      layer.style.transform = `translate(${x}px, ${y}px)`;
      layer.style.width = `${itemBounds.width}px`;
      layer.style.height = `${itemBounds.height}px`;
    };

    const clearHover = () => {
      hoveredItem = null;
      layer.removeAttribute("data-visible");
    };

    const updateHover = (event: PointerEvent) => {
      if (event.pointerType === "touch") {
        clearHover();
        return;
      }
      const target = event.target;
      const item =
        target instanceof Element
          ? target.closest<HTMLElement>(".nav-item")
          : null;
      const nextItem = item?.parentElement === group ? item : null;
      if (nextItem === hoveredItem) return;
      if (!nextItem) {
        if (!isInControlGap(group, event)) clearHover();
        return;
      }
      const animate = hoveredItem !== null;
      hoveredItem = nextItem;
      positionLayer(animate);
      layer.setAttribute("data-visible", "");
    };

    const clearOnContact = (event: PointerEvent) => {
      if (event.pointerType !== "mouse") clearHover();
    };
    const observer =
      typeof ResizeObserver === "undefined"
        ? undefined
        : new ResizeObserver(() => positionLayer(false));
    observer?.observe(group);
    group.querySelectorAll(":scope > .nav-item").forEach((item) => {
      observer?.observe(item);
    });
    group.setAttribute("data-nav-hover-ready", "");
    group.addEventListener("pointermove", updateHover);
    group.addEventListener("pointerleave", clearHover);
    group.addEventListener("pointercancel", clearHover);
    group.addEventListener("pointerdown", clearOnContact);

    return () => {
      observer?.disconnect();
      clearHover();
      group.removeAttribute("data-nav-hover-ready");
      group.removeEventListener("pointermove", updateHover);
      group.removeEventListener("pointerleave", clearHover);
      group.removeEventListener("pointercancel", clearHover);
      group.removeEventListener("pointerdown", clearOnContact);
    };
  }, []);

  return <span ref={layerRef} className="nav-hover" aria-hidden="true" />;
}
