"use client";

import { useEffect, useRef, useState } from "react";

import { ART, INK } from "./landing-art";

/*
 * Sova, the borrower's assistant: a little house with a face, drawn like the landing art (warm ink
 * line work over an offset "riso" blob, so the interface around it stays neutral).
 *
 * Micro-interactions, all off or reduced for prefers-reduced-motion:
 * - blinks at uneven intervals, sometimes twice
 * - eyes follow the pointer with a critically damped follow (never overshoots, redirectable any frame)
 * - moods: listening (leans in), thinking (ponders, chimney puffs), talking (mouth moves),
 *   happy (hops), shy and peek (eyes closed / one eye open, for password fields), worried (shakes)
 * - interactive faces lift on hover, squish on press, and wink with a burst of sparkles on click
 *
 * The SVG is drawn on a 64-unit grid; CSS transforms on its parts are in those units.
 */

export type FaceMood = "idle" | "listening" | "thinking" | "talking" | "happy" | "wink" | "shy" | "peek" | "worried";
export type Gaze = { x: number; y: number };

const REDUCED_MOTION = "(prefers-reduced-motion: reduce)";

// A rounded house: soft apex, soft eaves, round bottom corners.
const HOUSE =
  "M29.2 9.6a4 4 0 0 1 5.6 0L54.4 27a5 5 0 0 1 1.6 3.7V50a7 7 0 0 1-7 7H15a7 7 0 0 1-7-7V30.7A5 5 0 0 1 9.6 27Z";
// The same hand-cut circle as the landing art, behind the line work.
const BLOB =
  "M24.5 7.5c8.6.3 15.8 6.6 15.6 15.6-.2 9.4-7.1 17.7-16.6 17.4C14.4 40.2 7.6 33 7.9 24.2 8.2 14.6 15.4 7.2 24.5 7.5Z";

const SPARKS = [
  { x: -6, y: 10, color: ART.coral, size: 1 },
  { x: 68, y: 14, color: ART.blue, size: 0.85 },
  { x: 70, y: 50, color: ART.yellow, size: 1.1 },
  { x: -4, y: 52, color: INK, size: 0.75 },
];

function clamp(value: number, min = -1, max = 1) {
  return Math.max(min, Math.min(max, value));
}

