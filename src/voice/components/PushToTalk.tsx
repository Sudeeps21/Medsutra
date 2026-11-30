import { useEffect, useRef, useState } from 'react';
import clsx from 'clsx';
import type { LangCode, ListenResult } from '../../types';
import { listen, listenTyped, stopListening } from '../stt';
import { NoiseMeter } from './NoiseMeter';

export interface PushToTalkProps {
  lang: LangCode;
  onResult: (result: ListenResult) => void;
  onError?: (error: Error) => void;
  label?: string;
  disabled?: boolean;
}

export function PushToTalk({
  lang,
  onResult,
  onError,
  label = 'Hold to speak',
  disabled = false,
}: PushToTalkProps) {
  const [holding, setHolding] = useState(false);
  const [interim, setInterim] = useState('');
  const [typeMode, setTypeMode] = useState(false);
  const [typedText, setTypedText] = useState('');
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const listeningRef = useRef(false);

  useEffect(() => {
    if (typeMode) {
      textareaRef.current?.focus();
    }
  }, [typeMode]);

  const startHold = async () => {
    if (disabled || listeningRef.current) return;
    listeningRef.current = true;
    setHolding(true);
    setInterim('');

    try {
      const res = await listen({
        lang,
        onInterim: (t) => setInterim(t),
      });
      onResult(res);
    } catch (err) {
      onError?.(err instanceof Error ? err : new Error(String(err)));
    } finally {
      listeningRef.current = false;
      setHolding(false);
    }
  };

  const endHold = () => {
    if (!listeningRef.current) return;
    stopListening();
    setHolding(false);
  };

  const handleSendTyped = () => {
    const trimmed = typedText.trim();
    if (!trimmed) return;
    const res = listenTyped(trimmed, lang, 'typed');
    setTypedText('');
    onResult(res);
  };

  return (
    <div className="flex flex-col items-center gap-3 w-full">
      {!typeMode ? (
        <>
          <div className="min-h-[28px] text-center text-[16px] text-slate-700 px-3">
            {interim ? (
              <span className="italic bg-slate-100 px-3 py-1 rounded-lg inline-block">
                “{interim}”
              </span>
            ) : (
              <span className="text-slate-500">{holding ? 'Listening…' : label}</span>
            )}
          </div>

          <button
            type="button"
            disabled={disabled}
            onPointerDown={startHold}
            onPointerUp={endHold}
            onPointerCancel={endHold}
            onPointerLeave={() => {
              if (holding) endHold();
            }}
            onKeyDown={(e) => {
              if (e.key === ' ' || e.key === 'Enter') {
                e.preventDefault();
                void startHold();
              }
            }}
            onKeyUp={(e) => {
              if (e.key === ' ' || e.key === 'Enter') {
                e.preventDefault();
                endHold();
              }
            }}
            className={clsx(
              'w-28 h-28 min-w-[96px] min-h-[96px] rounded-full flex flex-col items-center justify-center text-white font-bold shadow-lg select-none touch-none transition-transform',
              holding
                ? 'bg-teal-700 scale-95 ring-4 ring-teal-300'
                : 'bg-teal-600 hover:bg-teal-700 active:scale-95',
              disabled && 'opacity-50 cursor-not-allowed'
            )}
            aria-label={label}
          >
            <svg
              className="w-9 h-9 mb-1"
              fill="none"
              stroke="currentColor"
              strokeWidth={2}
              viewBox="0 0 24 24"
              aria-hidden="true"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M12 18.75a6 6 0 006-6v-1.5m-6 7.5a6 6 0 01-6-6v-1.5m6 7.5v3.75m-3.75 0h7.5M12 15.75a3 3 0 01-3-3V4.5a3 3 0 116 0v8.25a3 3 0 01-3 3z"
              />
            </svg>
            <span className="text-[16px] leading-tight px-2 text-center">
              {holding ? 'Release' : 'Hold'}
            </span>
          </button>

          <NoiseMeter enabled={!disabled} />
        </>
      ) : (
        <div className="w-full flex flex-col gap-2 bg-white border border-slate-300 rounded-xl p-3">
          <label className="text-[16px] font-medium text-slate-700" htmlFor="wispr-flow-input">
            Dictate with Wispr Flow or type
          </label>
          <textarea
            id="wispr-flow-input"
            ref={textareaRef}
            rows={3}
            value={typedText}
            onChange={(e) => setTypedText(e.target.value)}
            placeholder="Speak via Wispr Flow or type here…"
            className="w-full rounded-lg border border-slate-300 p-3 text-[18px] text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600"
          />
          <button
            type="button"
            disabled={disabled || !typedText.trim()}
            onClick={handleSendTyped}
            className="min-h-[56px] w-full rounded-xl bg-teal-600 hover:bg-teal-700 disabled:opacity-50 text-white font-semibold px-4 py-2"
          >
            Send
          </button>
        </div>
      )}

      <button
        type="button"
        onClick={() => setTypeMode((m) => !m)}
        className="min-h-[44px] px-3 py-1.5 text-[16px] font-medium text-teal-700 underline underline-offset-2"
      >
        {typeMode ? 'Use Push-to-Talk Mic' : 'Type / Wispr Flow'}
      </button>
    </div>
  );
}
