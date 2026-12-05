"use client";

import { useEffect, useRef } from "react";

type Particle = {
  x: number;
  y: number;
  vy: number;
  vx: number;
  size: number;
  rot: number;
  vRot: number;
  kind: 0 | 1 | 2;
  colorIdx: 0 | 1 | 2 | 3;
  alpha: number;
};

const LIGHT_COLORS = [
  "79, 70, 229",   // indigo
  "147, 51, 234",  // purple
  "217, 119, 6",   // amber
  "2, 132, 199",   // sky
] as const;

const DARK_COLORS = [
  "165, 180, 252", // indigo-300
  "216, 180, 254", // purple-300
  "251, 191, 36",  // amber-400
  "56, 189, 248",  // sky-400
] as const;

function makeParticle(w: number, h: number, randomY: boolean): Particle {
  return {
    x: Math.random() * w,
    y: randomY ? Math.random() * h : -20 - Math.random() * 40,
    vy: 0.45 + Math.random() * 0.85,
    vx: (Math.random() - 0.5) * 0.35,
    size: 2.5 + Math.random() * 3.5,
    rot: Math.random() * Math.PI * 2,
    vRot: (Math.random() - 0.5) * 0.025,
    kind: (Math.floor(Math.random() * 3) as 0 | 1 | 2),
    colorIdx: (Math.floor(Math.random() * 4) as 0 | 1 | 2 | 3),
    alpha: 0.14 + Math.random() * 0.16,
  };
}

export function BackgroundLines() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduceMotion) return;

    let width = window.innerWidth;
    let height = window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    const resize = (): void => {
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();

    const count = Math.min(18, Math.max(9, Math.floor(width / 90)));
    const particles: Particle[] = Array.from({ length: count }, () => makeParticle(width, height, true));

    const pointer = { x: -9999, y: -9999, active: false };
    const onMove = (e: PointerEvent): void => {
      pointer.x = e.clientX;
      pointer.y = e.clientY;
      pointer.active = true;
    };
    const onLeave = (): void => {
      pointer.active = false;
    };

    window.addEventListener("resize", resize);
    window.addEventListener("pointermove", onMove, { passive: true });
    window.addEventListener("pointerleave", onLeave);

    let raf = 0;
    const draw = (): void => {
      if (!document.hidden) {
        ctx.clearRect(0, 0, width, height);
        const isDark = document.documentElement.classList.contains("dark");
        const palette = isDark ? DARK_COLORS : LIGHT_COLORS;

        for (let i = 0; i < particles.length; i++) {
          const p = particles[i];
          let boost = 0;

          if (pointer.active) {
            const dx = p.x - pointer.x;
            const dy = p.y - pointer.y;
            const distSq = dx * dx + dy * dy;
            const radius = 140;
            if (distSq < radius * radius && distSq > 1) {
              const dist = Math.sqrt(distSq);
              const force = (1 - dist / radius) * 1.8;
              p.x += (dx / dist) * force * 2.2;
              p.y += (dy / dist) * force * 1.4;
              p.rot += force * 0.08;
              boost = force * 0.35;
            }
          }

          p.x += p.vx + Math.sin(p.y * 0.015) * 0.22;
          p.y += p.vy + boost * 1.5;
          p.rot += p.vRot;

          if (p.y > height + 24 || p.x < -30 || p.x > width + 30) {
            particles[i] = makeParticle(width, height, false);
          }

          const rgb = palette[p.colorIdx];
          const alpha = Math.min(0.5, p.alpha + boost * 0.6);
          const s = p.size * (1 + boost * 0.65);

          ctx.save();
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot);
          ctx.fillStyle = `rgba(${rgb}, ${alpha})`;
          ctx.strokeStyle = `rgba(${rgb}, ${alpha})`;
          ctx.lineWidth = 1.4;

          if (p.kind === 0) {
            ctx.beginPath();
            ctx.moveTo(0, -s);
            ctx.lineTo(s * 0.32, -s * 0.32);
            ctx.lineTo(s, 0);
            ctx.lineTo(s * 0.32, s * 0.32);
            ctx.lineTo(0, s);
            ctx.lineTo(-s * 0.32, s * 0.32);
            ctx.lineTo(-s, 0);
            ctx.lineTo(-s * 0.32, -s * 0.32);
            ctx.closePath();
            ctx.fill();
          } else if (p.kind === 1) {
            ctx.beginPath();
            ctx.arc(0, 0, s * 0.55, 0, Math.PI * 2);
            ctx.stroke();
          } else {
            ctx.beginPath();
            ctx.roundRect(-s * 0.45, -s * 0.45, s * 0.9, s * 0.9, 2);
            ctx.fill();
          }
          ctx.restore();
        }
      }
      raf = requestAnimationFrame(draw);
    };

    raf = requestAnimationFrame(draw);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerleave", onLeave);
    };
  }, []);

  return <canvas ref={canvasRef} aria-hidden className="pointer-events-none fixed inset-0 z-0 h-full w-full" />;
}
