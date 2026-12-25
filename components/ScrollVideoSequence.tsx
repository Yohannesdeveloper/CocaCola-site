'use client';

import React, { useEffect, useRef, useState } from 'react';
import TextType from './TextType';
import LoadingScreen from './LoadingScreen';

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
  hideOverlay?: boolean;
}

export interface AdaptiveVideoSources {
  /** Desktop / fast-network rendition (e.g., 720p VBV-capped MP4) */
  high: string;
  /** Mobile / low-end / slow-network rendition (e.g., 480p VBV-capped MP4) */
  low: string;
}

export interface ScrollVideoSequenceProps {
  videoSrc: string;
  videoSources?: AdaptiveVideoSources;
  posterSrc?: string;
  sections: VideoSection[];
  brandName?: string;
  brandTagline?: string;
}

interface NetworkInformationLike {
  saveData?: boolean;
  effectiveType?: string;
}

type NavigatorWithCapabilities = Navigator & {
  connection?: NetworkInformationLike;
  deviceMemory?: number;
};

type WindowWithBootstrap = Window & {
  __scrollVideoGsapReady?: boolean;
};

// ~1 frame at 24fps: avoids spamming seeks while keeping scrub smooth and responsive
const TIME_EPSILON = 0.04;

function selectAdaptiveSource(
  fallbackSrc: string,
  sources?: AdaptiveVideoSources
): string {
  if (!sources) return fallbackSrc;
  if (typeof window === 'undefined') return sources.high;

  const nav = navigator as NavigatorWithCapabilities;
  const conn = nav.connection;

  const saveData = Boolean(conn?.saveData);
  const slowNet =
    conn?.effectiveType === 'slow-2g' ||
    conn?.effectiveType === '2g' ||
    conn?.effectiveType === '3g';
  const smallViewport = window.innerWidth < 768;
  const lowEndDevice =
    (typeof nav.deviceMemory === 'number' && nav.deviceMemory <= 2) ||
    (typeof nav.hardwareConcurrency === 'number' && nav.hardwareConcurrency <= 2);

  return saveData || slowNet || smallViewport || lowEndDevice
    ? sources.low
    : sources.high;
}

function renderTwoToneHeading(title: string) {
  if (title.includes('\n')) {
    const lines = title.split('\n').map((line) => line.trim()).filter(Boolean);
    const splitLine = Math.ceil(lines.length / 2);
    return lines.map((line, i) => (
      <React.Fragment key={i}>
        {i > 0 && <br />}
        <span className={i >= splitLine ? 'text-[#ff1f29]' : 'text-white'}>
          {line}
        </span>
      </React.Fragment>
    ));
  }
  const words = title.trim().split(/\s+/).filter(Boolean);
  if (words.length <= 1) {
    return <span className="text-white">{title}</span>;
  }
  const splitAt = Math.ceil(words.length / 2);
  const firstHalf = words.slice(0, splitAt).join(' ');
  const secondHalf = words.slice(splitAt).join(' ');
  return (
    <>
      <span className="text-white">{firstHalf} </span>
      <span className="text-[#ff1f29]">{secondHalf}</span>
    </>
  );
}

