"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";

import { formatCad } from "@/lib/format";

const REDUCED_MOTION = "(prefers-reduced-motion: reduce)";

function subscribeReducedMotion(onChange: () => void) {
  const query = window.matchMedia(REDUCED_MOTION);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

// True when the reader asked for less motion. Follows the setting live.
export function usePrefersReducedMotion() {
  return useSyncExternalStore(
    subscribeReducedMotion,
    () => window.matchMedia(REDUCED_MOTION).matches,
    () => false,
  );
}

// True once the element has scrolled into view; it never flips back.
export function useInView<T extends Element>() {
  const ref = useRef<T>(null);
  const [inView, setInView] = useState(false);

  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        setInView(true);
        observer.disconnect();
      },
      { rootMargin: "0px 0px -8% 0px" },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  return [ref, inView] as const;
}

// True while at least `threshold` of the element is on screen. Used to pause loops nobody can see.
export function useVisible<T extends Element>(threshold = 0.15) {
  const ref = useRef<T>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting), { threshold });
    observer.observe(element);
    return () => observer.disconnect();
  }, [threshold]);

  return [ref, visible] as const;
}

// Fades its content up the first time it is scrolled into view. `index` staggers siblings.
export function Reveal({
  children,
  index = 0,
  className = "",
  id,
}: {
  children: React.ReactNode;
  index?: number;
  className?: string;
  id?: string;
}) {
  const [ref, inView] = useInView<HTMLDivElement>();
  return (
    <div
      ref={ref}
      id={id}
      className={`reveal ${inView ? "is-in" : ""} ${className}`}
      style={{ "--i": index } as React.CSSProperties}
    >
      {children}
    </div>
  );
}

/*
 * Layers marked `data-depth="N"` inside the returned element drift up to N px
 * toward the pointer. Each frame eases 10% of the way to the target, a
 * critically damped follow: it never overshoots and can be redirected at any
 * moment. Fine pointers only, and off when reduced motion is on.
 */
export function usePointerParallax<T extends HTMLElement>() {
  const ref = useRef<T>(null);

  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    if (window.matchMedia(REDUCED_MOTION).matches || !window.matchMedia("(pointer: fine)").matches) return;

    const layers = Array.from(root.querySelectorAll<HTMLElement>("[data-depth]")).map((element) => ({
      element,
      depth: Number(element.dataset.depth) || 0,
    }));
    let targetX = 0;
    let targetY = 0;
    let x = 0;
    let y = 0;
    let frame = 0;

    function tick() {
      x += (targetX - x) * 0.1;
      y += (targetY - y) * 0.1;
      for (const layer of layers) {
        layer.element.style.transform = `translate3d(${(x * layer.depth).toFixed(2)}px, ${(y * layer.depth).toFixed(2)}px, 0)`;
      }
      const settled = Math.abs(targetX - x) < 0.001 && Math.abs(targetY - y) < 0.001;
      frame = settled ? 0 : requestAnimationFrame(tick);
    }
    function kick() {
      if (!frame) frame = requestAnimationFrame(tick);
    }
    function onMove(event: PointerEvent) {
      const rect = root!.getBoundingClientRect();
      targetX = ((event.clientX - rect.left) / rect.width) * 2 - 1;
      targetY = ((event.clientY - rect.top) / rect.height) * 2 - 1;
      kick();
    }
    function onLeave() {
      targetX = 0;
      targetY = 0;
      kick();
    }

    root.addEventListener("pointermove", onMove);
    root.addEventListener("pointerleave", onLeave);
    return () => {
      cancelAnimationFrame(frame);
      root.removeEventListener("pointermove", onMove);
      root.removeEventListener("pointerleave", onLeave);
    };
  }, []);

  return ref;
}

// A number that rolls up when it grows and down when it shrinks.
export function RollingNumber({ value, className = "" }: { value: number; className?: string }) {
  const [shown, setShown] = useState({ value, direction: 0 });
  if (shown.value !== value) {
    setShown({ value, direction: value > shown.value ? 1 : -1 });
  }
  const roll = shown.direction > 0 ? "roll-up" : shown.direction < 0 ? "roll-down" : "";
  return (
    <span className={"roll tabular-nums " + className}>
      <span key={value} className={roll}>
        {value}
      </span>
    </span>
  );
}

// Counts a dollar amount up from zero once `active`.
export function CountUp({ to, active, delay = 0 }: { to: number; active: boolean; delay?: number }) {
  const [value, setValue] = useState(0);

  useEffect(() => {
    if (!active) return;
    const reduce = window.matchMedia(REDUCED_MOTION).matches;
    const duration = reduce ? 1 : 1400;
    const start = performance.now() + (reduce ? 0 : delay);
    let frame = requestAnimationFrame(function tick(now) {
      const progress = Math.max(0, Math.min(1, (now - start) / duration));
      setValue(Math.round(to * (1 - Math.pow(1 - progress, 3))));
      if (progress < 1) frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  }, [active, to, delay]);

  return <>{formatCad(value).replace(/\.00$/, "")}</>;
}

// Jumps to a section of the page, gliding unless the reader prefers less motion.
export function scrollToSection(id: string, block: ScrollLogicalPosition = "start") {
  const reduce = window.matchMedia(REDUCED_MOTION).matches;
  document.getElementById(id)?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block });
}

// Click handler for an in-page link: glides to the section, then lights it up briefly so the eye
// finds where it landed. Modified clicks (new tab and so on) keep the browser's behaviour.
export function jumpTo(id: string) {
  return (event: React.MouseEvent) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
    const element = document.getElementById(id);
    if (!element) return;
    event.preventDefault();
    // A folded block opens first (synchronously), so the page below it is laid out for real.
    element.dispatchEvent(new CustomEvent("doc:open"));

    // Where the glide will stop: the block's top less its scroll margin, within the page's range.
    const margin = parseFloat(getComputedStyle(element).scrollMarginTop) || 0;
    const maxScroll = document.documentElement.scrollHeight - window.innerHeight;
    const target = Math.max(0, Math.min(maxScroll, window.scrollY + element.getBoundingClientRect().top - margin));
    scrollToSection(id);

    // Light it once it has arrived and stopped, or after a while if the reader scrolled elsewhere.
    // The tolerance covers blocks that are still sliding into place as they are revealed.
    const started = performance.now();
    let last = NaN;
    requestAnimationFrame(function wait(now) {
      const y = window.scrollY;
      const arrived = Math.abs(y - target) <= 32 && y === last;
      last = y;
      if (!arrived && now - started < 2500) {
        requestAnimationFrame(wait);
        return;
      }
      element.classList.remove("flash");
      void element.offsetWidth; // restart the animation
      element.classList.add("flash");
    });
  };
}

// The arrow that nudges forward when its `group` parent is hovered.
export function Arrow({ className = "" }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={"inline-block transition-transform duration-200 group-hover:translate-x-1 " + className}
    >
      →
    </span>
  );
}
