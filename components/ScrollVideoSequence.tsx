'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';

export interface VideoCalloutMetric {
  label: string;
  value: string;
}

export interface VideoSegment {
  id: string;
  src: string;
  title: string;
  subtitle: string;
  duration: number;
  eyebrow?: string;
  align?: 'left' | 'center' | 'right';
  metrics?: VideoCalloutMetric[];
}

export interface ScrollVideoSequenceProps {
  segments: VideoSegment[];
  brandName?: string;
  brandTagline?: string;
  /** Lerp smoothing factor per frame (0 < factor <= 1). Higher = snappier. */
  lerpFactor?: number;
  /** Fractional overlap between adjacent segments for opacity crossfade (e.g., 0.06 = 6%). */
  crossfadeOverlap?: number;
}

type ThemeMode = 'dark' | 'light';

const DEFAULT_LERP_FACTOR = 0.28;
const DEFAULT_CROSSFADE_OVERLAP = 0.06;
const TIME_EPSILON = 0.004;

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

export default function ScrollVideoSequence({
  segments,
  brandName = 'Coca-Cola',
  brandTagline = 'Signature Series',
  lerpFactor = DEFAULT_LERP_FACTOR,
  crossfadeOverlap = DEFAULT_CROSSFADE_OVERLAP,
}: ScrollVideoSequenceProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const videoRefs = useRef<(HTMLVideoElement | null)[]>([]);
  const overlayRefs = useRef<(HTMLDivElement | null)[]>([]);
  const progressLineRef = useRef<HTMLDivElement | null>(null);
  const scrollHintRef = useRef<HTMLDivElement | null>(null);
  const timecodeRef = useRef<HTMLSpanElement | null>(null);

  // Refs for 60fps rAF scrubbing without per-frame React state updates
  const targetProgressRef = useRef<number>(0);
  const currentProgressRef = useRef<number>(0);
  const durationsRef = useRef<number[]>(segments.map((s) => s.duration));
  const rafIdRef = useRef<number | null>(null);
  const activeSegmentRef = useRef<number>(0);

  const segmentCount = segments.length;
  const totalDuration = segments.reduce((acc, s) => acc + s.duration, 0);

  // React state only for discrete UI transitions (loading overlay, active chapter, theme)
  const [activeSegment, setActiveSegment] = useState<number>(0);
  const [loadProgress, setLoadProgress] = useState<number>(
    segmentCount === 0 ? 100 : 0
  );
  const [isReady, setIsReady] = useState<boolean>(segmentCount === 0);
  const [theme, setTheme] = useState<ThemeMode>('dark');

  // Sync theme class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'light') {
      root.classList.remove('dark');
      root.classList.add('light');
    } else {
      root.classList.remove('light');
      root.classList.add('dark');
    }
  }, [theme]);

  const toggleTheme = () => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  };

  // Keep durationsRef in sync if segments prop changes
  useEffect(() => {
    durationsRef.current = segments.map((s, idx) => {
      const video = videoRefs.current[idx];
      if (video && Number.isFinite(video.duration) && video.duration > 0) {
        return video.duration;
      }
      return s.duration;
    });
  }, [segments]);

  // Track initial preloading & metadata readiness
  useEffect(() => {
    if (segmentCount === 0) return;

    let cancelled = false;
    const readyFlags = new Array<boolean>(segmentCount).fill(false);
    const metaFlags = new Array<boolean>(segmentCount).fill(false);

    const updateLoadingState = () => {
      if (cancelled) return;
      const metaCount = metaFlags.filter(Boolean).length;
      const readyCount = readyFlags.filter(Boolean).length;
      const pct = Math.round(
        ((metaCount * 0.4 + readyCount * 0.6) / segmentCount) * 100
      );
      setLoadProgress((prev) => Math.max(prev, pct));

      // Ready to scrub immediately once the first video has its first frame
      if (readyFlags[0] && metaFlags[0]) {
        setLoadProgress(100);
        setIsReady(true);
      }
    };

    const cleanups: Array<() => void> = [];

    videoRefs.current.forEach((video, idx) => {
      if (!video) return;

      const handleLoadedMetadata = () => {
        if (Number.isFinite(video.duration) && video.duration > 0) {
          durationsRef.current[idx] = video.duration;
        }
        metaFlags[idx] = true;
        video.pause();
        updateLoadingState();
      };

      const handleCanPlay = () => {
        readyFlags[idx] = true;
        video.pause();
        updateLoadingState();
      };

      // Only eagerly load the first video on mount so initial open is instant;
      // remaining videos start with metadata and upgrade progressively.
      if (idx === 0 && video.readyState === 0) {
        video.load();
      }
      if (video.readyState >= 1) {
        handleLoadedMetadata();
      }
      if (video.readyState >= 2) {
        handleCanPlay();
      }

      video.addEventListener('loadedmetadata', handleLoadedMetadata);
      video.addEventListener('loadeddata', handleCanPlay);
      video.addEventListener('canplay', handleCanPlay);

      cleanups.push(() => {
        video.removeEventListener('loadedmetadata', handleLoadedMetadata);
        video.removeEventListener('loadeddata', handleCanPlay);
        video.removeEventListener('canplay', handleCanPlay);
      });
    });

    // Short safety fallback so slow connections never stall initial render
    const fallbackTimer = window.setTimeout(() => {
      if (!cancelled) {
        setLoadProgress(100);
        setIsReady(true);
      }
    }, 1500);

    return () => {
      cancelled = true;
      window.clearTimeout(fallbackTimer);
      cleanups.forEach((fn) => fn());
    };
  }, [segmentCount]);

  // Progressively upgrade preload="auto" for active and neighboring segments
  useEffect(() => {
    if (!isReady) return;
    const start = Math.max(0, activeSegment - 1);
    const end = Math.min(segmentCount - 1, activeSegment + 2);
    for (let i = start; i <= end; i++) {
      const video = videoRefs.current[i];
      if (video && video.preload !== 'auto') {
        video.preload = 'auto';
      }
    }
  }, [activeSegment, isReady, segmentCount]);

  // Compute global scroll progress [0, 1] across the tall outer container
  const updateTargetScrollProgress = useCallback(() => {
    const container = containerRef.current;
    if (!container) return;

    const rect = container.getBoundingClientRect();
    const scrollableDistance = container.offsetHeight - window.innerHeight;
    if (scrollableDistance <= 0) {
      targetProgressRef.current = 0;
      return;
    }

    const scrolled = -rect.top;
    targetProgressRef.current = clamp(scrolled / scrollableDistance, 0, 1);
  }, []);

  // Main scroll listener + on-demand 60fps requestAnimationFrame lerp loop
  useEffect(() => {
    if (segmentCount === 0) return;

    const overlap = clamp(crossfadeOverlap, 0.01, 0.15);
    const halfOverlap = overlap / 2;

    const scheduleFrame = () => {
      if (rafIdRef.current === null) {
        rafIdRef.current = window.requestAnimationFrame(renderFrame);
      }
    };

    const renderFrame = () => {
      rafIdRef.current = null;
      const target = targetProgressRef.current;
      const prev = currentProgressRef.current;
      const diff = target - prev;

      const next =
        Math.abs(diff) < 0.0001 ? target : prev + diff * lerpFactor;
      currentProgressRef.current = next;

      let needsAnotherFrame = Math.abs(target - next) >= 0.0001;

      if (progressLineRef.current) {
        progressLineRef.current.style.transform = `scaleY(${next})`;
      }

      if (timecodeRef.current) {
        const elapsed = (next * totalDuration).toFixed(1).padStart(4, '0');
        timecodeRef.current.textContent = `${elapsed}s / ${totalDuration.toFixed(1)}s`;
      }

      if (scrollHintRef.current) {
        const hintOpacity = clamp(1 - next * 28, 0, 1);
        scrollHintRef.current.style.opacity = hintOpacity.toFixed(3);
      }

      const scaled = next * segmentCount;
      const nextActiveIdx = clamp(Math.floor(scaled), 0, segmentCount - 1);

      if (nextActiveIdx !== activeSegmentRef.current) {
        activeSegmentRef.current = nextActiveIdx;
        setActiveSegment(nextActiveIdx);
      }

      // Update each video's layered opacity, z-index, and scrubbed currentTime
      for (let i = 0; i < segmentCount; i++) {
        const video = videoRefs.current[i];
        const overlay = overlayRefs.current[i];
        const duration = durationsRef.current[i] || segments[i].duration;
        const maxTime = Math.max(0, duration - 0.04);

        const fadeIn =
          i === 0
            ? 1
            : clamp((scaled - (i - halfOverlap)) / overlap, 0, 1);

        let isCoveredByNext = false;
        if (i < segmentCount - 1) {
          const nextVideo = videoRefs.current[i + 1];
          const nextFadeIn = clamp(
            (scaled - (i + 1 - halfOverlap)) / overlap,
            0,
            1
          );
          const nextReady = !nextVideo || nextVideo.readyState >= 2;
          isCoveredByNext = nextFadeIn >= 1 && nextReady;
        }

        let opacity = isCoveredByNext ? 0 : fadeIn;

        if (i > 0 && video && video.readyState < 2) {
          opacity = 0;
        }

        if (video) {
          video.style.zIndex = String(i + 1);
          if (opacity > 0.001) {
            video.style.opacity = opacity.toFixed(4);
            video.style.pointerEvents = 'auto';

            const localProgress = clamp(scaled - i, 0, 1);
            const targetTime = clamp(localProgress * maxTime, 0, maxTime);

            if (
              video.readyState >= 1 &&
              Math.abs(video.currentTime - targetTime) > TIME_EPSILON
            ) {
              if (!video.seeking) {
                video.currentTime = targetTime;
              } else {
                needsAnotherFrame = true;
              }
            }
            if (!video.paused) {
              video.pause();
            }
          } else {
            if (video.style.opacity !== '0') {
              video.style.opacity = '0';
              video.style.pointerEvents = 'none';
            }
            if (
              i > 0 &&
              scaled >= i - 0.5 &&
              scaled < i &&
              video.readyState >= 1 &&
              !video.seeking &&
              Math.abs(video.currentTime) > TIME_EPSILON
            ) {
              video.currentTime = 0;
            }
            if (!video.paused) {
              video.pause();
            }
          }
        }

        // Sync overlay callout fade + subtle vertical slide with segment progress
        if (overlay) {
          const local = scaled - i;
          if (local > -0.05 && local < 1.05) {
            const enterAlpha =
              i === 0 && local < 0.15
                ? 1
                : clamp((local - 0.04) / 0.14, 0, 1);
            const exitAlpha =
              i === segmentCount - 1 && local > 0.85
                ? 1
                : clamp((0.96 - local) / 0.14, 0, 1);
            const calloutOpacity = Math.min(enterAlpha, exitAlpha);

            const enterSlide =
              i === 0 && local < 0.15
                ? 0
                : (1 - clamp((local - 0.04) / 0.18, 0, 1)) * 20;
            const exitSlide =
              i === segmentCount - 1 && local > 0.85
                ? 0
                : (1 - clamp((0.96 - local) / 0.18, 0, 1)) * -20;
            const translateY = enterSlide + exitSlide;

            overlay.style.opacity = calloutOpacity.toFixed(4);
            overlay.style.transform = `translate3d(0, ${translateY.toFixed(2)}px, 0)`;
            overlay.style.pointerEvents = calloutOpacity > 0.1 ? 'auto' : 'none';
          } else if (overlay.style.opacity !== '0') {
            overlay.style.opacity = '0';
            overlay.style.pointerEvents = 'none';
          }
        }
      }

      if (needsAnotherFrame) {
        scheduleFrame();
      }
    };

    const handleScrollOrResize = () => {
      updateTargetScrollProgress();
      scheduleFrame();
    };

    updateTargetScrollProgress();
    currentProgressRef.current = targetProgressRef.current;

    window.addEventListener('scroll', handleScrollOrResize, {
      passive: true,
    });
    window.addEventListener('resize', handleScrollOrResize, {
      passive: true,
    });

    // Wake rAF immediately when a video finishes seeking so consecutive frames never wait an extra tick
    const videos = videoRefs.current;
    videos.forEach((v) => {
      v?.addEventListener('seeked', scheduleFrame);
    });

    scheduleFrame();

    return () => {
      window.removeEventListener('scroll', handleScrollOrResize);
      window.removeEventListener('resize', handleScrollOrResize);
      videos.forEach((v) => {
        v?.removeEventListener('seeked', scheduleFrame);
      });
      if (rafIdRef.current !== null) {
        window.cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
    };
  }, [
    segmentCount,
    segments,
    totalDuration,
    lerpFactor,
    crossfadeOverlap,
    updateTargetScrollProgress,
  ]);

  const scrollToSegment = (index: number) => {
    const container = containerRef.current;
    if (!container) return;

    const scrollableDistance = container.offsetHeight - window.innerHeight;
    const containerTop =
      window.scrollY + container.getBoundingClientRect().top;
    const targetFraction = clamp((index + 0.15) / segmentCount, 0, 1);
    const targetY = containerTop + targetFraction * scrollableDistance;

    window.scrollTo({
      top: targetY,
      behavior: 'smooth',
    });
  };

  const currentSegment = segments[activeSegment];
  const activeChapterLabel = String(activeSegment + 1).padStart(2, '0');
  const totalChapterLabel = String(segmentCount).padStart(2, '0');

  return (
    <div
      ref={containerRef}
      className="relative h-[2100vh] w-full select-none"
      style={{ backgroundColor: 'var(--neu-bg)', color: 'var(--neu-text)' }}
    >
      {/* Minimalist Neumorphic Loading Overlay */}
      <div
        aria-hidden={isReady}
        className={`fixed inset-0 z-50 flex flex-col items-center justify-center transition-opacity duration-300 ${
          isReady ? 'pointer-events-none opacity-0' : 'opacity-100'
        }`}
        style={{ backgroundColor: 'var(--neu-bg)' }}
      >
        <div className="neu-card flex w-80 flex-col items-center gap-5 rounded-3xl p-8">
          <div className="flex items-center gap-2.5">
            <span
              className="h-2.5 w-2.5 rounded-full"
              style={{
                backgroundColor: 'var(--coca-red)',
                boxShadow: 'var(--coca-red-glow)',
              }}
            />
            <span className="text-sm font-semibold tracking-tight">
              {brandName}®
            </span>
          </div>
          <div className="neu-inset h-2.5 w-full overflow-hidden rounded-full p-0.5">
            <div
              className="h-full rounded-full transition-all duration-300 ease-out"
              style={{
                width: `${loadProgress}%`,
                backgroundColor: 'var(--coca-red)',
                boxShadow: 'var(--coca-red-glow)',
              }}
            />
          </div>
          <div className="flex w-full items-center justify-between font-mono text-[11px] uppercase tracking-[0.2em]">
            <span style={{ color: 'var(--neu-muted)' }}>Chilling Experience</span>
            <span className="tabular-nums">{loadProgress}%</span>
          </div>
        </div>
      </div>

      {/* Tactile Neumorphic Top Navigation Bar */}
      <header className="pointer-events-none fixed inset-x-0 top-4 z-30 mx-auto flex max-w-7xl items-center justify-between px-4 sm:top-6 sm:px-10 lg:px-14">
        {/* Brand Crest Pill */}
        <div className="neu-pill pointer-events-auto flex items-center gap-3 rounded-full px-4 py-2 sm:px-5 sm:py-2.5">
          <span
            className="h-2.5 w-2.5 rounded-full"
            style={{
              backgroundColor: 'var(--coca-red)',
              boxShadow: 'var(--coca-red-glow)',
            }}
          />
          <span className="text-sm font-bold tracking-tight sm:text-base">
            {brandName}
            <sup className="ml-0.5 text-[10px] font-medium opacity-75">®</sup>
          </span>
          <span
            className="hidden h-3.5 w-[1px] opacity-20 sm:block"
            style={{ backgroundColor: 'var(--neu-text)' }}
          />
          <span
            className="hidden font-mono text-[10px] uppercase tracking-[0.22em] sm:block"
            style={{ color: 'var(--neu-muted)' }}
          >
            {brandTagline}
          </span>
        </div>

        {/* Center Active Chapter Telemetry Pill */}
        {currentSegment && (
          <div className="neu-pill pointer-events-auto hidden items-center gap-3 rounded-full px-4 py-2 md:flex">
            <span
              className="font-mono text-[11px] font-semibold tracking-[0.2em]"
              style={{ color: 'var(--coca-red)' }}
            >
              {activeChapterLabel}/{totalChapterLabel}
            </span>
            <span
              className="h-3 w-[1px] opacity-20"
              style={{ backgroundColor: 'var(--neu-text)' }}
            />
            <span className="text-xs font-medium tracking-tight">
              {currentSegment.title}
            </span>
          </div>
        )}

        {/* Neumorphic Light / Dark Mode Switch */}
        <button
          type="button"
          onClick={toggleTheme}
          aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
          className="neu-pill pointer-events-auto flex items-center gap-2.5 rounded-full p-1.5 pr-3.5 transition-transform active:scale-95"
        >
          <span className="neu-inset relative flex h-7 w-13 items-center rounded-full p-1">
            <span
              className={`flex h-5 w-5 items-center justify-center rounded-full transition-all duration-300 ${
                theme === 'light' ? 'translate-x-6' : 'translate-x-0'
              }`}
              style={{
                backgroundColor:
                  theme === 'light' ? '#ffffff' : 'var(--coca-red)',
                boxShadow:
                  theme === 'light'
                    ? '0 2px 6px rgba(0,0,0,0.2)'
                    : 'var(--coca-red-glow)',
                color: theme === 'light' ? '#161618' : '#ffffff',
              }}
            >
              {theme === 'light' ? (
                <svg
                  className="h-3 w-3"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                >
                  <circle cx="12" cy="12" r="4" />
                  <path d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32 1.41 1.41M2 12h2m16 0h2M4.93 19.07l1.41-1.41m11.32-11.32 1.41-1.41" />
                </svg>
              ) : (
                <svg
                  className="h-3 w-3"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                >
                  <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
                </svg>
              )}
            </span>
          </span>
          <span
            className="font-mono text-[10px] font-medium uppercase tracking-[0.2em]"
            style={{ color: 'var(--neu-muted)' }}
          >
            {theme === 'dark' ? 'Dark' : 'Light'}
          </span>
        </button>
      </header>

      {/* Single pinned viewport stage */}
      <div className="sticky top-0 h-screen w-full overflow-hidden bg-black">
        {/* Stacked video layers */}
        {segments.map((segment, idx) => (
          <video
            key={segment.id}
            ref={(el) => {
              videoRefs.current[idx] = el;
            }}
            src={segment.src}
            muted
            playsInline
            preload={idx === 0 ? 'auto' : 'metadata'}
            aria-label={segment.title}
            className={`absolute inset-0 h-full w-full transform-gpu object-cover will-change-[opacity] ${
              idx === 0 ? 'opacity-100' : 'pointer-events-none opacity-0'
            }`}
          />
        ))}

        {/* Theme-aware atmospheric vignette */}
        <div
          aria-hidden="true"
          className="neu-vignette pointer-events-none absolute inset-0 z-10"
        />

        {/* Neumorphic Overlay Callout Cards for all 7 Coca-Cola Chapters */}
        <div className="pointer-events-none absolute inset-0 z-20 mx-auto max-w-7xl px-4 sm:px-10 lg:px-14">
          {segments.map((segment, idx) => {
            const align = segment.align ?? 'left';
            const alignmentClasses =
              align === 'center'
                ? 'items-center text-center mx-auto max-w-lg'
                : align === 'right'
                  ? 'items-end text-right ml-auto max-w-md'
                  : 'items-start text-left mr-auto max-w-md';

            return (
              <div
                key={segment.id}
                ref={(el) => {
                  overlayRefs.current[idx] = el;
                }}
                className={`neu-card absolute inset-x-4 bottom-14 flex flex-col gap-3 rounded-3xl p-5 will-change-[opacity,transform] sm:inset-x-10 sm:bottom-16 sm:p-6 lg:inset-x-14 ${alignmentClasses} ${
                  idx === 0 ? 'opacity-100' : 'pointer-events-none opacity-0'
                }`}
              >
                {/* Crimson Accent + Eyebrow */}
                <div
                  className={`flex items-center gap-2.5 ${
                    align === 'center'
                      ? 'justify-center'
                      : align === 'right'
                        ? 'justify-end'
                        : 'justify-start'
                  }`}
                >
                  <span
                    className="h-1.5 w-6 rounded-full"
                    style={{
                      backgroundColor: 'var(--coca-red)',
                      boxShadow: 'var(--coca-red-glow)',
                    }}
                  />
                  {segment.eyebrow && (
                    <span
                      className="font-mono text-[11px] font-semibold uppercase tracking-[0.26em]"
                      style={{ color: 'var(--neu-muted)' }}
                    >
                      {segment.eyebrow}
                    </span>
                  )}
                </div>

                <h2 className="text-2xl font-bold tracking-tight sm:text-3xl lg:text-4xl">
                  {segment.title}
                </h2>

                <p
                  className="text-sm leading-relaxed sm:text-base"
                  style={{ color: 'var(--neu-muted)' }}
                >
                  {segment.subtitle}
                </p>

                {segment.metrics && segment.metrics.length > 0 && (
                  <div
                    className={`mt-1 flex flex-wrap gap-3 pt-1 ${
                      align === 'center'
                        ? 'justify-center'
                        : align === 'right'
                          ? 'justify-end'
                          : 'justify-start'
                    }`}
                  >
                    {segment.metrics.map((metric) => (
                      <div
                        key={metric.label}
                        className="neu-inset flex flex-col gap-0.5 rounded-2xl px-4 py-2.5"
                      >
                        <span
                          className="font-mono text-[9px] font-semibold uppercase tracking-[0.22em]"
                          style={{ color: 'var(--neu-muted)' }}
                        >
                          {metric.label}
                        </span>
                        <span className="text-xs font-semibold tracking-tight sm:text-sm">
                          {metric.value}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Tactile Neumorphic Side Chapter Dock (01-07) */}
        <nav
          aria-label="Sequence chapters"
          className="neu-pill fixed right-4 top-1/2 z-30 hidden -translate-y-1/2 flex-col items-end gap-2.5 rounded-3xl px-3 py-4 sm:flex lg:right-7"
        >
          <div className="relative flex flex-col items-end gap-3 pr-3.5">
            {/* Recessed vertical progress track */}
            <div
              aria-hidden="true"
              className="neu-inset absolute bottom-1 right-0 top-1 w-[3px] overflow-hidden rounded-full"
            >
              <div
                ref={progressLineRef}
                className="h-full w-full origin-top rounded-full will-change-transform"
                style={{
                  transform: 'scaleY(0)',
                  backgroundColor: 'var(--coca-red)',
                  boxShadow: 'var(--coca-red-glow)',
                }}
              />
            </div>

            {segments.map((segment, idx) => {
              const isActive = idx === activeSegment;
              const labelNumber = String(idx + 1).padStart(2, '0');

              return (
                <button
                  key={segment.id}
                  type="button"
                  onClick={() => scrollToSegment(idx)}
                  aria-label={`Jump to chapter ${labelNumber}: ${segment.title}`}
                  aria-current={isActive ? 'step' : undefined}
                  className="group flex items-center gap-2.5 py-0.5 text-right focus:outline-none"
                >
                  <span
                    className={`font-mono text-[10px] font-semibold tracking-[0.18em] transition-all duration-300 ${
                      isActive
                        ? 'opacity-100'
                        : 'opacity-40 group-hover:opacity-100'
                    }`}
                    style={{
                      color: isActive ? 'var(--coca-red)' : 'var(--neu-muted)',
                    }}
                  >
                    {labelNumber}
                  </span>
                  <span
                    className={`block rounded-full transition-all duration-300 ${
                      isActive ? 'h-2.5 w-2.5 scale-110' : 'h-1.5 w-1.5 opacity-45 group-hover:opacity-90'
                    }`}
                    style={{
                      backgroundColor: isActive
                        ? 'var(--coca-red)'
                        : 'var(--neu-text)',
                      boxShadow: isActive ? 'var(--coca-red-glow)' : 'none',
                    }}
                  />
                </button>
              );
            })}
          </div>
        </nav>

        {/* Bottom Floating Telemetry & Scroll Prompt */}
        <div className="pointer-events-none fixed inset-x-0 bottom-4 z-30 mx-auto flex max-w-7xl items-center justify-between px-4 sm:bottom-6 sm:px-10 lg:px-14">
          <div className="neu-pill flex items-center gap-2.5 rounded-full px-3.5 py-1.5">
            <span
              className="h-1.5 w-1.5 rounded-full"
              style={{ backgroundColor: 'var(--coca-red)' }}
            />
            <span
              ref={timecodeRef}
              className="font-mono text-[10px] tabular-nums tracking-[0.14em]"
              style={{ color: 'var(--neu-muted)' }}
            >
              00.0s / {totalDuration.toFixed(1)}s
            </span>
          </div>

          <div
            ref={scrollHintRef}
            className="neu-pill flex items-center gap-2 rounded-full px-4 py-1.5 transition-opacity duration-300"
          >
            <span
              className="font-mono text-[10px] uppercase tracking-[0.24em]"
              style={{ color: 'var(--neu-muted)' }}
            >
              Scroll to pour
            </span>
            <span
              className="inline-block h-2 w-2 animate-bounce rounded-full"
              style={{ backgroundColor: 'var(--coca-red)' }}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
