import { useEffect, useReducer, useState } from 'react';
import { buildTicket, gate, matchSymptom } from '../../engine';
import { SAMPLE_NURSE_HINDI, SAMPLE_NURSE_TAMIL } from '../../fixtures/samples';
import type { FaultTree, FTNode, GateResult, LangCode, ListenResult, Ticket } from '../../types';
import {
  LANG_NATIVE_LABELS,
  LangPicker,
  PushToTalk,
  detectLangFromText,
  listenTyped,
  playClip,
  speak,
} from '../../voice';
import { saveTicket, useTickets, useTrees } from '../store';
import { t } from '../strings';
import { classifyYesNoDone } from '../yesno';
import { TicketView } from './TicketView';

type FieldPhase =
  | 'IDLE'
  | 'LISTENING'
  | 'GATING'
  | 'CONFIRM_NUMBER'
  | 'REPROMPT'
  | 'PICK_LANG'
  | 'MATCHING'
  | 'NO_GUIDE'
  | 'SAFETY'
  | 'CHECK'
  | 'ACTION'
  | 'ESCALATE'
  | 'TICKET';

interface FieldState {
  phase: FieldPhase;
  lang: LangCode;
  detectedLang: LangCode | null;
  symptomText: string;
  pendingResult: ListenResult | null;
  repromptReason: 'NOISE' | 'LOW_CONF' | null;
  confirmNumbers: { value: number; unit: string }[];
  returnToPhase: 'MATCHING' | 'CHECK' | 'SAFETY';
  tree: FaultTree | null;
  currentNodeId: string | null;
  path: string[];
  ticket: Ticket | null;
  errorMsg: string | null;
}

type FieldAction =
  | { type: 'RESET'; lang: LangCode }
  | { type: 'SET_LANG'; lang: LangCode }
  | { type: 'GOT_LISTEN'; result: ListenResult; detected: LangCode | null; gateRes: GateResult }
  | { type: 'PICKED_LANG'; lang: LangCode }
  | { type: 'CONFIRM_NUM_YES' }
  | { type: 'CONFIRM_NUM_NO' }
  | { type: 'MATCHED'; tree: FaultTree | null }
  | { type: 'ADVANCE_NODE'; nextId: string; pathEntry?: string }
  | { type: 'ACTION_FIXED' }
  | { type: 'TO_ESCALATE'; escalateNodeId?: string }
  | { type: 'TO_TICKET'; ticket: Ticket }
  | { type: 'UPDATE_TICKET_WARD'; ward: string }
  | { type: 'SET_ERROR'; message: string };

function extractWard(text: string): string | undefined {
  const m = text.match(/\bward\s+([a-z0-9-]+)\b/i);
  return m ? `Ward ${m[1]}` : undefined;
}

function getInitialState(lang: LangCode): FieldState {
  return {
    phase: 'IDLE',
    lang,
    detectedLang: null,
    symptomText: '',
    pendingResult: null,
    repromptReason: null,
    confirmNumbers: [],
    returnToPhase: 'MATCHING',
    tree: null,
    currentNodeId: null,
    path: [],
    ticket: null,
    errorMsg: null,
  };
}

function phaseForNode(node: FTNode | undefined): FieldPhase {
  if (!node) return 'ESCALATE';
  if (node.type === 'SafetyLockout') return 'SAFETY';
  if (node.type === 'Check') return 'CHECK';
  if (node.type === 'Action') return 'ACTION';
  if (node.type === 'Escalate') return 'ESCALATE';
  return 'CHECK';
}

