import { useEffect, useState } from 'react';
import { FaultGraph } from '../../components/FaultGraph';
import {
  DEFAULT_VERIFY_LANGS,
  NumberFidelityError,
  applyAnswer,
  compileTranscript,
  gapToQuestion,
  gate,
  subscribeOfflineReplay,
  validate,
  verifyTree,
} from '../../engine';
import { SAMPLE_BME_HINGLISH, SAMPLE_BME_TANGLISH } from '../../fixtures/samples';
import type { FaultTree, Gap, LangCode, ListenResult } from '../../types';
import { PushToTalk, listenTyped, recordClip, speak } from '../../voice';
import { saveTree } from '../store';
import { t } from '../strings';

type CapturePhase =
  | 'IDLE'
  | 'COMPILING'
  | 'REVIEW_GAPS'
  | 'ASK_GAP'
  | 'ANSWERING'
  | 'CONFIRM_NUMBER'
  | 'RECORD_CLIP'
  | 'READY_TO_VERIFY'
  | 'VERIFYING'
  | 'VERIFIED';

export interface CaptureModeProps {
  lang: LangCode;
  initialTranscript?: string;
  onBackToHome?: () => void;
}

export function CaptureMode({ lang, initialTranscript = '', onBackToHome }: CaptureModeProps) {
  const [phase, setPhase] = useState<CapturePhase>('IDLE');
  const [tree, setTree] = useState<FaultTree | null>(null);
  const [transcript, setTranscript] = useState(initialTranscript);
  const [gaps, setGaps] = useState<Gap[]>([]);
  const [question, setQuestion] = useState('');
  const [lastCreatedIds, setLastCreatedIds] = useState<string[]>([]);
  const [pendingNumbers, setPendingNumbers] = useState<{ value: number; unit: string }[]>([]);
  const [pendingAnswerText, setPendingAnswerText] = useState('');
  const [errorAlert, setErrorAlert] = useState<{
    title: string;
    detail: string;
    invented?: number[];
  } | null>(null);
  const [recordingClip, setRecordingClip] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [offlineReplay, setOfflineReplay] = useState(false);

  useEffect(() => {
    return subscribeOfflineReplay(setOfflineReplay);
  }, []);

  const syncGapsAndPhase = (nextTree: FaultTree) => {
    const nextGaps = validate(nextTree);
    setTree(nextTree);
    setGaps(nextGaps);
    if (nextGaps.length === 0) {
      setPhase('READY_TO_VERIFY');
    } else {
      setPhase('ASK_GAP');
    }
  };

  // Load gap question whenever entering ASK_GAP with gaps[0]
  useEffect(() => {
    if (phase !== 'ASK_GAP' || !tree || gaps.length === 0) return;
    let cancelled = false;
    (async () => {
      const q = await gapToQuestion(gaps[0], lang, tree);
      if (cancelled) return;
      setQuestion(q);
      setPhase('ANSWERING');
      void speak(q, lang);
    })();
    return () => {
      cancelled = true;
    };
  }, [phase, tree, gaps, lang]);

  const runCompile = async (res: ListenResult) => {
    setErrorAlert(null);
    setTranscript(res.transcript);
    setPhase('COMPILING');
    try {
      const compiled = await compileTranscript(res.transcript, tree);
      syncGapsAndPhase(compiled);
    } catch (err) {
      if (err instanceof NumberFidelityError) {
        setErrorAlert({
          title: 'Number fidelity check blocked invented numbers',
          detail: err.message,
          invented: err.inventedNumbers,
        });
      } else {
        setErrorAlert({
          title: 'Compile error',
          detail: err instanceof Error ? err.message : String(err),
        });
      }
      setPhase(tree ? 'ANSWERING' : 'IDLE');
    }
  };

  const applyBmeAnswer = async (answerText: string) => {
    if (!tree || gaps.length === 0) return;
    setErrorAlert(null);
    const prevIds = new Set(tree.nodes.map((n) => n.id));
    try {
      const updated = await applyAnswer(tree, gaps[0], answerText);
      const created = updated.nodes
        .filter((n) => !prevIds.has(n.id))
        .map((n) => n.id);
      setTree(updated);
      setGaps(validate(updated));
      setLastCreatedIds(created);
      if (created.length > 0) {
        setPhase('RECORD_CLIP');
      } else {
        syncGapsAndPhase(updated);
      }
    } catch (err) {
      if (err instanceof NumberFidelityError) {
        setErrorAlert({
          title: 'Number fidelity check blocked invented numbers',
          detail: err.message,
          invented: err.inventedNumbers,
        });
      } else {
        setErrorAlert({
          title: 'Could not apply answer',
          detail: err instanceof Error ? err.message : String(err),
        });
      }
      setPhase('ANSWERING');
    }
  };

  const handleAnswerResult = async (res: ListenResult) => {
    const gateRes = gate(res);
    if (!gateRes.ok) {
      if (gateRes.reason === 'NUMBER_NEEDS_CONFIRM') {
        setPendingNumbers(gateRes.numbers ?? []);
        setPendingAnswerText(res.transcript);
        setPhase('CONFIRM_NUMBER');
        return;
      }
      setErrorAlert({
        title: gateRes.reason === 'NOISE' ? 'Too much background noise' : 'Unclear audio',
        detail: t(gateRes.reason === 'NOISE' ? 'NOISE' : 'LOW_CONF', lang),
      });
      return;
    }
    await applyBmeAnswer(res.transcript);
  };

  const handleRecordClip = async () => {
    if (!tree) return;
    setRecordingClip(true);
    try {
      const { clip_id } = await recordClip(4000);
      const createdSet = new Set(lastCreatedIds);
      const updated: FaultTree = {
        ...tree,
        nodes: tree.nodes.map((n) =>
          createdSet.has(n.id)
            ? { ...n, audio_clip_id: clip_id, audio_clip_label: 'Engineer voice (4s)' }
            : n
        ),
      };
      syncGapsAndPhase(updated);
    } catch (err) {
      setErrorAlert({
        title: 'Clip recording failed',
        detail: err instanceof Error ? err.message : String(err),
      });
      syncGapsAndPhase(tree);
    } finally {
      setRecordingClip(false);
    }
  };

  const handleSkipClip = () => {
    if (!tree) return;
    syncGapsAndPhase(tree);
  };

  const handleVerifyAndPublish = async () => {
    if (!tree) return;
    setErrorAlert(null);
    setPhase('VERIFYING');
    try {
      const verified = await verifyTree(tree, DEFAULT_VERIFY_LANGS);
      saveTree(verified);
      setTree(verified);
      setGaps([]);
      setPhase('VERIFIED');
      setToast('Available in PHC Field Mode');
    } catch (err) {
      setErrorAlert({
        title: 'Verification failed',
        detail: err instanceof Error ? err.message : String(err),
      });
      setPhase('READY_TO_VERIFY');
    }
  };

  const handleResetNew = () => {
    setTree(null);
    setGaps([]);
    setTranscript('');
    setQuestion('');
    setLastCreatedIds([]);
    setErrorAlert(null);
    setToast(null);
    setPhase('IDLE');
  };

  const isVerified = tree?.status === 'verified';

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2 flex-wrap bg-white border border-slate-200 rounded-xl p-3">
        <div className="flex items-center gap-2 flex-wrap">
          {onBackToHome && (
            <button
              type="button"
              onClick={onBackToHome}
              className="min-h-[40px] px-3 py-1 rounded-xl border border-medsutra-600 bg-white text-sm font-bold text-medsutra-700 hover:bg-medsutra-50"
            >
              ← Home
            </button>
          )}
          <span
            className={`px-3 py-1 rounded-full text-[16px] font-bold ${
              isVerified
                ? 'bg-green-100 text-green-900 border border-green-400'
                : 'bg-amber-100 text-amber-900 border border-amber-400'
            }`}
            data-testid="capture-status-badge"
          >
            {isVerified ? 'Verified' : 'Draft'}
          </span>
          <span className="font-bold text-slate-900">
            {tree ? `${tree.device_name} (${tree.device_id})` : 'New Procedure'}
          </span>
          {offlineReplay && (
            <span
              className="px-2.5 py-0.5 rounded-full bg-slate-200 text-slate-800 text-[16px] font-semibold"
              data-testid="offline-replay-badge"
            >
              offline replay
            </span>
          )}
        </div>

        {tree && (
          <button
            type="button"
            onClick={handleResetNew}
            className="min-h-[44px] px-3 py-1 rounded-xl border border-slate-300 text-[16px] font-semibold text-slate-800"
          >
            New procedure
          </button>
        )}
      </div>

      {toast && (
        <div
          className="rounded-xl bg-green-600 text-white p-4 font-bold text-center shadow"
          data-testid="verified-toast"
        >
          ✓ {toast}
        </div>
      )}

      {errorAlert && (
        <div
          className="rounded-xl bg-amber-50 border-2 border-amber-500 p-4 space-y-2 text-amber-950"
          data-testid="capture-alert"
        >
          <p className="font-bold">{errorAlert.title}</p>
          <p className="text-[16px]">{errorAlert.detail}</p>
          {errorAlert.invented && (
            <p className="font-mono font-bold text-red-700">
              Invented: {errorAlert.invented.join(', ')}
            </p>
          )}
        </div>
      )}

      {phase === 'IDLE' && (
        <div className="rounded-2xl bg-white border border-slate-200 p-5 space-y-5 shadow-sm">
          <h2 className="text-xl font-bold text-slate-900 text-center">Dictate procedure</h2>
          <PushToTalk
            lang={lang}
            label="Dictate procedure"
            onResult={(res) => void runCompile(res)}
            onError={(err) =>
              setErrorAlert({ title: 'Mic error', detail: err.message })
            }
          />
          <div className="border-t border-slate-200 pt-4 space-y-2">
            <p className="text-[16px] text-slate-600 font-medium text-center">
              Sample BME procedures:
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => void runCompile(listenTyped(SAMPLE_BME_HINGLISH, 'hi'))}
                className="min-h-[56px] rounded-xl border border-teal-300 bg-teal-50 hover:bg-teal-100 text-teal-900 font-semibold px-4 py-2 text-[16px]"
              >
                Sample: Hinglish
              </button>
              <button
                type="button"
                onClick={() => void runCompile(listenTyped(SAMPLE_BME_TANGLISH, 'ta'))}
                className="min-h-[56px] rounded-xl border border-teal-300 bg-teal-50 hover:bg-teal-100 text-teal-900 font-semibold px-4 py-2 text-[16px]"
              >
                Sample: Tanglish
              </button>
            </div>
          </div>
        </div>
      )}

      {phase === 'COMPILING' && (
        <div className="rounded-2xl bg-white border border-slate-200 p-5 space-y-3 text-center">
          <div className="inline-block w-8 h-8 border-4 border-teal-600 border-t-transparent rounded-full animate-spin" />
          <p className="font-bold text-slate-900">Compiling spoken procedure into fault tree…</p>
          <p className="text-[16px] text-slate-700 bg-slate-50 rounded-lg p-3 border border-slate-200">
            “{transcript}”
          </p>
        </div>
      )}

      {tree && <FaultGraph tree={tree} gaps={gaps} activeGapIndex={0} />}

      {phase === 'ASK_GAP' && (
        <div className="rounded-xl bg-amber-50 border border-amber-400 p-4 text-center">
          Preparing gap question…
        </div>
      )}

      {phase === 'ANSWERING' && gaps.length > 0 && (
        <div
          className="rounded-2xl bg-amber-50 border-2 border-amber-500 p-5 space-y-4"
          data-testid="gap-question-card"
        >
          <div className="flex items-center justify-between">
            <span className="px-2.5 py-0.5 rounded-full bg-amber-200 text-amber-950 font-bold text-[16px]">
              Gap {gaps.length} remaining
            </span>
            <span className="text-[16px] font-mono text-amber-900">{gaps[0].kind}</span>
          </div>
          <p className="text-xl font-bold text-slate-900">{question}</p>
          <PushToTalk
            lang={lang}
            label="Answer gap"
            onResult={(res) => void handleAnswerResult(res)}
            onError={(err) =>
              setErrorAlert({ title: 'Mic error', detail: err.message })
            }
          />
        </div>
      )}

      {phase === 'CONFIRM_NUMBER' && (
        <div className="rounded-2xl bg-amber-50 border-2 border-amber-500 p-5 space-y-4 text-center">
          <p className="font-bold text-lg text-amber-950">
            {t('CONFIRM_NUMBER', lang, {
              n: pendingNumbers
                .map((n) => `${n.value}${n.unit ? ` ${n.unit}` : ''}`)
                .join(', '),
            })}
          </p>
          <div className="text-4xl font-extrabold text-slate-900">
            {pendingNumbers
              .map((n) => `${n.value}${n.unit ? ` ${n.unit}` : ''}`)
              .join(', ')}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => void applyBmeAnswer(pendingAnswerText)}
              className="min-h-[64px] rounded-xl bg-teal-600 text-white font-bold text-xl"
            >
              YES
            </button>
            <button
              type="button"
              onClick={() => setPhase('ANSWERING')}
              className="min-h-[64px] rounded-xl bg-slate-800 text-white font-bold text-xl"
            >
              NO
            </button>
          </div>
        </div>
      )}

      {phase === 'RECORD_CLIP' && (
        <div
          className="rounded-2xl bg-white border-2 border-teal-500 p-5 space-y-4 text-center"
          data-testid="record-clip-card"
        >
          <p className="text-xl font-bold text-slate-900">
            Now say it in 4 seconds for the nurse
          </p>
          <p className="text-[16px] text-slate-600">
            Optional: record a short reassuring voice clip attached to this step.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <button
              type="button"
              disabled={recordingClip}
              onClick={() => void handleRecordClip()}
              className="min-h-[56px] rounded-xl bg-teal-600 hover:bg-teal-700 text-white font-bold px-4 py-2 disabled:opacity-50"
            >
              {recordingClip ? 'Recording (4s)…' : '🎙 Record 4s clip'}
            </button>
            <button
              type="button"
              disabled={recordingClip}
              onClick={handleSkipClip}
              className="min-h-[56px] rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-900 font-semibold px-4 py-2"
            >
              Skip clip
            </button>
          </div>
        </div>
      )}

      {phase === 'READY_TO_VERIFY' && (
        <div className="rounded-2xl bg-green-50 border-2 border-green-600 p-5 space-y-3 text-center">
          <p className="text-lg font-bold text-green-950">
            All safety checks and branches are complete!
          </p>
          <button
            type="button"
            onClick={() => void handleVerifyAndPublish()}
            className="w-full min-h-[64px] rounded-xl bg-teal-600 hover:bg-teal-700 text-white font-extrabold text-xl shadow"
          >
            Verify &amp; Publish
          </button>
        </div>
      )}

      {phase === 'VERIFYING' && (
        <div className="rounded-2xl bg-white border border-slate-200 p-5 text-center space-y-2">
          <div className="inline-block w-8 h-8 border-4 border-teal-600 border-t-transparent rounded-full animate-spin" />
          <p className="font-bold text-slate-900">
            Pre-translating approved steps into 8 Indian languages…
          </p>
        </div>
      )}
    </div>
  );
}