export function AiFace({
  size = 32,
  mood = "idle",
  gaze,
  track = false,
  live = true,
  interactive = false,
  label,
  className = "",
}: {
  size?: number;
  mood?: FaceMood;
  // Where to look, -1..1 on each axis (left/up is negative). Overrides pointer tracking.
  gaze?: Gaze | null;
  // Follow the pointer around the page (fine pointers only).
  track?: boolean;
  // Blink and move. Off for faces repeated down a list, so only the current one is alive.
  live?: boolean;
  // Squish on press, wink and sparkle on click.
  interactive?: boolean;
  // Names the face for screen readers; without it the face is decorative.
  label?: string;
  className?: string;
}) {
  const rootRef = useRef<HTMLSpanElement>(null);
  const eyesRef = useRef<SVGGElement>(null);
  const kickRef = useRef<() => void>(() => {});
  const targetRef = useRef<{ gaze?: Gaze | null; mood: FaceMood }>({ gaze, mood });
  const cheerTimer = useRef(0);
  const [cheer, setCheer] = useState(false);
  const [burst, setBurst] = useState(0);

  // The eyes ease 16% of the way to their target each frame, and stop the loop once settled.
  useEffect(() => {
    const root = rootRef.current;
    const eyes = eyesRef.current;
    if (!root || !eyes) return;
    const reduce = window.matchMedia(REDUCED_MOTION).matches;
    const canTrack = live && track && !reduce && window.matchMedia("(pointer: fine)").matches;
    let pointerX: number | null = null;
    let pointerY = 0;
    let x = 0;
    let y = 0;
    let frame = 0;

    function target(): Gaze {
      const wanted = targetRef.current;
      if (wanted.gaze) return wanted.gaze;
      if (wanted.mood === "thinking") return { x: 0.7, y: -0.9 };
      if (canTrack && pointerX !== null) {
        const rect = root!.getBoundingClientRect();
        const reach = Math.max(180, rect.width * 2.5);
        return {
          x: clamp((pointerX - (rect.left + rect.width / 2)) / reach),
          y: clamp((pointerY - (rect.top + rect.height / 2)) / reach),
        };
      }
      return { x: 0, y: 0 };
    }
    function tick() {
      const goal = target();
      const ease = reduce || !live ? 1 : 0.16;
      x += (goal.x - x) * ease;
      y += (goal.y - y) * ease;
      eyes!.style.transform = `translate(${(x * 3).toFixed(2)}px, ${(y * 2.4).toFixed(2)}px)`;
      const settled = Math.abs(goal.x - x) < 0.002 && Math.abs(goal.y - y) < 0.002;
      frame = settled ? 0 : requestAnimationFrame(tick);
    }
    function kick() {
      if (!frame) frame = requestAnimationFrame(tick);
    }
    function onMove(event: PointerEvent) {
      pointerX = event.clientX;
      pointerY = event.clientY;
      kick();
    }

    kickRef.current = kick;
    if (canTrack) window.addEventListener("pointermove", onMove, { passive: true });
    kick();
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("pointermove", onMove);
      kickRef.current = () => {};
    };
  }, [live, track]);

  useEffect(() => {
    targetRef.current = { gaze, mood };
    kickRef.current();
  }, [gaze, mood]);

  // Blinks at uneven intervals; about one in five is a double blink.
  useEffect(() => {
    const root = rootRef.current;
    if (!root || !live) return;
    let timer = 0;
    function close(then: () => void) {
      root!.dataset.blink = "true";
      timer = window.setTimeout(() => {
        root!.dataset.blink = "false";
        then();
      }, 120);
    }
    function schedule() {
      timer = window.setTimeout(
        () => close(() => (Math.random() < 0.2 ? (timer = window.setTimeout(() => close(schedule), 140)) : schedule())),
        2200 + Math.random() * 3800,
      );
    }
    schedule();
    return () => {
      clearTimeout(timer);
      root.dataset.blink = "false";
    };
  }, [live]);

  useEffect(() => () => clearTimeout(cheerTimer.current), []);

  function onClick() {
    setBurst((count) => count + 1);
    setCheer(true);
    clearTimeout(cheerTimer.current);
    cheerTimer.current = window.setTimeout(() => setCheer(false), 950);
  }

  const shown: FaceMood = cheer ? "wink" : mood;
  const weight = size >= 56 ? 2.4 : size >= 30 ? 2.9 : 3.5;

  return (
    <span
      ref={rootRef}
      className={"ai-face " + className}
      data-mood={shown}
      data-interactive={interactive || undefined}
      data-blink="false"
      style={{ width: size, height: size }}
      onClick={interactive ? onClick : undefined}
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      <svg viewBox="0 0 64 64" width={size} height={size} fill="none" stroke={INK} strokeWidth={weight} strokeLinecap="round" strokeLinejoin="round">
        <g className="f-squish">
          <g className="f-body">
            <g className="f-anim">
              <g transform="translate(22 -4) scale(.92)">
                <path className="f-blob" d={BLOB} fill={ART.yellow} stroke="none" />
              </g>

              {/* Chimney puffs while thinking. */}
              <g className="f-smoke" stroke="none" fill="#d9d7d3">
                <circle cx="44.5" cy="6" r="2.4" style={{ "--i": 0 } as React.CSSProperties} />
                <circle cx="44.5" cy="6" r="2" style={{ "--i": 1 } as React.CSSProperties} />
                <circle cx="44.5" cy="6" r="1.6" style={{ "--i": 2 } as React.CSSProperties} />
              </g>
              <rect x="41" y="11" width="7.5" height="13" rx="1.6" fill="#fff" />
              <path d={HOUSE} fill="#fff" />

              <g className="f-face">
                <g className="f-cheeks" stroke="none" fill={ART.coral}>
                  <ellipse cx="18.5" cy="45.8" rx="3.4" ry="2.2" />
                  <ellipse cx="45.5" cy="45.8" rx="3.4" ry="2.2" />
                </g>

                <g ref={eyesRef} className="f-eyes">
                  <g className="f-eye f-eye-l" stroke="none">
                    <ellipse cx="24.5" cy="39" rx="2.9" ry="3.8" fill={INK} />
                    <circle cx="25.6" cy="37.5" r="1" fill="#fff" />
                  </g>
                  <g className="f-eye f-eye-r" stroke="none">
                    <ellipse cx="39.5" cy="39" rx="2.9" ry="3.8" fill={INK} />
                    <circle cx="40.6" cy="37.5" r="1" fill="#fff" />
                  </g>
                  {/* ^ ^ */}
                  <path className="f-arc f-happy-l" d="M21.6 40.2q2.9-4.2 5.8 0" />
                  <path className="f-arc f-happy-r" d="M36.6 40.2q2.9-4.2 5.8 0" />
                  {/* u u */}
                  <path className="f-arc f-closed-l" d="M21.6 38.6q2.9 3.4 5.8 0" />
                  <path className="f-arc f-closed-r" d="M36.6 38.6q2.9 3.4 5.8 0" />
                </g>

                <g className="f-mouth">
                  <path className="m-smile" d="M28.4 45.6q3.6 3.5 7.2 0" />
                  <ellipse className="m-open" cx="32" cy="47" rx="2.9" ry="2.5" fill={INK} stroke="none" />
                  <circle className="m-o" cx="33.6" cy="47.2" r="1.6" strokeWidth={weight * 0.8} />
                  <path className="m-worry" d="M28.8 48.2q3.2-2.8 6.4 0" />
                </g>
              </g>
            </g>
          </g>
        </g>

        {burst > 0 && (
          <g key={burst} className="f-burst" stroke="none">
            {SPARKS.map((spark, index) => (
              <path
                key={index}
                d={`M${spark.x} ${spark.y - 4}v8M${spark.x - 4} ${spark.y}h8`}
                stroke={spark.color}
                strokeWidth={2.4 * spark.size}
                style={{ "--i": index, "--tx": `${(spark.x - 32) * 0.18}px`, "--ty": `${(spark.y - 32) * 0.18}px` } as React.CSSProperties}
              />
            ))}
          </g>
        )}
      </svg>
    </span>
  );
}
