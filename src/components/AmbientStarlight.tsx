import React, { useEffect, useRef } from 'react';

interface Particle {
  x: number;
  y: number;
  r: number;
  vx: number;
  vy: number;
  alpha: number;
  phase: number;
  kind: 'star' | 'mote' | 'bokeh';
}

/**
 * Lightweight 60fps HTML5 Canvas layer rendering faint stars, slowly drifting
 * golden dust motes, and soft out-of-focus bokeh orbs inside the radial canvas.
 */
export const AmbientStarlight: React.FC = () => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let rafId = 0;
    let w = 0;
    let h = 0;

    const particles: Particle[] = [];

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = Math.max(1, rect.width);
      h = Math.max(1, rect.height);
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();

    // Seed stars (26), golden dust motes (18), soft bokeh orbs (7)
    for (let i = 0; i < 26; i++) {
      particles.push({
        x: Math.random() * w,
        y: Math.random() * h,
        r: 0.6 + Math.random() * 1.1,
        vx: (Math.random() - 0.5) * 0.04,
        vy: -0.02 - Math.random() * 0.04,
        alpha: 0.2 + Math.random() * 0.55,
        phase: Math.random() * Math.PI * 2,
        kind: 'star',
      });
    }
    for (let i = 0; i < 18; i++) {
      particles.push({
        x: Math.random() * w,
        y: Math.random() * h,
        r: 1.2 + Math.random() * 1.8,
        vx: (Math.random() - 0.5) * 0.14,
        vy: -0.08 - Math.random() * 0.12,
        alpha: 0.35 + Math.random() * 0.5,
        phase: Math.random() * Math.PI * 2,
        kind: 'mote',
      });
    }
    for (let i = 0; i < 7; i++) {
      particles.push({
        x: Math.random() * w,
        y: Math.random() * h,
        r: 14 + Math.random() * 22,
        vx: (Math.random() - 0.5) * 0.08,
        vy: -0.03 - Math.random() * 0.06,
        alpha: 0.06 + Math.random() * 0.08,
        phase: Math.random() * Math.PI * 2,
        kind: 'bokeh',
      });
    }

    const draw = (time: number) => {
      ctx.clearRect(0, 0, w, h);

      for (const p of particles) {
        if (!reducedMotion) {
          p.x += p.vx;
          p.y += p.vy;
          if (p.y < -p.r * 2) p.y = h + p.r * 2;
          if (p.x < -p.r * 2) p.x = w + p.r * 2;
          if (p.x > w + p.r * 2) p.x = -p.r * 2;
        }

        const twinkle = 0.65 + 0.35 * Math.sin(time * 0.0014 + p.phase);
        const a = p.alpha * twinkle;

        if (p.kind === 'bokeh') {
          const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.r);
          g.addColorStop(0, `rgba(212, 148, 42, ${(a * 1.15).toFixed(3)})`);
          g.addColorStop(0.55, `rgba(124, 158, 78, ${(a * 0.55).toFixed(3)})`);
          g.addColorStop(1, 'rgba(212, 148, 42, 0)');
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
          ctx.fill();
        } else if (p.kind === 'mote') {
          ctx.fillStyle = `rgba(198, 139, 44, ${(a * 0.65).toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.fillStyle = `rgba(107, 142, 78, ${(a * 0.45).toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      if (!reducedMotion) {
        rafId = requestAnimationFrame(draw);
      }
    };

    rafId = requestAnimationFrame(draw);
    window.addEventListener('resize', resize);
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="absolute inset-0 w-full h-full pointer-events-none select-none"
    />
  );
};
