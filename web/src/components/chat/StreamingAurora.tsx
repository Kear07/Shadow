"use client";

/**
 * StreamingAurora — Particle mesh background animation during model processing.
 *
 * Floating particles connected by lines when close enough — neural network / constellation
 * aesthetic. Uses Canvas 2D (lightweight, no WebGL needed). Colors adapt to the current theme
 * via CSS custom properties. Fades in when active, fades out before unmounting.
 *
 * GPU-friendly: single canvas, requestAnimationFrame, no DOM thrashing.
 */

import { useEffect, useState, useRef, memo, useCallback } from "react";

interface StreamingAuroraProps {
  /** Whether the aurora should be visible */
  active: boolean;
  /** Pause animations (keeps visible but frozen — saves GPU) */
  paused?: boolean;
}

/** Fade-out duration in ms */
const FADE_OUT_MS = 1200;
/** Max particles */
const PARTICLE_COUNT = 60;
/** Connection distance in px */
const CONNECT_DIST = 120;
/** Particle speed range */
const MIN_SPEED = 0.15;
const MAX_SPEED = 0.5;

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  opacity: number;
}

function createParticles(w: number, h: number): Particle[] {
  const particles: Particle[] = [];
  for (let i = 0; i < PARTICLE_COUNT; i++) {
    const angle = Math.random() * Math.PI * 2;
    const speed = MIN_SPEED + Math.random() * (MAX_SPEED - MIN_SPEED);
    particles.push({
      x: Math.random() * w,
      y: Math.random() * h,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      radius: 1 + Math.random() * 1.5,
      opacity: 0.3 + Math.random() * 0.5,
    });
  }
  return particles;
}

/** Read a CSS custom property as an rgb() value for canvas use */
function getCSSColor(el: HTMLElement, prop: string): string {
  const raw = getComputedStyle(el).getPropertyValue(prop).trim();
  // oklch(...) or rgb(...) — canvas handles both in modern browsers
  return raw || "rgb(100, 200, 150)";
}

function StreamingAuroraInner({ active, paused }: Readonly<StreamingAuroraProps>) {
  const [mounted, setMounted] = useState(false);
  const [visible, setVisible] = useState(false);
  const fadeOutTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const particlesRef = useRef<Particle[]>([]);
  const rafRef = useRef<number>(0);
  const pausedRef = useRef(paused);

  pausedRef.current = paused;

  useEffect(() => {
    if (active) {
      if (fadeOutTimer.current) {
        clearTimeout(fadeOutTimer.current);
        fadeOutTimer.current = null;
      }
      setMounted(true);
      requestAnimationFrame(() => setVisible(true));
    } else if (mounted) {
      setVisible(false);
      fadeOutTimer.current = setTimeout(() => {
        setMounted(false);
        fadeOutTimer.current = null;
      }, FADE_OUT_MS);
    }

    return () => {
      if (fadeOutTimer.current) {
        clearTimeout(fadeOutTimer.current);
        fadeOutTimer.current = null;
      }
    };
  }, [active]); // eslint-disable-line react-hooks/exhaustive-deps

  const animate = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    const particles = particlesRef.current;

    // Get theme color
    const primaryColor = getCSSColor(document.documentElement, "--color-primary");

    ctx.clearRect(0, 0, w, h);

    if (!pausedRef.current) {
      // Update positions
      for (const p of particles) {
        p.x += p.vx;
        p.y += p.vy;

        // Wrap around edges
        if (p.x < 0) p.x = w;
        if (p.x > w) p.x = 0;
        if (p.y < 0) p.y = h;
        if (p.y > h) p.y = 0;
      }
    }

    // Draw connections
    for (let i = 0; i < particles.length; i++) {
      for (let j = i + 1; j < particles.length; j++) {
        const dx = particles[i].x - particles[j].x;
        const dy = particles[i].y - particles[j].y;
        const dist = Math.sqrt(dx * dx + dy * dy);

        if (dist < CONNECT_DIST) {
          const alpha = (1 - dist / CONNECT_DIST) * 0.15;
          ctx.strokeStyle = primaryColor;
          ctx.globalAlpha = alpha;
          ctx.lineWidth = 0.5;
          ctx.beginPath();
          ctx.moveTo(particles[i].x, particles[i].y);
          ctx.lineTo(particles[j].x, particles[j].y);
          ctx.stroke();
        }
      }
    }

    // Draw particles
    for (const p of particles) {
      ctx.globalAlpha = p.opacity * 0.6;
      ctx.fillStyle = primaryColor;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.globalAlpha = 1;

    rafRef.current = requestAnimationFrame(animate);
  }, []);

  // Setup canvas and animation loop
  useEffect(() => {
    if (!mounted) return;

    const canvas = canvasRef.current;
    if (!canvas) return;

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio, 2);
      canvas.width = window.innerWidth * dpr;
      canvas.height = window.innerHeight * dpr;
      canvas.style.width = `${window.innerWidth}px`;
      canvas.style.height = `${window.innerHeight}px`;
      const ctx = canvas.getContext("2d");
      if (ctx) ctx.scale(dpr, dpr);
      // Regenerate particles on resize
      particlesRef.current = createParticles(window.innerWidth, window.innerHeight);
    };

    resize();
    window.addEventListener("resize", resize);

    rafRef.current = requestAnimationFrame(animate);

    return () => {
      window.removeEventListener("resize", resize);
      cancelAnimationFrame(rafRef.current);
    };
  }, [mounted, animate]);

  if (!mounted) return null;

  return (
    <canvas
      ref={canvasRef}
      className="fixed inset-0 pointer-events-none z-0"
      style={{
        opacity: visible ? 1 : 0,
        transition: `opacity ${FADE_OUT_MS}ms ease-out`,
      }}
      aria-hidden="true"
    />
  );
}

export const StreamingAurora = memo(StreamingAuroraInner);