function fieldReducer(state: FieldState, action: FieldAction): FieldState {
  switch (action.type) {
    case 'RESET':
      return getInitialState(action.lang);

    case 'SET_LANG':
      return { ...state, lang: action.lang };

    case 'SET_ERROR':
      return { ...state, errorMsg: action.message };

    case 'GOT_LISTEN': {
      const { result, detected, gateRes } = action;
      const inStep = state.phase === 'CHECK' || state.phase === 'SAFETY' || state.returnToPhase !== 'MATCHING';
      const activeReturn: 'MATCHING' | 'CHECK' | 'SAFETY' =
        state.phase === 'CHECK'
          ? 'CHECK'
          : state.phase === 'SAFETY'
            ? 'SAFETY'
            : state.phase === 'REPROMPT' || state.phase === 'CONFIRM_NUMBER'
              ? state.returnToPhase
              : 'MATCHING';

      if (!gateRes.ok) {
        if (gateRes.reason === 'NUMBER_NEEDS_CONFIRM') {
          return {
            ...state,
            phase: 'CONFIRM_NUMBER',
            pendingResult: result,
            confirmNumbers: gateRes.numbers ?? [],
            returnToPhase: activeReturn,
            errorMsg: null,
          };
        }
        return {
          ...state,
          phase: 'REPROMPT',
          pendingResult: result,
          repromptReason: gateRes.reason === 'NOISE' ? 'NOISE' : 'LOW_CONF',
          returnToPhase: activeReturn,
          errorMsg: null,
        };
      }

      if (activeReturn === 'MATCHING') {
        if (!detected) {
          return {
            ...state,
            phase: 'PICK_LANG',
            symptomText: result.transcript,
            detectedLang: null,
            pendingResult: result,
            errorMsg: null,
          };
        }
        return {
          ...state,
          phase: 'MATCHING',
          lang: detected,
          detectedLang: detected,
          symptomText: result.transcript,
          pendingResult: result,
          errorMsg: null,
        };
      }

      // Voice answer during CHECK or SAFETY
      if (inStep) {
        return {
          ...state,
          phase: activeReturn,
          pendingResult: result,
          errorMsg: null,
        };
      }

      return state;
    }

    case 'PICKED_LANG':
      return {
        ...state,
        lang: action.lang,
        detectedLang: action.lang,
        phase: 'MATCHING',
      };

    case 'CONFIRM_NUM_YES': {
      if (!state.pendingResult) return state;
      if (state.returnToPhase === 'MATCHING') {
        const detected = state.detectedLang ?? detectLangFromText(state.pendingResult.transcript);
        if (!detected) {
          return {
            ...state,
            phase: 'PICK_LANG',
            symptomText: state.pendingResult.transcript,
          };
        }
        return {
          ...state,
          phase: 'MATCHING',
          lang: detected,
          detectedLang: detected,
          symptomText: state.pendingResult.transcript,
        };
      }
      return {
        ...state,
        phase: state.returnToPhase,
      };
    }

    case 'CONFIRM_NUM_NO':
      return state.returnToPhase === 'MATCHING'
        ? getInitialState(state.lang)
        : { ...state, phase: state.returnToPhase, pendingResult: null };

    case 'MATCHED': {
      if (!action.tree) {
        return { ...state, phase: 'NO_GUIDE', tree: null };
      }
      const rootNode = action.tree.nodes.find((n) => n.id === action.tree!.root);
      const firstId = rootNode?.type === 'Symptom' ? rootNode.next ?? rootNode.id : action.tree.root;
      const firstNode = action.tree.nodes.find((n) => n.id === firstId);
      const nextPhase = phaseForNode(firstNode);
      const initialPath = rootNode ? [rootNode.id] : [];
      if (firstNode) initialPath.push(firstNode.id);
      return {
        ...state,
        tree: action.tree,
        currentNodeId: firstNode?.id ?? null,
        path: initialPath,
        phase: nextPhase,
      };
    }

    case 'ADVANCE_NODE': {
      if (!state.tree) return state;
      const nextNode = state.tree.nodes.find((n) => n.id === action.nextId);
      const updatedPath = action.pathEntry
        ? [...state.path.slice(0, -1), action.pathEntry, ...(nextNode ? [nextNode.id] : [])]
        : [...state.path, ...(nextNode ? [nextNode.id] : [])];
      return {
        ...state,
        currentNodeId: nextNode?.id ?? null,
        path: updatedPath,
        phase: phaseForNode(nextNode),
      };
    }

    case 'ACTION_FIXED':
      return getInitialState(state.lang);

    case 'TO_ESCALATE': {
      if (!state.tree) return state;
      const escNode = action.escalateNodeId
        ? state.tree.nodes.find((n) => n.id === action.escalateNodeId)
        : state.tree.nodes.find((n) => n.type === 'Escalate');
      return {
        ...state,
        phase: 'ESCALATE',
        currentNodeId: escNode?.id ?? state.currentNodeId,
        path: escNode && state.path[state.path.length - 1] !== escNode.id
          ? [...state.path, escNode.id]
          : state.path,
      };
    }

    case 'TO_TICKET':
      return { ...state, phase: 'TICKET', ticket: action.ticket };

    case 'UPDATE_TICKET_WARD': {
      if (!state.ticket) return state;
      return {
        ...state,
        ticket: { ...state.ticket, ward: action.ward || undefined },
      };
    }

    default:
      return state;
  }
}

