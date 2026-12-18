import { useEffect, useRef, useState } from "react";
import atlasUrl from "@/assets/bzb-sprite-atlas-6x6.webp";

/** The approved atlas: 6×6 cells of 320px, read left to right, top to bottom (the last cell is empty). */
const COLUMNS = 6;
const CELL = 320;
const FRAMES = 36;
const FPS = 16;
/** 36 frames at 16 FPS. The layer is gone by this time, counted from the first frame. */
export const INTRO_MS = 2_250;
/** The bee starts to take off on frame 30; the background clears with it. */
const TAKEOFF_MS = (30 * 1000) / FPS;
/** Past this the person may already be working, so a slow file is skipped instead of played late. */
const LOAD_BUDGET_MS = 600;
const SEEN_KEY = "bzb-intro-seen";

/** Fallback for a browser that refuses sessionStorage: at least once per app lifetime. */
let seenThisLoad = false;

function alreadySeen() {
  if (seenThisLoad) return true;
  try {
    return window.sessionStorage.getItem(SEEN_KEY) === "1";
  } catch {
    return false;
  }
}

function markSeen() {
  seenThisLoad = true;
  try {
    window.sessionStorage.setItem(SEEN_KEY, "1");
  } catch {
    // seenThisLoad covers it.
  }
}

/**
 * Whether this page load is the first opening of the front door: "/" with no
 * auth callback, payment return or history step, in a visible tab, with motion
 * allowed, once per tab session. Marks the opening handled either way.
 */
export function shouldPlayIntro(win: Window = window) {
  if (alreadySeen()) return false;
  markSeen();
  const { pathname, search, hash } = win.location;
  if (pathname !== "/" || search || hash) return false;
  if (win.document.visibilityState !== "visible") return false;
  if (win.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return false;
  const nav = win.performance?.getEntriesByType?.("navigation")[0] as PerformanceNavigationTiming | undefined;
  if (nav?.type === "back_forward") return false;
  return true;
}

/** Frame index for the time since the first frame. */
export const frameAt = (elapsedMs: number) => Math.floor((elapsedMs * FPS) / 1000);

/**
 * The BZB opening: the first B flips, the letters become a bee, the bee takes
 * off and uncovers the real page, which renders underneath from the start.
 * Decorative only: hidden from assistive tech, never takes focus or input.
 */
export default function BzbIntro() {
  const [playing, setPlaying] = useState(() => typeof window !== "undefined" && shouldPlayIntro());
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const backdropRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!playing) return;
    let frameRequest = 0;
    let cancelled = false;
    const stop = () => {
      cancelled = true;
      cancelAnimationFrame(frameRequest);
      setPlaying(false);
    };
    const onVisibility = () => { if (document.visibilityState !== "visible") stop(); };
    document.addEventListener("visibilitychange", onVisibility);

    const image = new Image();
    const budget = window.setTimeout(stop, LOAD_BUDGET_MS);
    image.onerror = stop;
    image.onload = () => {
      window.clearTimeout(budget);
      if (cancelled) return;
      const canvas = canvasRef.current;
      const context = canvas?.getContext("2d");
      if (!canvas || !context) { stop(); return; }
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      const size = canvas.clientWidth;
      canvas.width = Math.round(size * ratio);
      canvas.height = Math.round(size * ratio);
      context.imageSmoothingQuality = "high";

      let start = 0;
      let drawn = -1;
      const tick = (now: number) => {
        if (cancelled) return;
        if (!start) start = now;
        const elapsed = now - start;
        const frame = frameAt(elapsed);
        if (elapsed >= INTRO_MS || frame >= FRAMES) { stop(); return; }
        if (frame !== drawn) {
          drawn = frame;
          context.clearRect(0, 0, canvas.width, canvas.height);
          context.drawImage(image, (frame % COLUMNS) * CELL, Math.floor(frame / COLUMNS) * CELL, CELL, CELL, 0, 0, canvas.width, canvas.height);
        }
        if (backdropRef.current) {
          // Clears with the take-off, by time, so a dropped frame cannot leave it behind.
          const clearing = (elapsed - TAKEOFF_MS) / (INTRO_MS - TAKEOFF_MS);
          backdropRef.current.style.opacity = String(1 - Math.min(1, Math.max(0, clearing)));
        }
        frameRequest = requestAnimationFrame(tick);
      };
      frameRequest = requestAnimationFrame(tick);
    };
    image.src = atlasUrl;

    return () => {
      cancelled = true;
      cancelAnimationFrame(frameRequest);
      window.clearTimeout(budget);
      image.onload = null;
      image.onerror = null;
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [playing]);

  if (!playing) return null;
  return (
    <div aria-hidden="true" data-testid="bzb-intro" className="pointer-events-none fixed inset-0 z-[100] flex items-center justify-center">
      {/* Transparent until the first frame: a slow file never shows an empty cover. */}
      <div ref={backdropRef} className="absolute inset-0 bg-background" style={{ opacity: 0 }} />
      <canvas ref={canvasRef} className="relative aspect-square w-[min(72vw,320px)]" />
    </div>
  );
}
