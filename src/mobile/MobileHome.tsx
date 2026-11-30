import React, { useState, useEffect, useRef } from 'react';
import type { LangChip } from '../speech/types';
import type { SttEngine } from '../speech/types';
import { selectSttEngine } from '../speech';
import { LanguageChips } from './components/LanguageChips';
import { RecordButton } from './components/RecordButton';
import { TranscriptBox } from './components/TranscriptBox';
import { ModeButtons } from './components/ModeButtons';
import { SAMPLE_BME_HINGLISH, SAMPLE_NURSE_TAMIL, SAMPLE_NURSE_HINDI } from '../fixtures/samples';

export interface MobileHomeProps {
  onSelectNurse: (transcript: string, lang: LangChip) => void;
  onSelectEngineer: (transcript: string, lang: LangChip) => void;
  onOpenDesktopView?: () => void;
}

export const MobileHome: React.FC<MobileHomeProps> = ({
  onSelectNurse,
  onSelectEngineer,
  onOpenDesktopView,
}) => {
  const [selectedLang, setSelectedLang] = useState<LangChip>('hinglish');
  const [transcript, setTranscript] = useState('');
  const [isRecording, setIsRecording] = useState(false);
  const [duration, setDuration] = useState(0);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const timerRef = useRef<number | null>(null);

  // Timer effect for recording duration
  useEffect(() => {
    if (isRecording) {
      setDuration(0);
      timerRef.current = window.setInterval(() => {
        setDuration((prev) => prev + 1);
      }, 1000);
    } else {
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
    }
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [isRecording]);

  const currentEngineRef = useRef<SttEngine | null>(null);

  const handleToggleRecord = async () => {
    setErrorMessage(null);
    if (!isRecording) {
      try {
        const engine = selectSttEngine(selectedLang);
        currentEngineRef.current = engine;
        const available = await engine.isAvailable();
        if (!available) {
          // If native or web speech is unavailable in test environment, use fallback sample text
          setIsRecording(true);
          const sampleText =
            selectedLang === 'tamil'
              ? SAMPLE_NURSE_TAMIL
              : selectedLang === 'hindi'
              ? SAMPLE_NURSE_HINDI
              : SAMPLE_BME_HINGLISH;
          setTimeout(() => {
            setTranscript(sampleText);
            setIsRecording(false);
          }, 1200);
          return;
        }

        const granted = await engine.requestPermission();
        if (!granted) {
          setErrorMessage('Microphone permission denied.');
          return;
        }

        setIsRecording(true);
        await engine.start(selectedLang, (result) => {
          setTranscript(result.text);
        });
      } catch (err: unknown) {
        setIsRecording(false);
        const msg = err instanceof Error ? err.message : String(err);
        setErrorMessage(msg);
      }
    } else {
      setIsRecording(false);
      if (currentEngineRef.current) {
        try {
          await currentEngineRef.current.stop();
        } catch {
          // Ignored
        }
      }
    }
  };

  const handleNurse = () => {
    if (transcript.trim()) {
      onSelectNurse(transcript.trim(), selectedLang);
    }
  };

  const handleEngineer = () => {
    if (transcript.trim()) {
      onSelectEngineer(transcript.trim(), selectedLang);
    }
  };

  const hasText = transcript.trim().length > 0;

  return (
    <div className="min-h-screen bg-white text-slate-900 flex flex-col justify-between max-w-md mx-auto px-4 py-3 sm:py-5 font-sans">
      {/* Top Header */}
      <header className="flex items-center justify-between pb-3 border-b border-medsutra-200">
        <div className="flex items-center gap-2">
          {/* Medical Sutra Logo Icon */}
          <div className="w-10 h-10 rounded-xl bg-medsutra-600 flex items-center justify-center text-white shadow-sm font-black text-xl">
            M
          </div>
          <div>
            <h1 className="text-xl font-black text-medsutra-900 tracking-tight leading-none">
              MedSutra
            </h1>
            <span className="text-[11px] font-semibold text-medsutra-700 tracking-wide uppercase">
              Biomedical Voice Triage
            </span>
          </div>
        </div>

        {onOpenDesktopView && (
          <button
            type="button"
            onClick={onOpenDesktopView}
            className="text-xs px-2.5 py-1.5 rounded-lg border border-slate-300 text-slate-600 hover:bg-slate-100 transition whitespace-nowrap"
            title="Switch to Desktop / Web View"
          >
            Desktop Mode
          </button>
        )}
      </header>

      {/* Main Content Area */}
      <main className="flex-1 flex flex-col justify-around py-3">
        {/* Language Selection Chips */}
        <div>
          <p className="text-xs font-bold text-center text-slate-500 uppercase tracking-wider mb-1">
            Select Language
          </p>
          <LanguageChips
            selected={selectedLang}
            onChange={(lang) => setSelectedLang(lang)}
            disabled={isRecording}
          />
        </div>

        {/* Big Round Record Button */}
        <RecordButton
          isRecording={isRecording}
          onToggleRecord={handleToggleRecord}
          durationSeconds={duration}
          errorMessage={errorMessage}
        />

        {/* Speech-to-Text Transcript Box */}
        <TranscriptBox
          transcript={transcript}
          onChange={setTranscript}
          lang={selectedLang}
          isListening={isRecording}
        />

        {/* Quick sample fillers for testing without microphone */}
        <div className="flex items-center justify-center gap-2 pt-1">
          <span className="text-xs text-slate-400">Sample:</span>
          <button
            type="button"
            onClick={() => setTranscript(SAMPLE_NURSE_TAMIL)}
            className="text-xs text-medsutra-700 underline hover:text-medsutra-900"
          >
            Tamil
          </button>
          <span className="text-slate-300">|</span>
          <button
            type="button"
            onClick={() => setTranscript(SAMPLE_NURSE_HINDI)}
            className="text-xs text-medsutra-700 underline hover:text-medsutra-900"
          >
            Hindi
          </button>
          <span className="text-slate-300">|</span>
          <button
            type="button"
            onClick={() => setTranscript(SAMPLE_BME_HINGLISH)}
            className="text-xs text-medsutra-700 underline hover:text-medsutra-900"
          >
            Hinglish
          </button>
        </div>
      </main>

      {/* Bottom Mode Switch Buttons */}
      <footer className="pt-2 border-t border-slate-100">
        <ModeButtons
          onNurseClick={handleNurse}
          onEngineerClick={handleEngineer}
          disabled={!hasText}
        />
      </footer>
    </div>
  );
};

export default MobileHome;
