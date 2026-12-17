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
  hideOverlay?: boolean;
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
  const snapshotCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const lastSnapshotTimeRef = useRef<number>(0);
  const blobUrlsRef = useRef<(string | null)[]>([]);

  // Refs for 60fps rAF scrubbing without per-frame React state updates
  const targetProgressRef = useRef<number>(0);
  const currentProgressRef = useRef<number>(0);
  const durationsRef = useRef<number[]>(segments.map((s) => s.duration));
  const rafIdRef = useRef<number | null>(null);
  const activeSegmentRef = useRef<number>(0);

  const segmentCount = segments.length;
  const totalDuration = segments.reduce((acc, s) => acc + s.duration, 0);

  // React state only for discrete UI transitions (active chapter, theme)
  const [activeSegment, setActiveSegment] = useState<number>(0);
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

  // Sync metadata durations without blocking initial render
  useEffect(() => {
    if (segmentCount === 0) return;

    const cleanups: Array<() => void> = [];

    videoRefs.current.forEach((video, idx) => {
      if (!video) return;

      const handleLoadedMetadata = () => {
        if (Number.isFinite(video.duration) && video.duration > 0) {
          durationsRef.current[idx] = video.duration;
        }
        video.pause();
      };

      if (idx === 0 && video.readyState === 0) {
        video.load();
      }
      if (video.readyState >= 1) {
        handleLoadedMetadata();
      }

      video.addEventListener('loadedmetadata', handleLoadedMetadata);
      cleanups.push(() => {
        video.removeEventListener('loadedmetadata', handleLoadedMetadata);
      });
    });

    return () => {
      cleanups.forEach((fn) => fn());
    };
  }, [segmentCount]);

  // Sequential RAM-caching preloader: fetches each MP4 once into a Blob URL so
  // deployment scrubbing never triggers HTTP 206 Range round-trips to the CDN.
  useEffect(() => {
    if (segmentCount === 0) return;

    const controller = new AbortController();
    let cancelled = false;
    const createdUrls: string[] = [];

    const prefetchIntoRam = async () => {
      for (let i = 0; i < segmentCount; i++) {
        if (cancelled) break;
        if (blobUrlsRef.current[i]) continue;

        try {
          const res = await fetch(segments[i].src, {
            signal: controller.signal,
            cache: 'force-cache',
          });
          if (!res.ok || cancelled) continue;

          const blob = await res.blob();
          if (cancelled) break;

          const blobUrl = URL.createObjectURL(blob);
          createdUrls.push(blobUrl);
          blobUrlsRef.current[i] = blobUrl;

          const video = videoRefs.current[i];
          if (video) {
            const wasActive = activeSegmentRef.current === i;
            const savedTime = video.currentTime;
            video.src = blobUrl;
            video.preload = 'auto';
            video.load();

            if (wasActive && savedTime > 0) {
              const restoreTime = () => {
                video.currentTime = savedTime;
                video.removeEventListener('loadedmetadata', restoreTime);
              };
              video.addEventListener('loadedmetadata', restoreTime);
            }
          }
        } catch {
          // Ignore abort or network errors; video falls back to its direct URL
        }
      }
    };

    // Start background RAM caching right after initial paint
    const startTimer = window.setTimeout(() => {
      void prefetchIntoRam();
    }, 150);

    return () => {
      cancelled = true;
      window.clearTimeout(startTimer);
      controller.abort();
      createdUrls.forEach((url) => URL.revokeObjectURL(url));
    };
  }, [segmentCount, segments]);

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

      // Strict sequential visibility: only activeIdx (and immediate neighbor during crossfade) can be visible
      for (let i = 0; i < segmentCount; i++) {
        const video = videoRefs.current[i];
        const overlay = overlayRefs.current[i];
        const duration = durationsRef.current[i] || segments[i].duration;
        const maxTime = Math.max(0, duration - 0.04);

        let opacity = 0;

        if (i === nextActiveIdx) {
          // Active segment: fade in 0 -> 1 over [i - halfOverlap, i + halfOverlap]
          opacity =
            i === 0
              ? 1
              : clamp((scaled - (i - halfOverlap)) / overlap, 0, 1);
          if (i > 0 && video && video.readyState < 2) {
            opacity = 0;
          }
        } else if (i === nextActiveIdx - 1) {
          // Previous segment stays at 1 underneath until active segment is fully faded in and ready
          const activeVideo = videoRefs.current[nextActiveIdx];
          const activeFadeIn = clamp(
            (scaled - (nextActiveIdx - halfOverlap)) / overlap,
            0,
            1
          );
          const activeReady = activeVideo ? activeVideo.readyState >= 2 : false;
          opacity = activeFadeIn >= 1 && activeReady ? 0 : 1;
        } else if (
          i === nextActiveIdx + 1 &&
          scaled >= nextActiveIdx + 1 - halfOverlap
        ) {
          // Next segment begins fading in during the final halfOverlap of active segment
          opacity = clamp((scaled - (i - halfOverlap)) / overlap, 0, 1);
          if (video && video.readyState < 2) {
            opacity = 0;
          }
        }

        if (video) {
          const isNearActive = Math.abs(i - nextActiveIdx) <= 1;
          video.style.zIndex = String(i + 1);
          video.style.visibility =
            opacity > 0.001 || isNearActive ? 'visible' : 'hidden';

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

            // Periodically snapshot the active decoded frame to the underlay canvas
            // so fast mobile flicks never reveal a black background while buffering
            const now = performance.now();
            if (
              opacity >= 0.98 &&
              video.readyState >= 2 &&
              !video.seeking &&
              now - lastSnapshotTimeRef.current > 80 &&
              snapshotCanvasRef.current
            ) {
              lastSnapshotTimeRef.current = now;
              const canvas = snapshotCanvasRef.current;
              if (
                video.videoWidth > 0 &&
                video.videoHeight > 0 &&
                (canvas.width !== video.videoWidth ||
                  canvas.height !== video.videoHeight)
              ) {
                canvas.width = video.videoWidth;
                canvas.height = video.videoHeight;
              }
              const ctx = canvas.getContext('2d');
              if (ctx && canvas.width > 0 && canvas.height > 0) {
                ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
              }
            }
          } else {
            if (video.style.opacity !== '0') {
              video.style.opacity = '0';
              video.style.pointerEvents = 'none';
            }
            if (
              i === nextActiveIdx + 1 &&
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
    window.addEventListener('touchmove', handleScrollOrResize, {
      passive: true,
    });
    window.addEventListener('resize', handleScrollOrResize, {
      passive: true,
    });

    // Unlock active + next video loading on iOS Safari / mobile browsers on first touch
    const unlockMobileVideos = () => {
      const idx = activeSegmentRef.current;
      [idx, idx + 1].forEach((i) => {
        const v = videoRefs.current[i];
        if (v && v.readyState === 0) {
          v.preload = 'auto';
          v.load();
        }
      });
    };
    window.addEventListener('touchstart', unlockMobileVideos, {
      once: true,
      passive: true,
    });

    // Wake rAF immediately when a video finishes seeking or buffering its first frame
    const videos = videoRefs.current;
    videos.forEach((v) => {
      v?.addEventListener('seeked', scheduleFrame);
      v?.addEventListener('loadeddata', scheduleFrame);
    });

    scheduleFrame();

    return () => {
      window.removeEventListener('scroll', handleScrollOrResize);
      window.removeEventListener('touchmove', handleScrollOrResize);
      window.removeEventListener('resize', handleScrollOrResize);
      window.removeEventListener('touchstart', unlockMobileVideos);
      videos.forEach((v) => {
        v?.removeEventListener('seeked', scheduleFrame);
        v?.removeEventListener('loadeddata', scheduleFrame);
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

        {/* Mobile Chapter Pill (< md) */}
        {currentSegment && (
          <div className="neu-pill pointer-events-auto flex items-center gap-2 rounded-full px-3 py-1.5 md:hidden">
            <span
              className="font-mono text-[10px] font-semibold tracking-[0.18em]"
              style={{ color: 'var(--coca-red)' }}
            >
              {activeChapterLabel}/{totalChapterLabel}
            </span>
          </div>
        )}

        {/* Center Active Chapter Telemetry Pill (Desktop) */}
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
              className={`flex h-5 w-5 items-center justify-center rounded-full transition-all duration-300 ${theme === 'light' ? 'translate-x-6' : 'translate-x-0'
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

      {/* Single pinned viewport stage (dvh for mobile address-bar stability) */}
      <div className="sticky top-0 h-[100dvh] w-full overflow-hidden bg-black">
        {/* Last-good-frame canvas underlay prevents black flashes during fast mobile flicks */}
        <canvas
          ref={snapshotCanvasRef}
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-0 h-full w-full object-contain sm:object-cover"
        />

        {/* Stacked video layers: contain on portrait mobile so 16:9 subject isn't cropped, cover on larger screens */}
        {segments.map((segment, idx) => (
          <video
            key={segment.id}
            ref={(el) => {
              videoRefs.current[idx] = el;
            }}
            src={segment.src}
            poster={idx === 0 ? '/videos/poster-1.jpg' : undefined}
            muted
            playsInline
            preload={idx === 0 ? 'auto' : 'metadata'}
            aria-label={segment.title}
            className={`absolute inset-0 h-full w-full transform-gpu object-contain sm:object-cover will-change-[opacity] ${idx === 0 ? 'opacity-100' : 'pointer-events-none opacity-0'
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
            if (segment.hideOverlay) {
              return null;
            }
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
                className={`neu-card absolute inset-x-3 bottom-14 flex flex-col gap-2.5 rounded-2xl p-4 will-change-[opacity,transform] sm:inset-x-10 sm:bottom-16 sm:gap-3 sm:rounded-3xl sm:p-6 lg:inset-x-14 ${alignmentClasses} ${idx === 0 ? 'opacity-100' : 'pointer-events-none opacity-0'
                  }`}
              >
                {/* Crimson Accent + Eyebrow */}
                <div
                  className={`flex items-center gap-2.5 ${align === 'center'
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
                    className={`mt-1 flex flex-wrap gap-3 pt-1 ${align === 'center'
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
                    className={`font-mono text-[10px] font-semibold tracking-[0.18em] transition-all duration-300 ${isActive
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
                    className={`block rounded-full transition-all duration-300 ${isActive ? 'h-2.5 w-2.5 scale-110' : 'h-1.5 w-1.5 opacity-45 group-hover:opacity-90'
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
