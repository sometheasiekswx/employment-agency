"use client";

import {
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type PointerEvent,
} from "react";

const dockQuery = "(max-width: 900px)";
const coarsePointerQuery = "(pointer: coarse)";
const reducedMotionQuery = "(prefers-reduced-motion: reduce)";
const dragSize = "--workspace-navigation-drag-size";
const tapSlop = 6;
const recentWindow = 100;
const sidebarMax = 272;
const sidebarLabelMin = 219;

type Sample = { position: number; time: number };
type Gesture = {
  handle: HTMLElement;
  pointerId: number;
  origin: number;
  crossOrigin: number;
  size: number;
  moved: boolean;
  samples: Sample[];
  stopListeningForEscape?: () => void;
};
type Settle = { from: number; velocity: number; animate: boolean };

function subscribeToDock(listener: () => void) {
  const query = window.matchMedia?.(dockQuery);
  query?.addEventListener("change", listener);
  return () => query?.removeEventListener("change", listener);
}

function subscribeToCoarsePointer(listener: () => void) {
  const query = window.matchMedia?.(coarsePointerQuery);
  query?.addEventListener("change", listener);
  return () => query?.removeEventListener("change", listener);
}

function hasCoarsePointer() {
  return window.matchMedia?.(coarsePointerQuery).matches ?? false;
}

function isDock() {
  return window.matchMedia?.(dockQuery).matches ?? false;
}

function sample(gesture: Gesture, position: number, time: number) {
  gesture.samples = gesture.samples.filter(
    (point) => time - point.time <= recentWindow,
  );
  gesture.samples.push({ position, time });
}

function releaseVelocity(gesture: Gesture) {
  const first = gesture.samples[0];
  const last = gesture.samples.at(-1);
  const duration = last ? last.time - first.time : 0;
  return last && duration > 0 ? (last.position - first.position) / duration : 0;
}

