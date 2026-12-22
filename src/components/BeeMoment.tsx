import { useEffect, useRef, useState, type ReactNode } from "react";
import type { BeeSheet } from "@/lib/beeSheet";

const FPS = 24;
/** A file slower than this gives way to the still icon: the message must not wait for it. */
const LOAD_BUDGET_MS = 600;

/**
 * Plays a scene once and rests on its last frame. With reduced motion only the
 * last frame is drawn. Decorative: the text next to it carries the message.
 */
export default function BeeMoment({ sheet, fallback, className }: { sheet: BeeSheet; fallback: ReactNode; className?: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const context = canvasRef.current?.getContext("2d");
    if (!context) { setFailed(true); return; }
    const { url, columns, frames, width, height } = sheet;
    const last = frames - 1;
    const image = new Image();
    let request = 0;

    const draw = (frame: number) => {
      context.clearRect(0, 0, width, height);
      context.drawImage(image, (frame % columns) * width, Math.floor(frame / columns) * height, width, height, 0, 0, width, height);
    };
    const giveUp = () => { image.onload = null; setFailed(true); };
    const budget = window.setTimeout(giveUp, LOAD_BUDGET_MS);
    image.onerror = giveUp;
    image.onload = () => {
      window.clearTimeout(budget);
      if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) { draw(last); return; }
      let start: number | undefined;
      let drawn = -1;
      const tick = (now: number) => {
        start ??= now;
        const frame = Math.min(last, Math.floor(((now - start) * FPS) / 1000));
        if (frame !== drawn) draw(drawn = frame);
        if (frame < last) request = requestAnimationFrame(tick);
      };
      request = requestAnimationFrame(tick);
    };
    image.src = url;

    return () => {
      image.onload = null;
      image.onerror = null;
      window.clearTimeout(budget);
      cancelAnimationFrame(request);
    };
  }, [sheet]);

  if (failed) return <>{fallback}</>;
  return <canvas ref={canvasRef} width={sheet.width} height={sheet.height} aria-hidden="true" className={className} />;
}