export interface FieldModeProps {
  lang: LangCode;
  onLangChange: (lang: LangCode) => void;
  initialTranscript?: string;
  onBackToHome?: () => void;
}

export function FieldMode({ lang, onLangChange, initialTranscript, onBackToHome }: FieldModeProps) {
  const trees = useTrees();
  const tickets = useTickets();
  const [state, dispatch] = useReducer(fieldReducer, lang, getInitialState);
  const [drawerOpen, setDrawerOpen] = useState(false);

  // Keep external header lang synced if user overrides in IDLE
  useEffect(() => {
    if (state.phase === 'IDLE' && state.lang !== lang) {
      dispatch({ type: 'SET_LANG', lang });
    }
  }, [lang, state.phase, state.lang]);

  const currentNode =
    state.tree && state.currentNodeId
      ? state.tree.nodes.find((n) => n.id === state.currentNodeId)
      : undefined;

  // Handle MATCHING phase
  useEffect(() => {
    if (state.phase !== 'MATCHING') return;
    let cancelled = false;
    (async () => {
      const verified = trees.filter((tr) => tr.status === 'verified');
      const matched = await matchSymptom(state.symptomText, verified);
      if (cancelled) return;
      const found = matched.tree_id
        ? verified.find((tr) => tr.id === matched.tree_id) ?? null
        : null;
      dispatch({ type: 'MATCHED', tree: found });
    })();
    return () => {
      cancelled = true;
    };
  }, [state.phase, state.symptomText, trees]);

  // Handle NO_GUIDE -> speak + auto-create ticket
  useEffect(() => {
    if (state.phase !== 'NO_GUIDE') return;
    let cancelled = false;
    void speak(t('NO_GUIDE', state.lang), state.lang);
    const timer = window.setTimeout(() => {
      if (cancelled) return;
      const ticket = buildTicket({
        tree: null,
        path: [],
        symptom_text: state.symptomText,
        lang: state.lang,
        ward: extractWard(state.symptomText),
      });
      saveTicket(ticket);
      dispatch({ type: 'TO_TICKET', ticket });
    }, 300);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [state.phase, state.lang, state.symptomText]);

  // Speak SAFETY, CHECK, ACTION, REPROMPT, CONFIRM_NUMBER prompts
  useEffect(() => {
    if (state.phase === 'REPROMPT' && state.repromptReason) {
      void speak(t(state.repromptReason, state.lang), state.lang);
    } else if (state.phase === 'CONFIRM_NUMBER') {
      const formatted = state.confirmNumbers
        .map((n) => `${n.value}${n.unit ? ` ${n.unit}` : ''}`)
        .join(', ');
      void speak(t('CONFIRM_NUMBER', state.lang, { n: formatted }), state.lang);
    } else if (state.phase === 'PICK_LANG') {
      void speak(t('PICK_LANG', state.lang), state.lang);
    } else if (
      (state.phase === 'SAFETY' || state.phase === 'CHECK' || state.phase === 'ACTION') &&
      currentNode
    ) {
      const text = currentNode.i18n[state.lang] ?? currentNode.canonical_prompt;
      void speak(text, state.lang);
    }
  }, [state.phase, state.lang, state.repromptReason, state.confirmNumbers, currentNode]);

  // Handle ESCALATE: speak Hard Safety Stop + auto-build ticket
  useEffect(() => {
    if (state.phase !== 'ESCALATE') return;
    let cancelled = false;
    const nodeText = currentNode
      ? currentNode.i18n[state.lang] ?? currentNode.canonical_prompt
      : '';
    const hardStop = `${nodeText} ${t('HARD_STOP', state.lang)}`.trim();
    void speak(hardStop, state.lang);

    const timer = window.setTimeout(() => {
      if (cancelled) return;
      const ticket = buildTicket({
        tree: state.tree,
        path: state.path,
        symptom_text: state.symptomText,
        lang: state.lang,
        ward: extractWard(state.symptomText),
      });
      saveTicket(ticket);
      dispatch({ type: 'TO_TICKET', ticket });
    }, 900);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [state.phase, state.tree, state.path, state.symptomText, state.lang, currentNode]);

  const handleListenResult = (res: ListenResult) => {
    const gateRes = gate(res);
    const detected = detectLangFromText(res.transcript);
    if (gateRes.ok && detected && state.phase === 'IDLE') {
      onLangChange(detected);
    }

    if (gateRes.ok && (state.phase === 'CHECK' || state.phase === 'SAFETY')) {
      const cls = classifyYesNoDone(res.transcript);
      if (state.phase === 'SAFETY' && cls === 'DONE' && currentNode?.next) {
        dispatch({ type: 'ADVANCE_NODE', nextId: currentNode.next });
        return;
      }
      if (state.phase === 'CHECK' && currentNode && (cls === 'YES' || cls === 'NO')) {
        const nextId = cls === 'YES' ? currentNode.yes_next : currentNode.no_next;
        if (nextId) {
          dispatch({
            type: 'ADVANCE_NODE',
            nextId,
            pathEntry: `${currentNode.id}:${cls}`,
          });
          return;
        }
      }
    }

    dispatch({ type: 'GOT_LISTEN', result: res, detected, gateRes });
  };

  useEffect(() => {
    if (initialTranscript && state.phase === 'IDLE') {
      const detected = detectLangFromText(initialTranscript) || lang;
      handleListenResult(listenTyped(initialTranscript, detected));
    }
  }, [initialTranscript]);

  const handleCheckAnswer = (answer: 'YES' | 'NO') => {
    if (!currentNode) return;
    const nextId = answer === 'YES' ? currentNode.yes_next : currentNode.no_next;
    if (!nextId) {
      dispatch({ type: 'TO_ESCALATE' });
      return;
    }
    dispatch({
      type: 'ADVANCE_NODE',
      nextId,
      pathEntry: `${currentNode.id}:${answer}`,
    });
  };

  const handleViewTicketNow = () => {
    const ticket = buildTicket({
      tree: state.tree,
      path: state.path,
      symptom_text: state.symptomText,
      lang: state.lang,
      ward: extractWard(state.symptomText),
    });
    saveTicket(ticket);
    dispatch({ type: 'TO_TICKET', ticket });
  };

  const nodeDisplayText = currentNode
    ? currentNode.i18n[state.lang] ?? currentNode.canonical_prompt
    : '';

  const rootCanonicalSymptom = state.tree?.nodes.find((n) => n.id === state.tree?.root)
    ?.canonical_prompt;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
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
          {state.detectedLang && (
            <span
              className="px-3 py-1 rounded-full bg-teal-50 border border-teal-200 text-teal-900 text-[16px] font-semibold"
              data-testid="detected-lang-badge"
            >
              {LANG_NATIVE_LABELS[state.detectedLang]}
            </span>
          )}
          {state.tree && (
            <span className="px-3 py-1 rounded-full bg-slate-100 border border-slate-200 text-slate-800 text-[16px] font-medium">
              {state.tree.device_id}
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={() => setDrawerOpen((o) => !o)}
          className="min-h-[44px] px-3 py-1.5 rounded-xl border border-slate-300 bg-white text-[16px] font-semibold text-slate-800"
        >
          Tickets ({tickets.length})
        </button>
      </div>

      {drawerOpen && (
        <div className="rounded-xl bg-white border border-slate-300 p-3 space-y-2">
          <div className="flex items-center justify-between">
            <h3 className="font-bold text-slate-900">Past Maintenance Tickets</h3>
            <button
              type="button"
              onClick={() => setDrawerOpen(false)}
              className="text-[16px] text-teal-700 font-semibold"
            >
              Close
            </button>
          </div>
          {tickets.length === 0 ? (
            <p className="text-[16px] text-slate-500">No tickets yet.</p>
          ) : (
            <ul className="space-y-2 max-h-60 overflow-y-auto">
              {tickets.map((tk) => (
                <li
                  key={tk.ticket_id}
                  className="border border-slate-200 rounded-lg p-2.5 text-[16px] flex items-center justify-between gap-2"
                >
                  <div>
                    <p className="font-mono font-semibold text-teal-800">{tk.ticket_id}</p>
                    <p className="text-slate-700">
                      {tk.device_id} · {tk.suspected_part ?? tk.reason}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setDrawerOpen(false);
                      dispatch({ type: 'TO_TICKET', ticket: tk });
                    }}
                    className="min-h-[44px] px-3 rounded-lg bg-slate-100 font-semibold text-slate-900"
                  >
                    Open
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {state.errorMsg && (
        <div className="rounded-xl bg-red-50 border border-red-300 p-3 text-red-900 text-[16px]">
          {state.errorMsg}
        </div>
      )}

      {state.phase === 'IDLE' && (
        <div className="rounded-2xl bg-white border border-slate-200 p-5 space-y-5 shadow-sm">
          <h2 className="text-xl font-bold text-slate-900 text-center">Describe the alarm</h2>
          <PushToTalk
            lang={state.lang}
            label="Describe the alarm"
            onResult={handleListenResult}
            onError={(err) => dispatch({ type: 'SET_ERROR', message: err.message })}
          />
          <div className="border-t border-slate-200 pt-4 space-y-2">
            <p className="text-[16px] text-slate-600 font-medium text-center">
              Sample nurse reports (offline-ready):
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => handleListenResult(listenTyped(SAMPLE_NURSE_TAMIL, 'ta'))}
                className="min-h-[56px] rounded-xl border border-teal-300 bg-teal-50 hover:bg-teal-100 text-teal-900 font-semibold px-4 py-2 text-[16px]"
              >
                Sample: Tamil nurse
              </button>
              <button
                type="button"
                onClick={() => handleListenResult(listenTyped(SAMPLE_NURSE_HINDI, 'hi'))}
                className="min-h-[56px] rounded-xl border border-teal-300 bg-teal-50 hover:bg-teal-100 text-teal-900 font-semibold px-4 py-2 text-[16px]"
              >
                Sample: Hindi nurse
              </button>
            </div>
          </div>
        </div>
      )}

      {state.phase === 'REPROMPT' && (
        <div
          className="rounded-2xl bg-amber-50 border-2 border-amber-500 p-5 space-y-4"
          data-testid="reprompt-card"
        >
          <p className="text-xl font-bold text-amber-950">
            {t(state.repromptReason === 'NOISE' ? 'NOISE' : 'LOW_CONF', state.lang)}
          </p>
          <PushToTalk
            lang={state.lang}
            label="Retry mic"
            onResult={handleListenResult}
            onError={(err) => dispatch({ type: 'SET_ERROR', message: err.message })}
          />
          {state.returnToPhase === 'CHECK' && currentNode && (
            <div className="grid grid-cols-2 gap-3 pt-2">
              <button
                type="button"
                onClick={() => handleCheckAnswer('YES')}
                className="min-h-[80px] rounded-xl bg-teal-600 text-white font-bold text-xl"
              >
                YES
              </button>
              <button
                type="button"
                onClick={() => handleCheckAnswer('NO')}
                className="min-h-[80px] rounded-xl bg-slate-800 text-white font-bold text-xl"
              >
                NO
              </button>
            </div>
          )}
        </div>
      )}

      {state.phase === 'CONFIRM_NUMBER' && (
        <div
          className="rounded-2xl bg-amber-50 border-2 border-amber-500 p-5 space-y-5 text-center"
          data-testid="number-confirm-card"
        >
          <p className="text-lg font-semibold text-amber-950">
            {t('CONFIRM_NUMBER', state.lang, {
              n: state.confirmNumbers
                .map((n) => `${n.value}${n.unit ? ` ${n.unit}` : ''}`)
                .join(', '),
            })}
          </p>
          <div className="text-4xl font-extrabold text-slate-900 py-2">
            {state.confirmNumbers
              .map((n) => `${n.value}${n.unit ? ` ${n.unit}` : ''}`)
              .join(', ')}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => dispatch({ type: 'CONFIRM_NUM_YES' })}
              className="min-h-[80px] rounded-xl bg-teal-600 hover:bg-teal-700 text-white font-bold text-xl"
            >
              YES
            </button>
            <button
              type="button"
              onClick={() => dispatch({ type: 'CONFIRM_NUM_NO' })}
              className="min-h-[80px] rounded-xl bg-slate-800 hover:bg-slate-900 text-white font-bold text-xl"
            >
              NO
            </button>
          </div>
        </div>
      )}

      {state.phase === 'PICK_LANG' && (
        <div className="rounded-2xl bg-white border-2 border-teal-500 p-5 space-y-4 text-center">
          <p className="text-xl font-bold text-slate-900">{t('PICK_LANG', state.lang)}</p>
          <div className="flex justify-center">
            <LangPicker
              value={state.lang}
              onChange={(picked) => {
                onLangChange(picked);
                dispatch({ type: 'PICKED_LANG', lang: picked });
              }}
            />
          </div>
        </div>
      )}

      {state.phase === 'MATCHING' && (
        <div className="rounded-2xl bg-white border border-slate-200 p-6 text-center space-y-2">
          <div className="inline-block w-8 h-8 border-4 border-teal-600 border-t-transparent rounded-full animate-spin" />
          <p className="text-lg font-semibold text-slate-800">Finding verified guide…</p>
        </div>
      )}

      {state.phase === 'NO_GUIDE' && (
        <div className="rounded-2xl bg-amber-50 border-2 border-amber-500 p-5 text-center space-y-2">
          <p className="text-xl font-bold text-amber-950">{t('NO_GUIDE', state.lang)}</p>
        </div>
      )}

      {state.phase === 'SAFETY' && currentNode && (
        <div
          className="rounded-2xl bg-red-600 text-white p-6 space-y-5 shadow-lg"
          data-testid="safety-banner"
        >
          <div className="flex items-center gap-2 uppercase tracking-wide font-bold text-[16px]">
            <span>⚠ SAFETY LOCKOUT</span>
          </div>
          <p className="text-2xl font-extrabold leading-snug">{nodeDisplayText}</p>
          {currentNode.audio_clip_id && (
            <button
              type="button"
              onClick={() => void playClip(currentNode.audio_clip_id!)}
              className="w-full min-h-[56px] rounded-xl bg-red-800 hover:bg-red-900 border border-red-300 font-semibold text-white px-4 py-2 flex items-center justify-center gap-2"
            >
              <span>🔊 Play Engineer&apos;s Voice</span>
            </button>
          )}
          <p className="text-[16px] text-red-100">{t('SAY_DONE', state.lang)}</p>
          <button
            type="button"
            onClick={() => {
              if (currentNode.next) {
                dispatch({ type: 'ADVANCE_NODE', nextId: currentNode.next });
              }
            }}
            className="w-full min-h-[64px] rounded-xl bg-white text-red-700 font-extrabold text-xl shadow"
          >
            Done
          </button>
          <div className="bg-red-700/60 rounded-xl p-3">
            <PushToTalk
              lang={state.lang}
              label="Or say 'Done'"
              onResult={handleListenResult}
            />
          </div>
        </div>
      )}

      {state.phase === 'CHECK' && currentNode && (
        <div
          className="rounded-2xl bg-white border-2 border-teal-600 p-5 space-y-5 shadow-sm"
          data-testid="check-card"
        >
          <span className="inline-block px-3 py-1 rounded-full bg-teal-50 text-teal-800 font-semibold text-[16px]">
            Check
          </span>
          <p className="text-2xl font-bold text-slate-900 leading-snug">{nodeDisplayText}</p>

          {currentNode.audio_clip_id && (
            <button
              type="button"
              onClick={() => void playClip(currentNode.audio_clip_id!)}
              className="w-full min-h-[56px] rounded-xl bg-slate-100 hover:bg-slate-200 border border-slate-300 font-semibold text-slate-900 px-4 py-2 flex items-center justify-center gap-2"
            >
              <span>🔊 Play Engineer&apos;s Voice</span>
            </button>
          )}

          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => handleCheckAnswer('YES')}
              className="min-h-[80px] rounded-xl bg-teal-600 hover:bg-teal-700 text-white font-extrabold text-2xl"
            >
              YES
            </button>
            <button
              type="button"
              onClick={() => handleCheckAnswer('NO')}
              className="min-h-[80px] rounded-xl bg-slate-800 hover:bg-slate-900 text-white font-extrabold text-2xl"
            >
              NO
            </button>
          </div>

          <div className="pt-2 border-t border-slate-200">
            <PushToTalk
              lang={state.lang}
              label="Or answer by voice"
              onResult={handleListenResult}
            />
          </div>
        </div>
      )}

      {state.phase === 'ACTION' && currentNode && (
        <div
          className="rounded-2xl bg-green-50 border-2 border-green-600 p-5 space-y-5 shadow-sm"
          data-testid="action-card"
        >
          <span className="inline-block px-3 py-1 rounded-full bg-green-100 text-green-900 font-semibold text-[16px]">
            Action
          </span>
          <p className="text-xl font-bold text-slate-900 leading-snug">{nodeDisplayText}</p>

          {currentNode.audio_clip_id && (
            <button
              type="button"
              onClick={() => void playClip(currentNode.audio_clip_id!)}
              className="w-full min-h-[56px] rounded-xl bg-white border border-green-300 font-semibold text-slate-900 px-4 py-2"
            >
              🔊 Play Engineer&apos;s Voice
            </button>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => dispatch({ type: 'ACTION_FIXED' })}
              className="min-h-[64px] rounded-xl bg-green-600 hover:bg-green-700 text-white font-bold text-lg"
            >
              Fixed
            </button>
            <button
              type="button"
              onClick={() => dispatch({ type: 'TO_ESCALATE' })}
              className="min-h-[64px] rounded-xl bg-red-600 hover:bg-red-700 text-white font-bold text-lg"
            >
              Still not working
            </button>
          </div>
        </div>
      )}

      {state.phase === 'ESCALATE' && (
        <div
          className="rounded-2xl bg-red-600 text-white p-6 space-y-4 shadow-xl"
          data-testid="escalate-stop"
        >
          <p className="text-sm uppercase tracking-wider font-bold">⛔ HARD SAFETY STOP</p>
          <p className="text-2xl font-extrabold leading-snug">{nodeDisplayText}</p>
          <p className="text-xl font-bold bg-red-800 rounded-xl p-3">
            {t('HARD_STOP', state.lang)}
          </p>
          <button
            type="button"
            onClick={handleViewTicketNow}
            className="w-full min-h-[56px] rounded-xl bg-white text-red-700 font-bold text-lg"
          >
            View Maintenance Ticket
          </button>
        </div>
      )}

      {state.phase === 'TICKET' && state.ticket && (
        <div className="space-y-3">
          {state.ticket.reason === 'ESCALATE_NODE' && (
            <div className="rounded-xl bg-red-600 text-white p-4 font-bold">
              ⛔ {t('HARD_STOP', state.lang)}
            </div>
          )}
          <TicketView
            ticket={state.ticket}
            canonicalSymptom={rootCanonicalSymptom}
            onUpdateWard={(ward) => {
              dispatch({ type: 'UPDATE_TICKET_WARD', ward });
              saveTicket({ ...state.ticket!, ward: ward || undefined });
            }}
            onNewCase={() => dispatch({ type: 'RESET', lang })}
          />
        </div>
      )}
    </div>
  );
}
