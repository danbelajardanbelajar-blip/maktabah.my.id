// "Dengarkan": the browser's own speech (Web Speech API) reads the page out, Arabic lines with an Arabic
// voice and the rest in Indonesian. Nothing is sent to the server; voices depend on the device.
import { useCallback, useEffect, useRef, useState } from 'react';
import { speechChunks } from './reader-text';

export const speechSupported = () => typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined';

function voiceFor(lang: 'ar' | 'id') {
  const voices = window.speechSynthesis.getVoices();
  return voices.find(v => v.lang.toLowerCase().startsWith(lang === 'ar' ? 'ar' : 'id')) ?? (lang === 'id' ? voices.find(v => v.lang.toLowerCase().startsWith('ms')) : undefined);
}

export type SpeechState = 'idle' | 'playing' | 'paused';
/**
 * Reads lines out one chunk after another. `line` is the line being read (for marking it on the page);
 * `onEnd` runs when the last chunk finishes (used to continue on the next page).
 */
export function useReaderSpeech() {
  const [state, setState] = useState<SpeechState>('idle');
  const [line, setLine] = useState(-1);
  const [rate, setRateState] = useState(1);
  // Read when each chunk starts, so a new speed applies from the next chunk on.
  const rateRef = useRef(1);
  const setRate = useCallback((value: number) => { rateRef.current = value; setRateState(value); }, []);
  const [missingArabic, setMissingArabic] = useState(false);
  // Set when the device could not say any part of the page (no voices, speech blocked).
  const [failed, setFailed] = useState(false);
  const run = useRef(0);

  const stop = useCallback(() => { run.current++; if (speechSupported()) window.speechSynthesis.cancel(); setState('idle'); setLine(-1); }, []);
  useEffect(() => stop, [stop]);

  const play = useCallback((lines: string[], onEnd?: () => void) => {
    if (!speechSupported()) return;
    window.speechSynthesis.cancel();
    const id = ++run.current;
    const chunks = speechChunks(lines);
    if (!chunks.length) { setState('idle'); return; }
    setMissingArabic(chunks.some(c => c.lang === 'ar') && !voiceFor('ar'));
    setState('playing'); setFailed(false);
    let spoken = 0;
    const speak = (index: number) => {
      if (id !== run.current) return;
      if (index >= chunks.length) { setState('idle'); setLine(-1); if (!spoken) { setFailed(true); return; } onEnd?.(); return; }
      const chunk = chunks[index];
      const utterance = new SpeechSynthesisUtterance(chunk.text);
      utterance.lang = chunk.lang === 'ar' ? 'ar-SA' : 'id-ID';
      const voice = voiceFor(chunk.lang);
      if (voice) utterance.voice = voice;
      utterance.rate = rateRef.current;
      utterance.onstart = () => { spoken++; if (id === run.current) setLine(chunk.line); };
      utterance.onend = () => speak(index + 1);
      // A chunk the engine cannot say is skipped rather than ending the whole reading.
      utterance.onerror = event => { if (event.error === 'interrupted' || event.error === 'canceled') return; speak(index + 1); };
      window.speechSynthesis.speak(utterance);
    };
    speak(0);
  }, []);
  const pause = useCallback(() => { if (speechSupported()) { window.speechSynthesis.pause(); setState('paused'); } }, []);
  const resume = useCallback(() => { if (speechSupported()) { window.speechSynthesis.resume(); setState('playing'); } }, []);
  return { state, line, rate, setRate, missingArabic, failed, play, pause, resume, stop, supported: speechSupported() };
}
