'use client';

import React, { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';

export interface TextTypeProps {
  text: string | string[];
  typingSpeed?: number;
  pauseDuration?: number;
  deletingSpeed?: number;
  deleteMode?: 'backspace' | 'clear';
  typeEffect?: 'fade' | 'none';
  mistakes?: number;
  cursorStyle?: 'bar' | 'block' | 'underline';
  cursorGlide?: boolean;
  showCursor?: boolean;
  loop?: boolean;
  className?: string;
}

const NEARBY_CHARS: Record<string, string> = {
  a: 's',
  b: 'v',
  c: 'x',
  d: 's',
  e: 'r',
  f: 'g',
  g: 'h',
  h: 'j',
  i: 'o',
  j: 'k',
  k: 'l',
  l: 'k',
  m: 'n',
  n: 'm',
  o: 'p',
  p: 'o',
  q: 'w',
  r: 't',
  s: 'a',
  t: 'r',
  u: 'y',
  v: 'b',
  w: 'e',
  x: 'z',
  y: 'u',
  z: 'x',
};

function getTypoChar(expected: string): string {
  const lower = expected.toLowerCase();
  const mapped = NEARBY_CHARS[lower];
  if (!mapped) return expected === ' ' ? 'e' : 'a';
  return expected === expected.toUpperCase() && expected !== lower
    ? mapped.toUpperCase()
    : mapped;
}

function subscribeReducedMotion(callback: () => void) {
  const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
  mq.addEventListener('change', callback);
  return () => mq.removeEventListener('change', callback);
}

function getReducedMotionSnapshot() {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function getReducedMotionServerSnapshot() {
  return false;
}

export default function TextType({
  text,
  typingSpeed = 75,
  pauseDuration = 1500,
  deletingSpeed = 50,
  deleteMode = 'backspace',
  typeEffect = 'fade',
  mistakes = 0,
  cursorStyle = 'bar',
  cursorGlide = false,
  showCursor = true,
  loop = true,
  className = '',
}: TextTypeProps) {
  const phrases = useMemo(
    () => (Array.isArray(text) ? (text.length > 0 ? text : ['']) : [text]),
    [text]
  );

  const [phraseIndex, setPhraseIndex] = useState(0);
  const [displayed, setDisplayed] = useState('');
  const [isDeleting, setIsDeleting] = useState(false);
  const [typoActive, setTypoActive] = useState(false);
  const reducedMotion = useSyncExternalStore(
    subscribeReducedMotion,
    getReducedMotionSnapshot,
    getReducedMotionServerSnapshot
  );
  const lastTypoPosRef = useRef<number>(-1);

  useEffect(() => {
    if (reducedMotion) return;

    const currentPhrase = phrases[phraseIndex % phrases.length] ?? '';
    let timer: ReturnType<typeof setTimeout>;

    if (typoActive) {
      timer = setTimeout(() => {
        setDisplayed((prev) => prev.slice(0, -1));
        setTypoActive(false);
      }, Math.max(90, typingSpeed * 1.6));
      return () => clearTimeout(timer);
    }

    if (!isDeleting) {
      if (displayed.length < currentPhrase.length) {
        const nextChar = currentPhrase[displayed.length];
        const shouldMistake =
          mistakes > 0 &&
          displayed.length > 1 &&
          displayed.length !== lastTypoPosRef.current &&
          nextChar !== ' ' &&
          Math.random() < Math.min(0.45, mistakes * 0.25);

        timer = setTimeout(
          () => {
            if (shouldMistake) {
              lastTypoPosRef.current = displayed.length;
              setDisplayed(
                currentPhrase.slice(0, displayed.length) + getTypoChar(nextChar)
              );
              setTypoActive(true);
            } else {
              setDisplayed(currentPhrase.slice(0, displayed.length + 1));
            }
          },
          typingSpeed + Math.random() * (typingSpeed * 0.35)
        );
      } else if (phrases.length > 1 || loop) {
        timer = setTimeout(() => {
          if (deleteMode === 'clear') {
            setDisplayed('');
            lastTypoPosRef.current = -1;
            setPhraseIndex((prev) => (prev + 1) % phrases.length);
          } else {
            setIsDeleting(true);
          }
        }, pauseDuration);
      }
    } else {
      if (displayed.length > 0) {
        timer = setTimeout(() => {
          setDisplayed((prev) => prev.slice(0, -1));
        }, deletingSpeed);
      } else {
        timer = setTimeout(() => {
          lastTypoPosRef.current = -1;
          setIsDeleting(false);
          setPhraseIndex((prev) => (prev + 1) % phrases.length);
        }, 120);
      }
    }

    return () => clearTimeout(timer);
  }, [
    displayed,
    isDeleting,
    typoActive,
    phraseIndex,
    phrases,
    typingSpeed,
    pauseDuration,
    deletingSpeed,
    deleteMode,
    mistakes,
    loop,
    reducedMotion,
  ]);

  const output = reducedMotion ? (phrases[0] ?? '') : displayed;
  const currentPhrase = phrases[phraseIndex % phrases.length] ?? '';

  // Find character index where the second half of words starts so earlier words are white and later words are racing red
  const accentStartIndex = useMemo(() => {
    const words = currentPhrase.trim().split(/\s+/).filter(Boolean);
    if (words.length <= 1) return currentPhrase.length;
    const splitWordIdx = Math.ceil(words.length / 2);
    let pos = 0;
    for (let w = 0; w < splitWordIdx; w++) {
      const idx = currentPhrase.indexOf(words[w], pos);
      pos = idx + words[w].length;
    }
    const nextIdx = currentPhrase.indexOf(words[splitWordIdx], pos);
    return nextIdx === -1 ? currentPhrase.length : nextIdx;
  }, [currentPhrase]);

  const cursorClass =
    cursorStyle === 'block'
      ? 'inline-block w-[0.55em] h-[0.95em] align-middle bg-[#ff1f29] ml-0.5'
      : cursorStyle === 'underline'
        ? 'inline-block w-[0.55em] h-[0.1em] align-baseline bg-[#ff1f29] ml-0.5'
        : 'inline-block w-[0.06em] h-[0.9em] align-middle bg-[#ff1f29] ml-1.5 rounded-full';

  const firstPart = output.slice(0, accentStartIndex);
  const secondPart = output.length > accentStartIndex ? output.slice(accentStartIndex) : '';

  return (
    <span className={`inline ${className}`}>
      <span className="text-white">{firstPart}</span>
      {secondPart && <span className="text-[#ff1f29]">{secondPart}</span>}
      {showCursor && (
        <span
          aria-hidden="true"
          className={`${cursorClass} ${cursorGlide ? 'transition-all duration-150 ease-out' : ''}`}
          style={{ animation: 'textTypeBlink 1s steps(2, start) infinite' }}
        />
      )}
    </span>
  );
}
