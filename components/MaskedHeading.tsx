'use client';

import React, { useEffect, useRef, useState } from 'react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';

gsap.registerPlugin(ScrollTrigger);

export interface MaskedHeadingProps {
  text: string;
  mediaType?: 'video' | 'image';
  src: string;
  poster?: string;
  fillScale?: number;
  parallax?: number;
  reveal?: 'scale' | 'fade' | 'slide' | 'none';
  trigger?: 'view' | 'mount';
  spotlight?: boolean;
  spotlightRadius?: number;
  outline?: boolean;
  className?: string;
  as?: 'h1' | 'h2' | 'h3';
  /** Optional external <video> element to reuse without initiating a second download. */
  externalVideoRef?: React.RefObject<HTMLVideoElement | null>;
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let current = words[0];

  for (let i = 1; i < words.length; i++) {
    const candidate = `${current} ${words[i]}`;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      lines.push(current);
      current = words[i];
    }
  }
  lines.push(current);
  return lines;
}

export default function MaskedHeading({
  text,
  mediaType = 'video',
  src,
  poster,
  fillScale = 1.3,
  parallax = 34,
  reveal = 'scale',
  trigger = 'view',
  spotlight = false,
  spotlightRadius = 180,
  outline = false,
  className = '',
  as: Tag = 'h1',
  externalVideoRef,
}: MaskedHeadingProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const headingRef = useRef<HTMLHeadingElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const internalVideoRef = useRef<HTMLVideoElement | null>(null);
  const imageRef = useRef<HTMLImageElement | null>(null);
  const posterImageRef = useRef<HTMLImageElement | null>(null);

  const parallaxOffsetRef = useRef<number>(0);
  const pointerRef = useRef<{ x: number; y: number; active: boolean }>({
    x: 0,
    y: 0,
    active: false,
  });
  const isVisibleRef = useRef<boolean>(true);
  const [size, setSize] = useState<{ width: number; height: number }>({
    width: 0,
    height: 0,
  });

  // Measure the real heading box so the canvas matches exact responsive font size & wrapping
  useEffect(() => {
    const el = headingRef.current;
    if (!el) return;

    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      const width = Math.ceil(rect.width);
      const height = Math.ceil(rect.height);
      if (width > 0 && height > 0) {
        setSize((prev) =>
          prev.width === width && prev.height === height ? prev : { width, height }
        );
      }
    };

    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(el);
    window.addEventListener('resize', updateSize, { passive: true });
    if (document.fonts?.ready) {
      void document.fonts.ready.then(updateSize);
    }

    return () => {
      ro.disconnect();
      window.removeEventListener('resize', updateSize);
    };
  }, [text, className]);

  // Load poster fallback image (and standalone image if mediaType === 'image')
  useEffect(() => {
    if (poster) {
      const pImg = new Image();
      pImg.crossOrigin = 'anonymous';
      pImg.src = poster;
      pImg.onload = () => {
        posterImageRef.current = pImg;
      };
    }

    if (mediaType === 'image') {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.src = src;
      img.onload = () => {
        imageRef.current = img;
      };
    }
  }, [mediaType, src, poster]);

  // GSAP reveal & parallax scroll choreography
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const ctx = gsap.context(() => {
      if (reveal !== 'none') {
        const fromVars: gsap.TweenVars =
          reveal === 'scale'
            ? { scale: 0.9, autoAlpha: 0 }
            : reveal === 'slide'
              ? { y: 40, autoAlpha: 0 }
              : { autoAlpha: 0 };

        const toVars: gsap.TweenVars = {
          scale: 1,
          y: 0,
          autoAlpha: 1,
          duration: 0.95,
          ease: 'power3.out',
        };

        if (trigger === 'view') {
          toVars.scrollTrigger = {
            trigger: container,
            start: 'top 92%',
            once: true,
          };
        }

        gsap.fromTo(container, fromVars, toVars);
      }

      if (parallax > 0) {
        const proxy = { offset: -parallax };
        parallaxOffsetRef.current = -parallax;
        gsap.to(proxy, {
          offset: parallax,
          ease: 'none',
          onUpdate: () => {
            parallaxOffsetRef.current = proxy.offset;
          },
          scrollTrigger: {
            trigger: container,
            start: 'top bottom',
            end: 'bottom top',
            scrub: true,
          },
        });
      }
    }, container);

    return () => {
      ctx.revert();
    };
  }, [reveal, trigger, parallax]);

  // Track visibility so canvas rAF stops completely when scrolled offscreen (0% idle CPU)
  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;

    const io = new IntersectionObserver(
      (entries) => {
        const visible = entries.some((entry) => entry.isIntersecting);
        isVisibleRef.current = visible;
        const internalVideo = internalVideoRef.current;
        if (mediaType === 'video' && !externalVideoRef && internalVideo) {
          if (visible) {
            void internalVideo.play().catch(() => {});
          } else {
            internalVideo.pause();
          }
        }
      },
      { rootMargin: '120px 0px' }
    );

    io.observe(el);
    return () => io.disconnect();
  }, [mediaType, externalVideoRef]);

  // Transparent cross-browser glyph masking via Canvas 2D (`source-in`)
  // Works reliably in Chrome, Safari (desktop & iOS), Firefox, and Edge over live video.
  useEffect(() => {
    const canvas = canvasRef.current;
    const heading = headingRef.current;
    if (!canvas || !heading || size.width === 0 || size.height === 0) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.ceil(size.width * dpr);
    canvas.height = Math.ceil(size.height * dpr);

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId: number | null = null;
    let disposed = false;

    const drawFrame = () => {
      if (disposed) return;

      if (isVisibleRef.current) {
        const cs = getComputedStyle(heading);
        const fontSize = parseFloat(cs.fontSize) || 64;
        const fontWeight = cs.fontWeight || '700';
        const fontFamily = cs.fontFamily || 'sans-serif';
        const lineHeight =
          cs.lineHeight === 'normal'
            ? fontSize * 1.05
            : parseFloat(cs.lineHeight) || fontSize * 1.05;
        const textAlign = cs.textAlign || 'left';

        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, size.width, size.height);

        ctx.font = `${fontWeight} ${fontSize}px ${fontFamily}`;
        ctx.textBaseline = 'top';

        const lines = wrapTextLines(ctx, text, size.width + 2);
        const totalTextHeight = lines.length * lineHeight;
        const startY = Math.max(0, (size.height - totalTextHeight) / 2);

        const getLineX = (line: string) => {
          const lineWidth = ctx.measureText(line).width;
          if (textAlign === 'center') return (size.width - lineWidth) / 2;
          if (textAlign === 'right') return size.width - lineWidth;
          return 0;
        };

        // 1. Draw solid white glyph mask
        ctx.globalCompositeOperation = 'source-over';
        ctx.fillStyle = '#ffffff';
        lines.forEach((line, idx) => {
          const y = startY + idx * lineHeight + (lineHeight - fontSize) * 0.4;
          ctx.fillText(line, getLineX(line), y);
        });

        // 2. Clip video/image strictly inside the letter shapes
        ctx.globalCompositeOperation = 'source-in';

        const sourceVideo = externalVideoRef?.current ?? internalVideoRef.current;
        const drawSource: CanvasImageSource | null =
          mediaType === 'image'
            ? imageRef.current
            : sourceVideo && sourceVideo.readyState >= 2
              ? sourceVideo
              : posterImageRef.current;

        const srcW =
          mediaType === 'image'
            ? imageRef.current?.naturalWidth || 0
            : sourceVideo && sourceVideo.readyState >= 2
              ? sourceVideo.videoWidth
              : posterImageRef.current?.naturalWidth || 0;
        const srcH =
          mediaType === 'image'
            ? imageRef.current?.naturalHeight || 0
            : sourceVideo && sourceVideo.readyState >= 2
              ? sourceVideo.videoHeight
              : posterImageRef.current?.naturalHeight || 0;

        if (drawSource && srcW > 0 && srcH > 0) {
          const coverScale = Math.max(size.width / srcW, size.height / srcH);
          const drawW = srcW * coverScale * fillScale;
          const drawH = srcH * coverScale * fillScale;
          const drawX = (size.width - drawW) / 2;
          const drawY = (size.height - drawH) / 2 + parallaxOffsetRef.current;

          ctx.save();
          ctx.filter = 'brightness(1.6) contrast(1.2) saturate(1.3)';
          ctx.drawImage(drawSource, drawX, drawY, drawW, drawH);
          ctx.restore();

          // Subtle crimson lift so dark regions of the footage remain rich inside the glyphs
          ctx.fillStyle = 'rgba(244, 0, 9, 0.28)';
          ctx.fillRect(0, 0, size.width, size.height);
        } else {
          // Subtle crimson-to-gold fallback gradient while media initializes
          const grad = ctx.createLinearGradient(0, 0, size.width, size.height);
          grad.addColorStop(0, '#ff3b30');
          grad.addColorStop(0.5, '#f40009');
          grad.addColorStop(1, '#ffffff');
          ctx.fillStyle = grad;
          ctx.fillRect(0, 0, size.width, size.height);
        }

        // 3. Optional cursor-tracked radial spotlight inside the letter shapes
        if (spotlight && pointerRef.current.active) {
          const { x, y } = pointerRef.current;
          const spot = ctx.createRadialGradient(
            x,
            y,
            0,
            x,
            y,
            spotlightRadius
          );
          spot.addColorStop(0, 'rgba(255, 255, 255, 0.92)');
          spot.addColorStop(0.45, 'rgba(255, 210, 180, 0.42)');
          spot.addColorStop(1, 'rgba(255, 255, 255, 0)');
          ctx.fillStyle = spot;
          ctx.fillRect(0, 0, size.width, size.height);
        }

        // 4. Optional crisp glyph outline stroke
        if (outline) {
          ctx.globalCompositeOperation = 'source-over';
          ctx.lineWidth = Math.max(1.2, fontSize * 0.018);
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.62)';
          lines.forEach((line, idx) => {
            const y = startY + idx * lineHeight + (lineHeight - fontSize) * 0.4;
            ctx.strokeText(line, getLineX(line), y);
          });
        }
      }

      rafId = window.requestAnimationFrame(drawFrame);
    };

    rafId = window.requestAnimationFrame(drawFrame);

    return () => {
      disposed = true;
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }
    };
  }, [
    text,
    mediaType,
    fillScale,
    spotlight,
    spotlightRadius,
    outline,
    size,
    externalVideoRef,
  ]);

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!spotlight || !containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    pointerRef.current = {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
      active: true,
    };
  };

  const handlePointerLeave = () => {
    pointerRef.current.active = false;
  };

  return (
    <div
      ref={containerRef}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      className="pointer-events-auto relative isolate inline-block w-full"
    >
      {/* Hidden standalone video source when not reusing an external video element */}
      {mediaType === 'video' && !externalVideoRef && (
        <video
          ref={internalVideoRef}
          src={src}
          poster={poster}
          muted
          playsInline
          loop
          autoPlay
          crossOrigin="anonymous"
          preload="auto"
          aria-hidden="true"
          className="pointer-events-none absolute h-0 w-0 opacity-0"
        />
      )}

      {/* Canvas rendering live video/image clipped cleanly inside glyph shapes */}
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-0 h-full w-full"
      />

      {/* Accessible selectable heading used for responsive measurement & screen readers */}
      <Tag
        ref={headingRef}
        className={`relative z-10 cursor-text text-transparent ${className}`}
        style={{ textShadow: 'none' }}
      >
        {text}
      </Tag>
    </div>
  );
}