export default function ScrollVideoSequence({
  videoSrc,
  videoSources,
  posterSrc,
  sections,
}: ScrollVideoSequenceProps) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const sectionsWrapperRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const sectionRefs = useRef<(HTMLElement | null)[]>([]);
  const cardRefs = useRef<(HTMLDivElement | null)[]>([]);

  const sectionsRef = useRef<VideoSection[]>(sections);
  const targetTimeRef = useRef<number>(0);
  const durationRef = useRef<number>(
    sections[sections.length - 1]?.endTime ?? 40
  );
  const lastProgressRef = useRef<number>(-1);
  const unlockedRef = useRef<boolean>(false);
  const fallbackUsedRef = useRef<boolean>(false);

  const [loadProgress, setLoadProgress] = useState<number>(0);
  const [isLoaded, setIsLoaded] = useState<boolean>(false);
  const [showLoader, setShowLoader] = useState<boolean>(true);

  const sectionCount = sections.length;
  const highSrc = videoSources?.high ?? videoSrc;
  const lowSrc = videoSources?.low ?? videoSrc;

  useEffect(() => {
    sectionsRef.current = sections;
  }, [sections]);

  // Lock scroll while the loading screen is active
  useEffect(() => {
    if (showLoader) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => {
      document.body.style.overflow = '';
    };
  }, [showLoader]);

  // Fade out loading screen once video is buffered & first frame is decoded
  useEffect(() => {
    if (!isLoaded) return;
    const t = setTimeout(() => setShowLoader(false), 700);
    return () => clearTimeout(t);
  }, [isLoaded]);

  // Full-video RAM Blob preloader + adaptive quality + GSAP ScrollTrigger scrub.
  // Buffers 100% of the video during the loading screen for instant, stall-free scrubbing.
  useEffect(() => {
    const video = videoRef.current;
    const root = rootRef.current;
    const wrapper = sectionsWrapperRef.current;
    if (!video || !root || !wrapper || sectionCount === 0) return;

    let disposed = false;
    let blobUrl: string | null = null;
    const abortController = new AbortController();

    (window as WindowWithBootstrap).__scrollVideoGsapReady = true;
    ScrollTrigger.config({ ignoreMobileResize: true });

    const adaptiveSources =
      highSrc !== lowSrc ? { high: highSrc, low: lowSrc } : undefined;
    const chosenSrc = selectAdaptiveSource(highSrc, adaptiveSources);
    const alternateSrc = chosenSrc === highSrc ? lowSrc : highSrc;

    const syncVideoTime = () => {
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

    const assignSourceOnce = (src: string, force = false) => {
      const existing = video.getAttribute('src');
      if (!force && existing) return;
      if (existing === src) return;
      video.src = src;
      video.preload = 'auto';
      video.load();
    };

    const markReady = () => {
      if (disposed) return;
      setLoadProgress(100);
      setIsLoaded(true);
    };

    // Fetch full video into a RAM Blob ASAP so 100% of frames are buffered before entering
    const preloadFullVideo = async (src: string) => {
      try {
        const res = await fetch(src, {
          mode: 'cors',
          credentials: 'omit',
          signal: abortController.signal,
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);

        const contentLength = Number(res.headers.get('content-length') || 0);
        if (!res.body) {
          const blob = await res.blob();
          if (disposed) return;
          blobUrl = URL.createObjectURL(blob);
          assignSourceOnce(blobUrl, true);
          return;
        }

        const reader = res.body.getReader();
        const chunks: Uint8Array<ArrayBuffer>[] = [];
        let received = 0;

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (disposed) return;
          if (value) {
            chunks.push(new Uint8Array(value));
            received += value.byteLength;
            if (contentLength > 0) {
              setLoadProgress(Math.min(99, Math.round((received / contentLength) * 100)));
            } else {
              setLoadProgress((prev) => Math.min(95, prev + 4));
            }
          }
        }

        if (disposed) return;
        const mime = res.headers.get('content-type') || 'video/mp4';
        const blob = new Blob(chunks, { type: mime });
        blobUrl = URL.createObjectURL(blob);
        assignSourceOnce(blobUrl, true);
      } catch (err) {
        if (disposed || (err instanceof DOMException && err.name === 'AbortError')) {
          return;
        }
        // Fallback to direct streaming if CORS/fetch fails
        assignSourceOnce(src, true);
      }
    };

    void preloadFullVideo(chosenSrc);

    // One-time muted decoder unlock on first user interaction after metadata loads
    // (don't use { once: true } so an early tap before metadata arrives still unlocks later)
    const removeUnlockListeners = () => {
      window.removeEventListener('touchstart', unlockDecoder);
      window.removeEventListener('pointerdown', unlockDecoder);
    };

    const unlockDecoder = () => {
      if (unlockedRef.current || video.readyState < 1) return;
      const playPromise = video.play();
      if (playPromise !== undefined) {
        playPromise
          .then(() => {
            unlockedRef.current = true;
            removeUnlockListeners();
            video.pause();
            syncVideoTime();
          })
          .catch(() => {
            // Will retry on next user gesture if still restricted
          });
      }
    };

    const handleLoadedMetadata = () => {
      if (Number.isFinite(video.duration) && video.duration > 0) {
        durationRef.current = video.duration;
        video.pause();
        syncVideoTime();
      }
    };

    const handleLoadedData = () => {
      video.pause();
      syncVideoTime();
      markReady();
    };

    const handleCanPlayThrough = () => {
      markReady();
    };

    const handleError = () => {
      if (!fallbackUsedRef.current && alternateSrc !== video.getAttribute('src')) {
        fallbackUsedRef.current = true;
        void preloadFullVideo(alternateSrc);
      } else {
        markReady();
      }
    };

    if (video.readyState >= 1) {
      handleLoadedMetadata();
    }
    if (video.readyState >= 2) {
      handleLoadedData();
    }

    video.addEventListener('loadedmetadata', handleLoadedMetadata);
    video.addEventListener('loadeddata', handleLoadedData);
    video.addEventListener('canplaythrough', handleCanPlayThrough);
    video.addEventListener('seeked', syncVideoTime);
    video.addEventListener('error', handleError);
    window.addEventListener('touchstart', unlockDecoder, { passive: true });
    window.addEventListener('pointerdown', unlockDecoder, { passive: true });

    const scrubProxy = { progress: 0 };

    const ctx = gsap.context(() => {
      // Master GSAP ScrollTrigger scrubbing smoothly across all 8 sections (0 -> duration).
      // Scroll down = forward, scroll up = backward, stop scrolling = pause immediately.
      gsap.to(scrubProxy, {
        progress: 1,
        ease: 'none',
        onUpdate: () => {
          const p = scrubProxy.progress;
          if (Math.abs(p - lastProgressRef.current) < 0.0004) return;
          lastProgressRef.current = p;

          const dur = durationRef.current || 40;
          const maxTime = Math.max(0, dur - 0.05);
          const targetTime = Math.min(Math.max(p * maxTime, 0), maxTime);
          targetTimeRef.current = targetTime;

          syncVideoTime();
        },
        scrollTrigger: {
          trigger: wrapper,
          start: 'top top',
          end: 'bottom bottom',
          scrub: 0.22,
        },
      });

      // Per-section GSAP card reveal / exit using autoAlpha so hidden cards
      // are set to visibility: hidden (freeing GPU backdrop-filter layers over video).
      sectionsRef.current.forEach((_, idx) => {
        const sectionEl = sectionRefs.current[idx];
        const cardEl = cardRefs.current[idx];
        if (!sectionEl || !cardEl) return;

        if (idx === 0) {
          gsap.fromTo(
            cardEl,
            { y: 0, autoAlpha: 1 },
            {
              y: -36,
              autoAlpha: 0,
              ease: 'none',
              scrollTrigger: {
                trigger: sectionEl,
                start: 'top top',
                end: '45% top',
                scrub: true,
              },
            }
          );
        } else {
          gsap.fromTo(
            cardEl,
            { y: 36, autoAlpha: 0, scale: 0.97 },
            {
              y: 0,
              autoAlpha: 1,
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
      disposed = true;
      abortController.abort();
      if (blobUrl) {
        URL.revokeObjectURL(blobUrl);
      }
      ctx.revert();
      video.removeEventListener('loadedmetadata', handleLoadedMetadata);
      video.removeEventListener('loadeddata', handleLoadedData);
      video.removeEventListener('canplaythrough', handleCanPlayThrough);
      video.removeEventListener('seeked', syncVideoTime);
      video.removeEventListener('error', handleError);
      removeUnlockListeners();
    };
  }, [highSrc, lowSrc, sectionCount]);

  return (
    <div
      ref={rootRef}
      className="relative w-full"
      style={{ color: 'var(--neu-text)' }}
    >
      {showLoader && (
        <LoadingScreen
          progress={loadProgress}
          visible={!isLoaded}
        />
      )}
      {/* Fixed Full-Viewport Adaptive HTML5 Video Stage */}
      <div className="pointer-events-none fixed inset-0 z-0 h-[100dvh] w-full overflow-hidden bg-black">
        <video
          id="hero-scroll-video"
          ref={videoRef}
          poster={posterSrc}
          muted
          playsInline
          crossOrigin="anonymous"
          disablePictureInPicture
          disableRemotePlayback
          preload="auto"
          suppressHydrationWarning
          className="h-full w-full transform-gpu object-contain sm:object-cover"
        />
        <div
          aria-hidden="true"
          className="neu-vignette pointer-events-none absolute inset-0"
        />
      </div>

      {/* Equal Scroll Sections — Pure Video & Bold Editorial Typography */}
      <div id="hero-scroll-sections" ref={sectionsWrapperRef} className="relative z-20">
        {sections.map((section, idx) => {
          if (section.hideOverlay) {
            return (
              <section
                key={section.id}
                id={section.id}
                ref={(el) => {
                  sectionRefs.current[idx] = el;
                }}
                className="h-[175dvh] w-full"
              />
            );
          }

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
              className={`mx-auto flex h-[175dvh] max-w-7xl flex-col px-5 pt-10 sm:px-10 sm:pt-14 lg:px-14 ${idx === 0 ? 'justify-start' : 'justify-end pb-24 sm:pb-28'
                }`}
            >
              {!section.hideOverlay && (
                <div
                  ref={(el) => {
                    cardRefs.current[idx] = el;
                  }}
                  className={`hero-text-shadow flex w-full max-w-xl flex-col gap-4 sm:max-w-2xl sm:gap-5 lg:max-w-3xl ${alignmentClasses} ${idx === 0 ? 'pt-[12dvh] sm:pt-[16dvh]' : ''
                    }`}
                  style={{ color: 'var(--overlay-text)' }}
                >
                  <div
                    className={`flex items-center gap-3 ${align === 'center'
                      ? 'justify-center'
                      : align === 'right'
                        ? 'justify-end'
                        : 'justify-start'
                      }`}
                  >
                    <span
                      className="h-1.5 w-1.5 rounded-full"
                      style={{
                        backgroundColor: 'var(--coca-red)',
                        boxShadow: 'var(--coca-red-glow)',
                      }}
                    />
                    <span
                      className="font-mono text-[11px] font-medium uppercase tracking-[0.28em] sm:text-xs"
                      style={{ color: 'var(--overlay-muted)' }}
                    >
                      {section.eyebrow}
                    </span>
                  </div>

                  {idx === 0 ? (
                    <h1 className="font-display script-readable text-balance text-5xl font-normal leading-[1.15] tracking-[0.025em] sm:text-7xl lg:text-8xl xl:text-[5.5rem]">
                      {isLoaded ? (
                        <TextType
                          text={section.title}
                          typingSpeed={75}
                          pauseDuration={1500}
                          deletingSpeed={50}
                          deleteMode="backspace"
                          typeEffect="fade"
                          mistakes={0.2}
                          cursorStyle="bar"
                          cursorGlide
                          showCursor
                          loop={false}
                        />
                      ) : (
                        <span className="opacity-0">{section.title}</span>
                      )}
                    </h1>
                  ) : (
                    <h2 className="font-display script-readable text-balance text-5xl font-normal leading-[1.15] tracking-[0.025em] sm:text-7xl lg:text-8xl xl:text-[5.25rem]">
                      {renderTwoToneHeading(section.title)}
                    </h2>
                  )}

                  <p
                    className="max-w-lg text-balance font-sans text-base font-normal leading-relaxed sm:text-lg lg:text-xl"
                    style={{ color: 'var(--overlay-muted)' }}
                  >
                    {section.subtitle}
                  </p>

                  {section.metrics && section.metrics.length > 0 && (
                    <div
                      className={`mt-3 flex flex-wrap gap-8 border-t border-white/15 pt-4 sm:gap-12 ${align === 'center'
                        ? 'justify-center'
                        : align === 'right'
                          ? 'justify-end'
                          : 'justify-start'
                        }`}
                    >
                      {section.metrics.map((metric) => (
                        <div
                          key={metric.label}
                          className="flex flex-col gap-1"
                        >
                          <span
                            className="font-mono text-[10px] font-medium uppercase tracking-[0.22em] opacity-70"
                            style={{ color: 'var(--overlay-muted)' }}
                          >
                            {metric.label}
                          </span>
                          <span className="font-sans text-sm font-medium tracking-tight sm:text-base lg:text-lg">
                            {metric.value}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}
