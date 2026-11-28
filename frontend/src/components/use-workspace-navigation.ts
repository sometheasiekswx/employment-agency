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
const reducedMotionQuery = "(prefers-reduced-motion: reduce)";
const dragSize = "--workspace-navigation-drag-size";
const tapSlop = 6;
const recentWindow = 100;

type Sample = { position: number; time: number };
type Gesture = {
  handle: HTMLButtonElement;
  pointerId: number;
  origin: number;
  crossOrigin: number;
  size: number;
  moved: boolean;
  samples: Sample[];
};
type Settle = { from: number; velocity: number; animate: boolean };

function subscribeToDock(listener: () => void) {
  const query = window.matchMedia?.(dockQuery);
  query?.addEventListener("change", listener);
  return () => query?.removeEventListener("change", listener);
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
  const [dockExpanded, setDockExpanded] = useState(false);
  const [sidebarExpanded, setSidebarExpanded] = useState(true);
  const expanded = mobile ? dockExpanded : sidebarExpanded;
  const panel = useRef<HTMLElement>(null);
  const handle = useRef<HTMLButtonElement>(null);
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
  }, [expanded, settle]);

  const releaseCapture = useCallback(() => {
    const active = gesture.current;
    gesture.current = null;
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
  }, [mobile, releaseCapture]);

  const changeExpanded = (
    next: boolean,
    { animate = true, velocity = 0 } = {},
  ) => {
    const element = panel.current;
    if (!element) return;
    const from = element.getBoundingClientRect()[dimension];
    animation.current?.cancel();
    releaseCapture();
    const options = { from, velocity, animate };
    if (next === expanded) {
      settle(options);
      return;
    }
    pending.current = options;
    if (mobile) setDockExpanded(next);
    else setSidebarExpanded(next);
  };

  const cancelGesture = () => {
    if (!gesture.current) return false;
    suppressClick.current = true;
    changeExpanded(expanded);
    return true;
  };

  const positionOf = (event: PointerEvent<HTMLButtonElement>) =>
    mobile ? -event.clientY : event.clientX;

  const move = (event: PointerEvent<HTMLButtonElement>) => {
    const active = gesture.current;
    if (!active || event.pointerId !== active.pointerId) return;
    const position = positionOf(event);
    const delta = position - active.origin;
    const crossDelta =
      (mobile ? event.clientX : event.clientY) - active.crossOrigin;
    sample(active, position, event.timeStamp);
    if (Math.abs(crossDelta) > tapSlop || Math.abs(delta) > tapSlop)
      active.moved = true;

    if (active.moved)
      panel.current?.style.setProperty(
        dragSize,
        `${Math.max(0, active.size + delta)}px`,
      );
    return active;
  };

  return {
    mobile,
    expanded,
    dockExpanded,
    sidebarExpanded,
    panel,
    handle,
    changeExpanded,
    cancelGesture,
    handleEvents: {
      onPointerDown: (event: PointerEvent<HTMLButtonElement>) => {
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
      },
      onPointerMove: move,
      onPointerUp: (event: PointerEvent<HTMLButtonElement>) => {
        const active = move(event);
        if (!active) return;
        suppressClick.current = active.moved;
        const distance = positionOf(event) - active.origin;
        const velocity = releaseVelocity(active);
        const flick =
          Math.abs(distance) >= 16 &&
          Math.abs(velocity) >= 0.55 &&
          Math.sign(distance) === Math.sign(velocity);
        const element = panel.current;
        if (Math.abs(distance) <= tapSlop || !element) {
          changeExpanded(expanded);
          return;
        }
        const style = getComputedStyle(element);
        const min = parseFloat(mobile ? style.minHeight : style.minWidth);
        const max = parseFloat(mobile ? style.maxHeight : style.maxWidth);
        const midpoint = (min + max) / 2;
        const size = element.getBoundingClientRect()[dimension];
        const next = flick
          ? velocity > 0
          : Math.abs(size - midpoint) < 1 || !Number.isFinite(midpoint)
            ? expanded
            : size > midpoint;
        changeExpanded(next, { velocity });
      },
      onPointerCancel: (event: PointerEvent<HTMLButtonElement>) => {
        if (gesture.current?.pointerId === event.pointerId) cancelGesture();
      },
      onLostPointerCapture: (event: PointerEvent<HTMLButtonElement>) => {
        if (gesture.current?.pointerId === event.pointerId) cancelGesture();
      },
      onClick: (event: React.MouseEvent<HTMLButtonElement>) => {
        if (event.detail === 0 || !suppressClick.current)
          changeExpanded(!expanded);
        suppressClick.current = false;
      },
      onKeyDown: (event: React.KeyboardEvent<HTMLButtonElement>) => {
        const increase = mobile ? "ArrowUp" : "ArrowRight";
        const decrease = mobile ? "ArrowDown" : "ArrowLeft";
        if (event.key === increase || event.key === decrease) {
          event.preventDefault();
          changeExpanded(event.key === increase);
        }
      },
    },
  };
}
