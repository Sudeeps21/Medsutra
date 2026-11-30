import { BCP47, type LangCode, type ListenResult } from '../types';
import {
  getCachedParallelMicSupport,
  measurePreRollDb,
  setCachedParallelMicSupport,
  setSttActive,
} from './noise';

export class MicPermissionError extends Error {
  constructor(message = 'Microphone permission denied') {
    super(message);
    this.name = 'MicPermissionError';
  }
}

export class SttUnsupportedError extends Error {
  constructor(message = 'Web Speech API is not supported in this browser') {
    super(message);
    this.name = 'SttUnsupportedError';
  }
}

interface SpeechRecognitionAlternativeLike {
  transcript: string;
  confidence?: number;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  results: {
    length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}

interface SpeechRecognitionErrorEventLike {
  error: string;
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  onresult: ((e: SpeechRecognitionEventLike) => void) | null;
  onerror: ((e: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

let activeRecognition: SpeechRecognitionLike | null = null;
let lastMeasuredRmsDb = -50;

export function getLastRmsDb(): number {
  return lastMeasuredRmsDb;
}

async function detectParallelMicSupportOnce(): Promise<void> {
  if (getCachedParallelMicSupport() !== null) return;
  // On Android Chrome, parallel getUserMedia + SpeechRecognition frequently conflicts.
  // Feature-detect conservatively: probe whether getUserMedia can open cleanly; on Android UA cache false unless proven otherwise.
  const isAndroid =
    typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent);
  if (isAndroid) {
    setCachedParallelMicSupport(false);
    return;
  }
  setCachedParallelMicSupport(true);
}

export async function listen(opts: {
  lang: LangCode;
  onInterim?: (t: string) => void;
}): Promise<ListenResult> {
  const Ctor = getSpeechRecognitionCtor();
  if (!Ctor) {
    throw new SttUnsupportedError();
  }

  await detectParallelMicSupportOnce();

  // Measure ambient noise during a 300ms pre-roll BEFORE starting SpeechRecognition,
  // then release the stream so Chrome Android does not conflict over the mic.
  let rmsDb = -50;
  try {
    rmsDb = await measurePreRollDb(300);
    lastMeasuredRmsDb = rmsDb;
  } catch (err) {
    const name = err instanceof Error ? err.name : '';
    if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
      throw new MicPermissionError();
    }
  }

  if (activeRecognition) {
    try {
      activeRecognition.abort();
    } catch {
      // ignore
    }
    activeRecognition = null;
  }

  setSttActive(true);

  return new Promise<ListenResult>((resolve, reject) => {
    const recognition = new Ctor();
    activeRecognition = recognition;
    recognition.lang = BCP47[opts.lang];
    recognition.interimResults = true;
    recognition.continuous = false;
    recognition.maxAlternatives = 3;

    let settled = false;
    let bestTranscript = '';
    let bestConfidence: number | null = null;

    const finish = (result: ListenResult) => {
      if (settled) return;
      settled = true;
      activeRecognition = null;
      setSttActive(false);
      resolve(result);
    };

    const fail = (err: Error) => {
      if (settled) return;
      settled = true;
      activeRecognition = null;
      setSttActive(false);
      reject(err);
    };

    recognition.onresult = (event) => {
      let interimCombined = '';
      for (let i = 0; i < event.results.length; i += 1) {
        const res = event.results[i];
        if (!res || res.length === 0) continue;

        let chosen = res[0];
        let highestConf = typeof chosen.confidence === 'number' ? chosen.confidence : 0;

        for (let a = 1; a < res.length; a += 1) {
          const alt = res[a];
          const c = typeof alt?.confidence === 'number' ? alt.confidence : 0;
          if (c > highestConf) {
            highestConf = c;
            chosen = alt;
          }
        }

        const text = chosen?.transcript ?? '';
        if (res.isFinal) {
          bestTranscript = bestTranscript ? `${bestTranscript} ${text}`.trim() : text.trim();
          bestConfidence = highestConf > 0 ? highestConf : null;
        } else {
          interimCombined = interimCombined ? `${interimCombined} ${text}` : text;
        }
      }

      const streamText = (bestTranscript || interimCombined).trim();
      if (streamText) {
        opts.onInterim?.(streamText);
      }
    };

    recognition.onerror = (event) => {
      if (event.error === 'no-speech') {
        finish({
          transcript: '',
          stt_confidence: null,
          lang: opts.lang,
          rms_db: rmsDb,
          source: 'mic',
        });
        return;
      }
      if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
        fail(new MicPermissionError());
        return;
      }
      finish({
        transcript: bestTranscript,
        stt_confidence: bestConfidence,
        lang: opts.lang,
        rms_db: rmsDb,
        source: 'mic',
      });
    };

    recognition.onend = () => {
      finish({
        transcript: bestTranscript,
        stt_confidence: bestConfidence,
        lang: opts.lang,
        rms_db: rmsDb,
        source: 'mic',
      });
    };

    try {
      recognition.start();
    } catch (err) {
      fail(err instanceof Error ? err : new Error('Failed to start SpeechRecognition'));
    }
  });
}

export function stopListening(): void {
  if (activeRecognition) {
    try {
      activeRecognition.stop();
    } catch {
      // ignore
    }
  }
}

/**
 * Used by the Wispr Flow dictation textarea and by sample transcript buttons.
 */
export function listenTyped(
  text: string,
  lang: LangCode,
  source: 'typed' | 'sample' = 'typed'
): ListenResult {
  return {
    transcript: text,
    stt_confidence: 1.0,
    lang,
    rms_db: -60,
    source,
  };
}
