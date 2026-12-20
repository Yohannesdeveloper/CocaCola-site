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

type ThemeMode = 'dark' | 'light';

// ~half a frame at 24fps: avoids redundant seeks while staying frame-accurate
const TIME_EPSILON = 0.02;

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

export default function ScrollVideoSequence({
  videoSrc,
  videoSources,
  posterSrc,
  sections,
  brandName = 'Coca-Cola',
  brandTagline = 'Signature Series',
}: ScrollVideoSequenceProps) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const sectionsWrapperRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const sectionRefs = useRef<(HTMLElement | null)[]>([]);
  const cardRefs = useRef<(HTMLDivElement | null)[]>([]);
  const progressBarRef = useRef<HTMLDivElement | null>(null);
  const timecodeRef = useRef<HTMLSpanElement | null>(null);
  const bufferLabelRef = useRef<HTMLSpanElement | null>(null);

  const sectionsRef = useRef<VideoSection[]>(sections);
  const targetTimeRef = useRef<number>(0);
  const durationRef = useRef<number>(
    sections[sections.length - 1]?.endTime ?? 40
  );
  const lastTimecodeRef = useRef<string>('');
  const lastProgressRef = useRef<number>(-1);
  const unlockedRef = useRef<boolean>(false);
  const fallbackUsedRef = useRef<boolean>(false);

  const [activeSection, setActiveSection] = useState<number>(0);
  const [videoDuration, setVideoDuration] = useState<number>(
    sections[sections.length - 1]?.endTime ?? 40
  );
  const [theme, setTheme] = useState<ThemeMode>('dark');

  const sectionCount = sections.length;
  const highSrc = videoSources?.high ?? videoSrc;
  const lowSrc = videoSources?.low ?? videoSrc;

  // Tiny inline bootstrap script: selects the adaptive CDN MP4 and starts streaming + scrubbing
  // immediately during HTML parse, BEFORE large React/GSAP JS bundles finish downloading on slow CDNs.
  const bootstrapScript = `(function(){
    var v=document.getElementById('hero-scroll-video');
    if(!v)return;
    var n=navigator,c=n.connection;
    var low=${JSON.stringify(lowSrc)},high=${JSON.stringify(highSrc)};
    var useLow=Boolean(c&&c.saveData)||(c&&(c.effectiveType==='slow-2g'||c.effectiveType==='2g'||c.effectiveType==='3g'))||window.innerWidth<768||(typeof n.deviceMemory==='number'&&n.deviceMemory<=2)||(typeof n.hardwareConcurrency==='number'&&n.hardwareConcurrency<=2);
    var src=useLow?low:high;
    if(!v.getAttribute('src')){v.src=src;v.preload='auto';v.load();}
    var lastT=0;
    function sync(){
      if(window.__scrollVideoGsapReady)return;
      if(v.readyState>=1&&!v.seeking&&Math.abs(v.currentTime-lastT)>0.02){v.currentTime=lastT;}
      if(!v.paused)v.pause();
    }
    function onScroll(){
      if(window.__scrollVideoGsapReady)return;
      var w=document.getElementById('hero-scroll-sections');
      if(!w)return;
      var max=Math.max(1,w.offsetHeight-window.innerHeight);
      var p=Math.min(1,Math.max(0,-w.getBoundingClientRect().top/max));
      var dur=v.duration||40;
      lastT=Math.min(Math.max(p*Math.max(0,dur-0.05),0),Math.max(0,dur-0.05));
      var tc=document.getElementById('hero-video-timecode');
      if(tc)tc.textContent=lastT.toFixed(1).padStart(4,'0')+'s / '+dur.toFixed(1).padStart(4,'0')+'s';
      var pb=document.getElementById('hero-video-progress');
      if(pb)pb.style.transform='scaleY('+p+')';
      sync();
    }
    window.addEventListener('scroll',onScroll,{passive:true});
    v.addEventListener('seeked',sync);
    v.addEventListener('loadedmetadata',onScroll);
  })();`;

  useEffect(() => {
    sectionsRef.current = sections;
  }, [sections]);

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

  // Single-request native HTML5 video loader + adaptive quality + GSAP ScrollTrigger scrub.
  // Hands off cleanly from the inline HTML bootstrap script so video streaming begins at t=0ms.
  useEffect(() => {
    const video = videoRef.current;
    const root = rootRef.current;
    const wrapper = sectionsWrapperRef.current;
    if (!video || !root || !wrapper || sectionCount === 0) return;

    (window as WindowWithBootstrap).__scrollVideoGsapReady = true;
    ScrollTrigger.config({ ignoreMobileResize: true });

    const adaptiveSources =
      highSrc !== lowSrc ? { high: highSrc, low: lowSrc } : undefined;
    const chosenSrc = selectAdaptiveSource(highSrc, adaptiveSources);
    const alternateSrc = chosenSrc === highSrc ? lowSrc : highSrc;

    const setStatusLabel = (text: string) => {
      if (bufferLabelRef.current && bufferLabelRef.current.textContent !== text) {
        bufferLabelRef.current.textContent = text;
      }
    };

    const updateBufferedStatus = () => {
      const dur = durationRef.current || video.duration || 0;
      if (dur <= 0 || video.buffered.length === 0) return;
      let totalBuffered = 0;
      for (let i = 0; i < video.buffered.length; i++) {
        totalBuffered += video.buffered.end(i) - video.buffered.start(i);
      }
      const pct = Math.min(100, Math.round((totalBuffered / dur) * 100));
      setStatusLabel(pct >= 96 ? 'Scroll to scrub' : `Buffering ${pct}%`);
    };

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
      // Never restart or duplicate the stream if the inline bootstrap script already assigned a source
      const existing = video.getAttribute('src');
      if (!force && existing) return;
      if (existing === src) return;
      video.src = src;
      video.preload = 'auto';
      video.load();
    };

    // Fallback assignment if inline bootstrap didn't run (e.g. client-side navigation)
    let observer: IntersectionObserver | null = null;
    if (!video.getAttribute('src')) {
      if ('IntersectionObserver' in window) {
        observer = new IntersectionObserver(
          (entries) => {
            if (entries.some((entry) => entry.isIntersecting)) {
              assignSourceOnce(chosenSrc);
              observer?.disconnect();
              observer = null;
            }
          },
          { rootMargin: '400px 0px' }
        );
        observer.observe(root);
      } else {
        assignSourceOnce(chosenSrc);
      }
    }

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
        setVideoDuration(video.duration);
        video.pause();
        syncVideoTime();
      }
      updateBufferedStatus();
    };

    const handleLoadedData = () => {
      video.pause();
      syncVideoTime();
      updateBufferedStatus();
    };

    const handleCanPlayThrough = () => {
      setStatusLabel('Scroll to scrub');
    };

    const handleError = () => {
      if (!fallbackUsedRef.current && alternateSrc !== video.getAttribute('src')) {
        fallbackUsedRef.current = true;
        assignSourceOnce(alternateSrc, true);
      } else {
        setStatusLabel('Scroll to scrub');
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
    video.addEventListener('progress', updateBufferedStatus);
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

          if (timecodeRef.current) {
            const label = `${targetTime.toFixed(1).padStart(4, '0')}s / ${dur.toFixed(1).padStart(4, '0')}s`;
            if (label !== lastTimecodeRef.current) {
              lastTimecodeRef.current = label;
              timecodeRef.current.textContent = label;
            }
          }

          if (progressBarRef.current) {
            progressBarRef.current.style.transform = `scaleY(${p})`;
          }

          const idx = Math.min(
            Math.floor(p * sectionCount),
            sectionCount - 1
          );
          setActiveSection((prev) => (prev === idx ? prev : idx));

          syncVideoTime();
        },
        scrollTrigger: {
          trigger: wrapper,
          start: 'top top',
          end: 'bottom bottom',
          scrub: 0.15,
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
              y: -24,
              autoAlpha: 0,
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
      observer?.disconnect();
      ctx.revert();
      video.removeEventListener('loadedmetadata', handleLoadedMetadata);
      video.removeEventListener('loadeddata', handleLoadedData);
      video.removeEventListener('progress', updateBufferedStatus);
      video.removeEventListener('canplaythrough', handleCanPlayThrough);
      video.removeEventListener('seeked', syncVideoTime);
      video.removeEventListener('error', handleError);
      removeUnlockListeners();
    };
  }, [highSrc, lowSrc, sectionCount]);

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
      {/* Fixed Full-Viewport Adaptive HTML5 Video Stage */}
      <div className="pointer-events-none fixed inset-0 z-0 h-[100dvh] w-full overflow-hidden bg-black">
        <video
          id="hero-scroll-video"
          ref={videoRef}
          poster={posterSrc}
          muted
          playsInline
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

      {/* Zero-wait inline bootstrap so video loads & scrubs before React/GSAP chunks arrive */}
      <script dangerouslySetInnerHTML={{ __html: bootstrapScript }} />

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
              id="hero-video-progress"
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
            id="hero-video-timecode"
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
            className="inline-block h-2 w-2 rounded-full"
            style={{
              backgroundColor: 'var(--coca-red)',
              boxShadow: 'var(--coca-red-glow)',
            }}
          />
        </div>
      </div>

      {/* 8 Equal Scroll Sections (5s each = ~40s total) */}
      <div id="hero-scroll-sections" ref={sectionsWrapperRef} className="relative z-20">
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
