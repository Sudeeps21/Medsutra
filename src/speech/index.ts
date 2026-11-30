import { Capacitor } from '@capacitor/core';
import type { LangChip, SttEngine } from './types';
import { webStt } from './webStt';
import { nativeStt } from './nativeStt';
import { whisperStt } from './whisperStt';
import { nativeTts } from './nativeTts';

export * from './types';
export * from './webStt';
export * from './nativeStt';
export * from './whisperStt';
export * from './nativeTts';

/**
 * Engine Selection Logic (Section 6.3 of build guide)
 *
 * 1. If not native platform -> webStt (for browser testing/playwright)
 * 2. Else if chip is hindi or tamil -> nativeStt (offline native Android recognizer)
 * 3. Else (hinglish or tanglish) -> whisperStt if online, else nativeStt with en-IN
 */
export function selectSttEngine(
  lang: LangChip,
  isNative: boolean = Capacitor.isNativePlatform(),
  isOnline: boolean = typeof navigator !== 'undefined' ? navigator.onLine : true
): SttEngine {
  if (!isNative) {
    return webStt;
  }

  if (lang === 'hindi' || lang === 'tamil') {
    return nativeStt;
  }

  // Hinglish or Tanglish code-switched speech
  if (isOnline) {
    return whisperStt;
  }

  // Fallback to native en-IN if offline
  return nativeStt;
}

export const speechEngine = {
  selectSttEngine,
  webStt,
  nativeStt,
  whisperStt,
  tts: nativeTts,
};

export default speechEngine;
