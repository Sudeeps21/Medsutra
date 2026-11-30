import type { LangChip, SttEngine, SttResult } from './types';
import { CHIP_LOCALE_MAP } from './types';

// SpeechRecognition type definitions for standard Web Speech API
type SpeechRecognitionInstance = {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: SpeechRecognitionEvent) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
};

type SpeechRecognitionEvent = {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: {
      isFinal: boolean;
      [index: number]: {
        transcript: string;
        confidence: number;
      };
    };
  };
};

declare global {
  interface Window {
    SpeechRecognition?: new () => SpeechRecognitionInstance;
    webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
  }
}

export class WebSttEngine implements SttEngine {
  name = 'Web Speech API';
  private recognition: SpeechRecognitionInstance | null = null;
  private isListening = false;

  async isAvailable(): Promise<boolean> {
    if (typeof window === 'undefined') return false;
    return !!(window.SpeechRecognition || window.webkitSpeechRecognition);
  }

  async requestPermission(): Promise<boolean> {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      return true;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach((track) => track.stop());
      return true;
    } catch {
      return false;
    }
  }

  async start(lang: LangChip, onResult: (r: SttResult) => void): Promise<void> {
    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRec) {
      throw new Error('Web Speech API is not supported in this browser.');
    }

    if (this.isListening) {
      await this.stop();
    }

    const rec = new SpeechRec();
    rec.continuous = true;
    rec.interimResults = true;
    rec.lang = CHIP_LOCALE_MAP[lang] ?? 'en-IN';

    rec.onresult = (event: SpeechRecognitionEvent) => {
      let interim = '';
      let final = '';

      for (let i = event.resultIndex; i < event.results.length; ++i) {
        const item = event.results[i];
        if (item.isFinal) {
          final += item[0].transcript;
        } else {
          interim += item[0].transcript;
        }
      }

      const text = (final || interim).trim();
      if (text) {
        onResult({
          text,
          isFinal: !!final,
          confidence: event.results[0]?.[0]?.confidence,
        });
      }
    };

    rec.onerror = (err) => {
      if (err.error !== 'no-speech') {
        console.warn('[WebSTT] error:', err.error);
      }
    };

    rec.onend = () => {
      this.isListening = false;
    };

    rec.start();
    this.recognition = rec;
    this.isListening = true;
  }

  async stop(): Promise<void> {
    if (this.recognition && this.isListening) {
      try {
        this.recognition.stop();
      } catch {
        // Ignore stop errors if already stopped
      }
      this.isListening = false;
      this.recognition = null;
    }
  }
}

export const webStt = new WebSttEngine();
