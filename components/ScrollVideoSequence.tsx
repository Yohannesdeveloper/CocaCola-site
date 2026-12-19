'use client';

import React, { useEffect, useRef, useState } from 'react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';

gsap.registerPlugin(ScrollTrigger);

export interface VideoCalloutMetric {
  label: string;
  value: string;
}

export interface VideoSection {
  id: string;
  navLabel: string;
  eyebrow: string;
  title: string;
  subtitle: string;
  /** Start time in seconds within the video (e.g. 0, 5, 10...) */
  startTime: number;
  /** End time in seconds within the video (e.g. 5, 10, 15...) */
  endTime: number;
  align?: 'left' | 'center' | 'right';
  metrics?: VideoCalloutMetric[];
}

export interface ScrollVideoSequenceProps {
  videoSrc: string;
  posterSrc?: string;
  sections: VideoSection[];
  brandName?: string;
  brandTagline?: string;
}

type ThemeMode = 'dark' | 'light';

// ~half a frame at 24fps: avoids redundant seeks while staying frame-accurate
const TIME_EPSILON = 0.02;

export default function ScrollVideoSequence({
  videoSrc,
  posterSrc,
  sections,
  brandName = 'Coca-Cola',
  brandTagline = 'Signature Series',
}: ScrollVideoSequenceProps) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const sectionsWrapperRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const snapshotCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const sectionRefs = useRef<(HTMLElement | null)[]>([]);
  const cardRefs = useRef<(HTMLDivElement | null)[]>([]);
  const progressBarRef = useRef<HTMLDivElement | null>(null);
  const timecodeRef = useRef<HTMLSpanElement | null>(null);
  const bufferLabelRef = useRef<HTMLSpanElement | null>(null);

  const targetTimeRef = useRef<number>(0);
  const durationRef = useRef<number>(
    sections[sections.length - 1]?.endTime ?? 40
  );
  const isSwappingRef = useRef<boolean>(false);
  const unlockedRef = useRef<boolean>(false);

  const [activeSection, setActiveSection] = useState<number>(0);
  const [videoDuration, setVideoDuration] = useState<number>(
    sections[sections.length - 1]?.endTime ?? 40
  );
  const [theme, setTheme] = useState<ThemeMode>('dark');

  const sectionCount = sections.length;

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

  // GSAP ScrollTrigger scrub controller + background RAM Blob caching (zero blink swap)
  useEffect(() => {
    const video = videoRef.current;
    const canvas = snapshotCanvasRef.current;
    const root = rootRef.current;
    const wrapper = sectionsWrapperRef.current;
    if (!video || !root || !wrapper || sectionCount === 0) return;

    let cancelled = false;
    let objectUrl: string | null = null;
    const controller = new AbortController();

    const syncVideoTime = () => {
      if (isSwappingRef.current) return;
      const target = targetTimeRef.current;
      if (
        video.readyState >= 1 &&
        !video.seeking &&
        Math.abs(video.currentTime - target) > TIME_EPSILON
      ) {
        video.currentTime = target;
      }
      if (!video.paused) {
        video.pause();
      }
    };

    const drawSnapshot = () => {
      if (!canvas || video.readyState < 2 || video.videoWidth === 0) return false;
      if (
        canvas.width !== video.videoWidth ||
        canvas.height !== video.videoHeight
      ) {
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
      }
      const ctx = canvas.getContext('2d');
      if (!ctx) return false;
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      canvas.style.opacity = '1';
      return true;
    };

    const hideSnapshot = () => {
      if (canvas) {
        canvas.style.opacity = '0';
      }
    };

    // Unlock hardware video decoding on iOS Safari / mobile Chrome (muted play -> pause)
    const unlockDecoder = () => {
      if (unlockedRef.current || isSwappingRef.current) return;
      const playPromise = video.play();
      if (playPromise !== undefined) {
        playPromise
          .then(() => {
            unlockedRef.current = true;
            video.pause();
            syncVideoTime();
          })
          .catch(() => {
            // Autoplay blocked until first user interaction; retry on pointerdown/touchstart
          });
      }
    };

    const handleLoadedMetadata = () => {
      if (Number.isFinite(video.duration) && video.duration > 0) {
        durationRef.current = video.duration;
        setVideoDuration(video.duration);
        video.pause();
        syncVideoTime();
      }
    };

    const handleLoadedData = () => {
      video.pause();
      syncVideoTime();
      if (!isSwappingRef.current) {
        hideSnapshot();
      }
    };

    const handleSeeked = () => {
      syncVideoTime();
    };

    if (video.readyState >= 1) {
      handleLoadedMetadata();
    }
    if (video.readyState >= 2) {
      handleLoadedData();
    }

    video.addEventListener('loadedmetadata', handleLoadedMetadata);
    video.addEventListener('loadeddata', handleLoadedData);
    video.addEventListener('seeked', handleSeeked);
    window.addEventListener('touchstart', unlockDecoder, {
      once: true,
      passive: true,
    });
    window.addEventListener('pointerdown', unlockDecoder, {
      once: true,
      passive: true,
    });

    unlockDecoder();

    // Background RAM cache: fetches the single short-GOP MP4 once into a Blob URL so
    // forward & backward scrubbing runs in pure RAM (<1ms) on Vercel and mobile.
    const cacheVideoInRam = async () => {
      try {
        const res = await fetch(videoSrc, {
          signal: controller.signal,
          cache: 'force-cache',
        });
        if (!res.ok || cancelled) return;

        const totalBytes = Number(res.headers.get('content-length') || 0);
        let blob: Blob;

        if (res.body && totalBytes > 0) {
          const reader = res.body.getReader();
          const chunks: Uint8Array[] = [];
          let received = 0;

          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            if (cancelled) {
              reader.cancel().catch(() => {});
              return;
            }
            chunks.push(value);
            received += value.byteLength;
            if (bufferLabelRef.current) {
              const pct = Math.min(99, Math.round((received / totalBytes) * 100));
              bufferLabelRef.current.textContent = `Optimizing ${pct}%`;
            }
          }
          blob = new Blob(chunks as BlobPart[], { type: 'video/mp4' });
        } else {
          blob = await res.blob();
        }

        if (cancelled) return;

        objectUrl = URL.createObjectURL(blob);
        const savedTime = targetTimeRef.current || video.currentTime || 0;

        // Hold exact current frame on canvas during the one-time source swap (zero black blink)
        isSwappingRef.current = true;
        drawSnapshot();

        const onBlobMeta = () => {
          if (cancelled) return;
          if (Number.isFinite(video.duration) && video.duration > 0) {
            durationRef.current = video.duration;
            setVideoDuration(video.duration);
          }
          const maxTime = Math.max(0, (durationRef.current || 40) - 0.05);
          const restoreTarget = Math.min(Math.max(savedTime, 0), maxTime);
          targetTimeRef.current = restoreTarget;

          const finishSwap = () => {
            isSwappingRef.current = false;
            video.pause();
            hideSnapshot();
            if (bufferLabelRef.current) {
              bufferLabelRef.current.textContent = 'Scroll to scrub';
            }
            syncVideoTime();
          };

          if (Math.abs(video.currentTime - restoreTarget) <= TIME_EPSILON) {
            finishSwap();
          } else {
            video.addEventListener('seeked', finishSwap, { once: true });
            video.currentTime = restoreTarget;
          }
        };

        video.addEventListener('loadedmetadata', onBlobMeta, { once: true });
        video.src = objectUrl;
        video.load();
      } catch {
        if (bufferLabelRef.current) {
          bufferLabelRef.current.textContent = 'Scroll to scrub';
        }
      }
    };

    const prefetchTimer = window.setTimeout(() => {
      void cacheVideoInRam();
    }, 100);

    const scrubProxy = { progress: 0 };

    const ctx = gsap.context(() => {
      // Master GSAP ScrollTrigger scrubbing smoothly across all 8 sections (0 -> duration).
      // Scroll down = forward, scroll up = backward, stop scrolling = stop immediately.
      gsap.to(scrubProxy, {
        progress: 1,
        ease: 'none',
        onUpdate: () => {
          const dur = durationRef.current || 40;
          const maxTime = Math.max(0, dur - 0.05);
          const targetTime = Math.min(
            Math.max(scrubProxy.progress * maxTime, 0),
            maxTime
          );
          targetTimeRef.current = targetTime;

          if (timecodeRef.current) {
            const curStr = targetTime.toFixed(1).padStart(4, '0');
            const durStr = dur.toFixed(1).padStart(4, '0');
            timecodeRef.current.textContent = `${curStr}s / ${durStr}s`;
          }

          if (progressBarRef.current) {
            progressBarRef.current.style.transform = `scaleY(${scrubProxy.progress})`;
          }

          const idx = Math.min(
            Math.floor(scrubProxy.progress * sectionCount),
            sectionCount - 1
          );
          setActiveSection((prev) => (prev === idx ? prev : idx));

          syncVideoTime();
        },
        scrollTrigger: {
          trigger: wrapper,
          start: 'top top',
          end: 'bottom bottom',
          scrub: 0.12,
        },
      });

      // Per-section GSAP card reveal / exit synced with scroll
      sections.forEach((_, idx) => {
        const sectionEl = sectionRefs.current[idx];
        const cardEl = cardRefs.current[idx];
        if (!sectionEl || !cardEl) return;

        if (idx === 0) {
          gsap.fromTo(
            cardEl,
            { y: 0, opacity: 1 },
            {
              y: -24,
              opacity: 0,
              ease: 'none',
              scrollTrigger: {
                trigger: sectionEl,
                start: 'bottom 70%',
                end: 'bottom 25%',
                scrub: true,
              },
            }
          );
        } else {
          gsap.fromTo(
            cardEl,
            { y: 36, opacity: 0, scale: 0.97 },
            {
              y: 0,
              opacity: 1,
              scale: 1,
              duration: 0.65,
              ease: 'power3.out',
              scrollTrigger: {
                trigger: sectionEl,
                start: 'top 68%',
                end: 'bottom 32%',
                toggleActions: 'play reverse play reverse',
              },
            }
          );
        }
      });
    }, root);

    ScrollTrigger.refresh();

    return () => {
      cancelled = true;
      isSwappingRef.current = false;
      window.clearTimeout(prefetchTimer);
      controller.abort();
      ctx.revert();
      video.removeEventListener('loadedmetadata', handleLoadedMetadata);
      video.removeEventListener('loadeddata', handleLoadedData);
      video.removeEventListener('seeked', handleSeeked);
      window.removeEventListener('touchstart', unlockDecoder);
      window.removeEventListener('pointerdown', unlockDecoder);
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [sections, sectionCount, videoSrc]);

  const scrollToSection = (index: number) => {
    const el = sectionRefs.current[index];
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const currentSection = sections[activeSection];
  const activeChapterLabel = String(activeSection + 1).padStart(2, '0');
  const totalChapterLabel = String(sectionCount).padStart(2, '0');

  return (
    <div
      ref={rootRef}
      className="relative w-full select-none"
      style={{ color: 'var(--neu-text)' }}
    >
      {/* Fixed Full-Viewport Optimized Video Stage */}
      <div className="pointer-events-none fixed inset-0 z-0 h-[100dvh] w-full overflow-hidden bg-black">
        <video
          ref={videoRef}
          src={videoSrc}
          poster={posterSrc}
          muted
          playsInline
          preload="auto"
          className="h-full w-full transform-gpu object-contain sm:object-cover"
        />
        {/* Snapshot canvas masks the single RAM Blob swap so zero black flash appears */}
        <canvas
          ref={snapshotCanvasRef}
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 h-full w-full object-contain opacity-0 transition-opacity duration-150 sm:object-cover"
        />
        <div
          aria-hidden="true"
          className="neu-vignette pointer-events-none absolute inset-0"
        />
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

        {/* Mobile Chapter Pill */}
        {currentSection && (
          <div className="neu-pill pointer-events-auto flex items-center gap-2 rounded-full px-3 py-1.5 md:hidden">
            <span
              className="font-mono text-[10px] font-semibold tracking-[0.18em]"
              style={{ color: 'var(--coca-red)' }}
            >
              {activeChapterLabel}/{totalChapterLabel}
            </span>
            <span className="text-[11px] font-medium">
              {currentSection.navLabel}
            </span>
          </div>
        )}

        {/* Desktop Center Section Pill */}
        {currentSection && (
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
              {currentSection.navLabel} · {currentSection.startTime}s–
              {activeSection === sectionCount - 1
                ? videoDuration.toFixed(0)
                : currentSection.endTime}
              s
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

      {/* Tactile Neumorphic Side Chapter Dock */}
      <nav
        aria-label="Video sections"
        className="neu-pill fixed right-4 top-1/2 z-30 hidden -translate-y-1/2 flex-col items-end gap-2.5 rounded-3xl px-3.5 py-4 sm:flex lg:right-7"
      >
        <div className="relative flex flex-col items-end gap-2.5 pr-3.5">
          <div
            aria-hidden="true"
            className="neu-inset absolute bottom-1 right-0 top-1 w-[3px] overflow-hidden rounded-full"
          >
            <div
              ref={progressBarRef}
              className="h-full w-full origin-top rounded-full will-change-transform"
              style={{
                transform: 'scaleY(0)',
                backgroundColor: 'var(--coca-red)',
                boxShadow: 'var(--coca-red-glow)',
              }}
            />
          </div>

          {sections.map((section, idx) => {
            const isActive = idx === activeSection;
            const labelNumber = String(idx + 1).padStart(2, '0');

            return (
              <button
                key={section.id}
                type="button"
                onClick={() => scrollToSection(idx)}
                aria-label={`Jump to ${section.navLabel}`}
                aria-current={isActive ? 'step' : undefined}
                className="group flex items-center gap-2.5 py-0.5 text-right focus:outline-none"
              >
                <span
                  className={`font-mono text-[10px] font-semibold tracking-[0.16em] transition-all duration-300 ${
                    isActive
                      ? 'opacity-100'
                      : 'opacity-45 group-hover:opacity-100'
                  }`}
                  style={{
                    color: isActive ? 'var(--coca-red)' : 'var(--neu-muted)',
                  }}
                >
                  {labelNumber} · {section.navLabel}
                </span>
                <span
                  className={`block rounded-full transition-all duration-300 ${
                    isActive
                      ? 'h-2.5 w-2.5 scale-110'
                      : 'h-1.5 w-1.5 opacity-45 group-hover:opacity-90'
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
            className="h-2 w-2 rounded-full"
            style={{
              backgroundColor: 'var(--coca-red)',
              boxShadow: 'var(--coca-red-glow)',
            }}
          />
          <span
            ref={timecodeRef}
            className="font-mono text-[10px] tabular-nums tracking-[0.14em]"
            style={{ color: 'var(--neu-muted)' }}
          >
            00.0s / {videoDuration.toFixed(1)}s
          </span>
        </div>

        <div className="neu-pill flex items-center gap-2 rounded-full px-4 py-1.5">
          <span
            ref={bufferLabelRef}
            className="font-mono text-[10px] uppercase tracking-[0.22em]"
            style={{ color: 'var(--neu-muted)' }}
          >
            Scroll to scrub
          </span>
          <span
            className="inline-block h-2 w-2 animate-bounce rounded-full"
            style={{ backgroundColor: 'var(--coca-red)' }}
          />
        </div>
      </div>

      {/* 8 Equal Scroll Sections (5s each = ~40s total) */}
      <div ref={sectionsWrapperRef} className="relative z-20">
        {sections.map((section, idx) => {
          const align = section.align ?? 'left';
          const alignmentClasses =
            align === 'center'
              ? 'items-center text-center mx-auto'
              : align === 'right'
                ? 'items-end text-right ml-auto'
                : 'items-start text-left mr-auto';

          return (
            <section
              key={section.id}
              id={section.id}
              ref={(el) => {
                sectionRefs.current[idx] = el;
              }}
              className="mx-auto flex h-[175dvh] max-w-7xl flex-col justify-end px-4 pb-20 pt-28 sm:px-10 sm:pb-24 lg:px-14"
            >
              <div
                ref={(el) => {
                  cardRefs.current[idx] = el;
                }}
                className={`neu-card flex w-full max-w-md flex-col gap-3 rounded-2xl p-5 sm:max-w-lg sm:rounded-3xl sm:p-7 ${alignmentClasses}`}
              >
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
                  <span
                    className="font-mono text-[11px] font-semibold uppercase tracking-[0.24em]"
                    style={{ color: 'var(--neu-muted)' }}
                  >
                    {section.eyebrow}
                  </span>
                </div>

                <h2 className="text-2xl font-bold tracking-tight sm:text-3xl lg:text-4xl">
                  {section.title}
                </h2>

                <p
                  className="text-sm leading-relaxed sm:text-base"
                  style={{ color: 'var(--neu-muted)' }}
                >
                  {section.subtitle}
                </p>

                {section.metrics && section.metrics.length > 0 && (
                  <div
                    className={`mt-1 flex flex-wrap gap-3 pt-1 ${
                      align === 'center'
                        ? 'justify-center'
                        : align === 'right'
                          ? 'justify-end'
                          : 'justify-start'
                    }`}
                  >
                    {section.metrics.map((metric) => (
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
            </section>
          );
        })}
      </div>
    </div>
  );
}
