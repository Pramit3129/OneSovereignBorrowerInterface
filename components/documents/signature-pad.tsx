"use client";

import { Mr_Dafoe } from "next/font/google";
import { useEffect, useImperativeHandle, useRef, useState } from "react";

import type { SignatureMethod } from "@/lib/consent";

/*
 * Where the borrower signs: drawn with a mouse, finger or stylus, or typed (their name in a script
 * font) for anyone who can't draw, such as keyboard users. Either way the page sends a PNG, which
 * the server checks, fingerprints and places on the signed PDF.
 */

const script = Mr_Dafoe({ weight: "400", subsets: ["latin", "latin-ext"], display: "swap" });

const INK = "#111111";
// Below this much ink, in CSS pixels of stroke, a drawing is a slip rather than a signature.
const MIN_INK_LENGTH = 60;
const EXPORT_SCALE = 2;
const MAX_EXPORT_WIDTH = 1600;

type Point = { x: number; y: number; t: number; w: number };

export type SignaturePadHandle = {
  // The signature as a PNG data URL, or null when there is nothing to send.
  toPng(): Promise<string | null>;
  focus(): void;
};

function midpoint(a: Point, b: Point) {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

function distance(a: { x: number; y: number }, b: { x: number; y: number }) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

// Faster strokes come out thinner, like a pen; a stylus also uses its pressure.
function strokeWidth(previous: Point | null, x: number, y: number, t: number, pressure: number | null) {
  const base = pressure === null ? 1 : 0.55 + pressure * 0.9;
  if (!previous) return 2.6 * base;
  const speed = distance(previous, { x, y }) / Math.max(1, t - previous.t);
  const target = Math.min(3.4, Math.max(1.3, 3.4 - speed * 1.1)) * base;
  return previous.w * 0.65 + target * 0.35;
}

// One piece of a stroke: a curve between the midpoints around point `index`, so joins are smooth.
function drawPiece(context: CanvasRenderingContext2D, points: Point[], index: number) {
  const point = points[index];
  const before = points[index - 1];
  const start = index === 1 ? before : midpoint(points[index - 2], before);
  const end = midpoint(before, point);
  context.lineWidth = (before.w + point.w) / 2;
  context.beginPath();
  context.moveTo(start.x, start.y);
  context.quadraticCurveTo(before.x, before.y, end.x, end.y);
  context.stroke();
}

function drawTail(context: CanvasRenderingContext2D, points: Point[]) {
  const last = points[points.length - 1];
  if (points.length === 1) {
    context.beginPath();
    context.arc(last.x, last.y, last.w / 2, 0, Math.PI * 2);
    context.fill();
    return;
  }
  const from = midpoint(points[points.length - 2], last);
  context.lineWidth = last.w;
  context.beginPath();
  context.moveTo(from.x, from.y);
  context.lineTo(last.x, last.y);
  context.stroke();
}

function drawStroke(context: CanvasRenderingContext2D, points: Point[]) {
  for (let index = 1; index < points.length; index++) drawPiece(context, points, index);
  drawTail(context, points);
}

function prepare(context: CanvasRenderingContext2D) {
  context.strokeStyle = INK;
  context.fillStyle = INK;
  context.lineCap = "round";
  context.lineJoin = "round";
}

function inkLength(strokes: Point[][]) {
  let total = 0;
  for (const stroke of strokes) {
    for (let index = 1; index < stroke.length; index++) total += distance(stroke[index - 1], stroke[index]);
    if (stroke.length === 1) total += 2;
  }
  return total;
}

// The strokes cropped to their ink, at twice the size, on a transparent background.
function exportStrokes(strokes: Point[][]) {
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  for (const stroke of strokes) {
    for (const point of stroke) {
      left = Math.min(left, point.x - point.w);
      top = Math.min(top, point.y - point.w);
      right = Math.max(right, point.x + point.w);
      bottom = Math.max(bottom, point.y + point.w);
    }
  }
  const padding = 12;
  const width = right - left + padding * 2;
  const height = bottom - top + padding * 2;
  const scale = Math.min(EXPORT_SCALE, MAX_EXPORT_WIDTH / width);
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(width * scale);
  canvas.height = Math.ceil(height * scale);
  const context = canvas.getContext("2d");
  if (!context) return null;
  context.setTransform(scale, 0, 0, scale, (padding - left) * scale, (padding - top) * scale);
  prepare(context);
  for (const stroke of strokes) drawStroke(context, stroke);
  return canvas.toDataURL("image/png");
}

// The typed name drawn in the script font, as it shows on the pad.
async function exportTyped(name: string) {
  const size = 104;
  const font = `${size}px ${script.style.fontFamily}`;
  await document.fonts.load(font, name);
  const measure = document.createElement("canvas").getContext("2d");
  if (!measure) return null;
  measure.font = font;
  const width = Math.min(MAX_EXPORT_WIDTH, Math.ceil(measure.measureText(name).width) + 64);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = Math.round(size * 1.6);
  const context = canvas.getContext("2d");
  if (!context) return null;
  context.font = font;
  context.fillStyle = INK;
  context.textBaseline = "alphabetic";
  context.fillText(name, 32, Math.round(size * 1.1), width - 64);
  return canvas.toDataURL("image/png");
}

export function SignaturePad({
  ref,
  name,
  method,
  onMethodChange,
  onReadyChange,
  disabled = false,
  invalid = false,
  describedBy,
}: {
  ref?: React.Ref<SignaturePadHandle>;
  // The typed full name, used as the signature in Type mode.
  name: string;
  method: SignatureMethod;
  onMethodChange: (method: SignatureMethod) => void;
  // Whether there is enough of a signature to send.
  onReadyChange: (ready: boolean) => void;
  disabled?: boolean;
  invalid?: boolean;
  describedBy?: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const padRef = useRef<HTMLDivElement>(null);
  const strokes = useRef<Point[][]>([]);
  const current = useRef<Point[] | null>(null);
  const [hasInk, setHasInk] = useState(false);
  const [drawnEnough, setDrawnEnough] = useState(false);

  const typedName = name.trim();
  const ready = method === "DRAWN" ? drawnEnough : typedName.length >= 2;
  useEffect(() => onReadyChange(ready), [ready, onReadyChange]);

  // The canvas matches its box at the screen's pixel density, and keeps its strokes on resize.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || method !== "DRAWN") return;
    function fit() {
      if (!canvas) return;
      const box = canvas.getBoundingClientRect();
      const ratio = window.devicePixelRatio || 1;
      canvas.width = Math.round(box.width * ratio);
      canvas.height = Math.round(box.height * ratio);
      const context = canvas.getContext("2d");
      if (!context) return;
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      prepare(context);
      for (const stroke of strokes.current) drawStroke(context, stroke);
    }
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [method]);

  useImperativeHandle(ref, () => ({
    async toPng() {
      if (method === "TYPED") return typedName.length >= 2 ? exportTyped(typedName) : null;
      if (strokes.current.length === 0) return null;
      return exportStrokes(strokes.current);
    },
    focus() {
      padRef.current?.scrollIntoView({ block: "center", behavior: "smooth" });
      padRef.current?.querySelector<HTMLButtonElement>("button[aria-pressed='true']")?.focus({ preventScroll: true });
    },
  }));

  function pointAt(event: PointerEvent, previous: Point | null): Point {
    const box = canvasRef.current!.getBoundingClientRect();
    const x = event.clientX - box.left;
    const y = event.clientY - box.top;
    const pressure = event.pointerType === "pen" && event.pressure > 0 ? event.pressure : null;
    return { x, y, t: event.timeStamp, w: strokeWidth(previous, x, y, event.timeStamp, pressure) };
  }

  function onPointerDown(event: React.PointerEvent<HTMLCanvasElement>) {
    if (disabled || (event.pointerType === "mouse" && event.button !== 0)) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    current.current = [pointAt(event.nativeEvent, null)];
    setHasInk(true);
  }

  function onPointerMove(event: React.PointerEvent<HTMLCanvasElement>) {
    const points = current.current;
    const context = canvasRef.current?.getContext("2d");
    if (!points || !context) return;
    // The browser may group several pointer positions into one event; use them all for smoothness.
    const events = event.nativeEvent.getCoalescedEvents?.() ?? [event.nativeEvent];
    for (const each of events.length > 0 ? events : [event.nativeEvent]) {
      const previous = points[points.length - 1];
      const point = pointAt(each, previous);
      if (distance(previous, point) < 0.6) continue;
      points.push(point);
      drawPiece(context, points, points.length - 1);
    }
  }

  function onPointerEnd() {
    const points = current.current;
    const context = canvasRef.current?.getContext("2d");
    current.current = null;
    if (!points || !context) return;
    drawTail(context, points);
    strokes.current.push(points);
    setDrawnEnough(inkLength(strokes.current) >= MIN_INK_LENGTH);
  }

  function clear() {
    strokes.current = [];
    current.current = null;
    const canvas = canvasRef.current;
    canvas?.getContext("2d")?.clearRect(0, 0, canvas.width, canvas.height);
    setHasInk(false);
    setDrawnEnough(false);
  }

  const showClear = method === "DRAWN" ? hasInk : false;

  return (
    <div ref={padRef} className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-3">
        <span id="signature-label" className="text-sm font-medium">
          Signature
        </span>
        <div className="segmented" role="group" aria-label="How to sign">
          <button type="button" aria-pressed={method === "DRAWN"} disabled={disabled} onClick={() => onMethodChange("DRAWN")}>
            Draw
          </button>
          <button type="button" aria-pressed={method === "TYPED"} disabled={disabled} onClick={() => onMethodChange("TYPED")}>
            Type
          </button>
        </div>
      </div>

      <div className="signature-pad" data-invalid={invalid || undefined} data-disabled={disabled || undefined}>
        {method === "DRAWN" ? (
          <canvas
            ref={canvasRef}
            role="img"
            aria-labelledby="signature-label"
            aria-describedby={describedBy}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerEnd}
            onPointerCancel={onPointerEnd}
            onLostPointerCapture={onPointerEnd}
          />
        ) : (
          <p className={script.className + " signature-typed"} aria-hidden={typedName ? undefined : true}>
            {typedName}
          </p>
        )}
        <span className="signature-line" aria-hidden="true" />
        <span className="signature-x" aria-hidden="true">
          ×
        </span>
        {method === "DRAWN" && !hasInk && (
          <span className="signature-hint" aria-hidden="true">
            Sign here
          </span>
        )}
        {method === "TYPED" && !typedName && (
          <span className="signature-hint" aria-hidden="true">
            Type your full name above
          </span>
        )}
        {showClear && (
          <button type="button" onClick={clear} disabled={disabled} className="btn btn-ghost absolute top-2 right-2 text-[13px]">
            Clear
          </button>
        )}
      </div>
    </div>
  );
}