export function useWorkspaceNavigation() {
  const mobile = useSyncExternalStore(subscribeToDock, isDock, () => false);
  const coarsePointer = useSyncExternalStore(
    subscribeToCoarsePointer,
    hasCoarsePointer,
    () => false,
  );
  const sidebarMin = coarsePointer ? 88 : 80;
  const clampSidebarWidth = (width: number) =>
    Math.max(sidebarMin, Math.min(sidebarMax, width));
  const [dockExpanded, setDockExpanded] = useState(false);
  // The compact stop follows changes to the primary pointer.
  const [sidebarTarget, setSidebarTarget] = useState<number | null>(sidebarMax);
  const sidebarWidth = clampSidebarWidth(sidebarTarget ?? sidebarMin);
  const expanded = mobile ? dockExpanded : sidebarWidth > sidebarMin;
  const panel = useRef<HTMLElement>(null);
  const handle = useRef<HTMLElement>(null);
  const attachHandle = useCallback((element: HTMLElement | null) => {
    handle.current = element;
  }, []);
  const gesture = useRef<Gesture | null>(null);
  const animation = useRef<Animation | null>(null);
  const pending = useRef<Settle | null>(null);
  const suppressClick = useRef(false);

  const dimension = mobile ? "height" : "width";

  const settle = useCallback(
    ({ from, velocity, animate }: Settle) => {
      const element = panel.current;
      if (!element) return;
      element.style.removeProperty(dragSize);
      element.removeAttribute("data-dragging");
      if (
        !animate ||
        !element.animate ||
        window.matchMedia?.(reducedMotionQuery).matches
      )
        return;
      const to = element.getBoundingClientRect()[dimension];
      const travel = Math.abs(to - from);
      if (travel < 1) return;
      animation.current = element.animate(
        [{ [dimension]: `${from}px` }, { [dimension]: `${to}px` }],
        {
          duration: Math.max(
            145,
            Math.min(
              270,
              (150 + travel * 0.5) / (1 + Math.abs(velocity) * 0.45),
            ),
          ),
          easing: "cubic-bezier(0.23, 1, 0.32, 1)",
        },
      );
    },
    [dimension],
  );

  useLayoutEffect(() => {
    const next = pending.current;
    pending.current = null;
    if (next) settle(next);
  }, [dockExpanded, sidebarTarget, settle]);

  const releaseCapture = useCallback(() => {
    const active = gesture.current;
    gesture.current = null;
    active?.stopListeningForEscape?.();
    if (active?.handle.hasPointerCapture?.(active.pointerId)) {
      active.handle.releasePointerCapture(active.pointerId);
    }
  }, []);

  useLayoutEffect(() => {
    const motion = window.matchMedia?.(reducedMotionQuery);
    const updateMotion = () => {
      if (motion?.matches) animation.current?.cancel();
    };
    motion?.addEventListener("change", updateMotion);
    const element = panel.current;
    return () => {
      releaseCapture();
      animation.current?.cancel();
      pending.current = null;
      element?.style.removeProperty(dragSize);
      element?.removeAttribute("data-dragging");
      motion?.removeEventListener("change", updateMotion);
    };
  }, [mobile, releaseCapture, sidebarMin]);

  useLayoutEffect(() => {
    if (!mobile)
      handle.current?.setAttribute("aria-valuenow", String(sidebarWidth));
  }, [mobile, sidebarMin, sidebarWidth]);

  const changeSize = (
    next: boolean | number | null,
    { animate = true, velocity = 0 } = {},
  ) => {
    const element = panel.current;
    if (!element) return;
    const from = element.getBoundingClientRect()[dimension];
    animation.current?.cancel();
    releaseCapture();
    const options = { from, velocity, animate };
    const current = typeof next === "boolean" ? dockExpanded : sidebarTarget;
    if (typeof next !== "boolean") {
      handle.current?.setAttribute(
        "aria-valuenow",
        String(clampSidebarWidth(next ?? sidebarMin)),
      );
    }
    if (next === current) {
      settle(options);
      return;
    }
    pending.current = options;
    if (typeof next === "boolean") setDockExpanded(next);
    else setSidebarTarget(next);
  };

  const changeExpanded = (
    next: boolean,
    options?: { animate?: boolean; velocity?: number },
  ) => {
    changeSize(mobile ? next : next ? sidebarMax : null, options);
  };

  const cancelGesture = () => {
    if (!gesture.current) return false;
    suppressClick.current = true;
    changeSize(mobile ? dockExpanded : sidebarTarget);
    return true;
  };

  const positionOf = (event: PointerEvent<HTMLElement>) =>
    mobile ? -event.clientY : event.clientX;

  const move = (event: PointerEvent<HTMLElement>) => {
    const active = gesture.current;
    if (!active || event.pointerId !== active.pointerId) return;
    const position = positionOf(event);
    const delta = position - active.origin;
    const crossDelta =
      (mobile ? event.clientX : event.clientY) - active.crossOrigin;
    if (mobile) sample(active, position, event.timeStamp);
    if (Math.abs(delta) > tapSlop || (mobile && Math.abs(crossDelta) > tapSlop))
      active.moved = true;

    if (active.moved) {
      const size = mobile
        ? Math.max(0, active.size + delta)
        : clampSidebarWidth(active.size + delta);
      panel.current?.style.setProperty(dragSize, `${size}px`);
      if (!mobile) active.handle.setAttribute("aria-valuenow", String(size));
    }
    return active;
  };

  return {
    mobile,
    expanded,
    dockExpanded,
    sidebarWidth,
    sidebarMin,
    sidebarMax,
    panel,
    handle,
    attachHandle,
    changeExpanded,
    cancelGesture,
    handleEvents: {
      onPointerDown: (event: PointerEvent<HTMLElement>) => {
        if (
          !event.isPrimary ||
          event.button !== 0 ||
          gesture.current ||
          !panel.current
        )
          return;
        const size = panel.current.getBoundingClientRect()[dimension];
        animation.current?.cancel();
        suppressClick.current = false;
        panel.current.style.setProperty(dragSize, `${size}px`);
        panel.current.setAttribute("data-dragging", "");
        gesture.current = {
          handle: event.currentTarget,
          pointerId: event.pointerId,
          origin: positionOf(event),
          crossOrigin: mobile ? event.clientX : event.clientY,
          size,
          moved: false,
          samples: [{ position: positionOf(event), time: event.timeStamp }],
        };
        event.currentTarget.setPointerCapture?.(event.pointerId);
        if (!mobile) {
          // Touch may hold pointer capture before the separator receives focus.
          const ownerDocument = event.currentTarget.ownerDocument;
          const cancelOnEscape = (keyEvent: KeyboardEvent) => {
            if (keyEvent.key !== "Escape" || !cancelGesture()) return;
            keyEvent.preventDefault();
            keyEvent.stopPropagation();
          };
          ownerDocument.addEventListener("keydown", cancelOnEscape, true);
          gesture.current.stopListeningForEscape = () =>
            ownerDocument.removeEventListener("keydown", cancelOnEscape, true);
        }
      },
      onPointerMove: move,
      onPointerUp: (event: PointerEvent<HTMLElement>) => {
        const active = move(event);
        if (!active) return;
        if (!mobile) {
          if (!active.moved) {
            changeSize(sidebarTarget);
            return;
          }
          const width = clampSidebarWidth(
            active.size + positionOf(event) - active.origin,
          );
          const midpoint = (sidebarMin + sidebarLabelMin) / 2;
          const next =
            width < midpoint ? null : Math.max(sidebarLabelMin, width);
          changeSize(next);
          return;
        }
        // WebKit can omit the click after a tap on a moving sheet. Resolve the
        // pointer gesture on release and ignore its click if the browser sends one.
        suppressClick.current = true;
        const distance = positionOf(event) - active.origin;
        const velocity = releaseVelocity(active);
        const flick =
          Math.abs(distance) >= 16 &&
          Math.abs(velocity) >= 0.55 &&
          Math.sign(distance) === Math.sign(velocity);
        const element = panel.current;
        if (Math.abs(distance) <= tapSlop || !element) {
          changeExpanded(active.moved ? expanded : !expanded);
          return;
        }
        const style = getComputedStyle(element);
        const min = parseFloat(style.minHeight);
        const max = parseFloat(style.maxHeight);
        const midpoint = (min + max) / 2;
        const size = element.getBoundingClientRect()[dimension];
        const next = flick
          ? velocity > 0
          : Math.abs(size - midpoint) < 1 || !Number.isFinite(midpoint)
            ? expanded
            : size > midpoint;
        changeExpanded(next, { velocity });
      },
      onPointerCancel: (event: PointerEvent<HTMLElement>) => {
        if (gesture.current?.pointerId === event.pointerId) cancelGesture();
      },
      onLostPointerCapture: (event: PointerEvent<HTMLElement>) => {
        if (gesture.current?.pointerId === event.pointerId) cancelGesture();
      },
      onTouchEnd: (event: React.TouchEvent<HTMLElement>) => {
        // A compatibility click can land on a link that moved under the finger.
        if (mobile && suppressClick.current && event.touches.length === 0)
          event.preventDefault();
      },
      onClick: (event: React.MouseEvent<HTMLElement>) => {
        if (!mobile) return;
        if (event.detail === 0 || !suppressClick.current)
          changeExpanded(!expanded);
        suppressClick.current = false;
      },
      onKeyDown: (event: React.KeyboardEvent<HTMLElement>) => {
        if (mobile) {
          if (event.key === "ArrowUp" || event.key === "ArrowDown") {
            event.preventDefault();
            changeExpanded(event.key === "ArrowUp");
          }
          return;
        }
        if (gesture.current) return;
        switch (event.key) {
          case "ArrowLeft":
            event.preventDefault();
            changeSize(
              sidebarWidth <= sidebarLabelMin
                ? null
                : Math.max(sidebarLabelMin, sidebarWidth - 1),
            );
            break;
          case "ArrowRight":
            event.preventDefault();
            changeSize(
              Math.max(sidebarLabelMin, clampSidebarWidth(sidebarWidth + 1)),
            );
            break;
          case "Home":
          case "End":
            event.preventDefault();
            changeExpanded(event.key === "End");
            break;
          case "Enter":
          case " ":
            event.preventDefault();
            if (!event.repeat) changeExpanded(!expanded);
            break;
        }
      },
    },
  };
}
