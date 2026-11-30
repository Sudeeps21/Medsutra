import { useEffect, useState } from 'react';
import type { LangCode, ListenResult } from '../types';
import {
  LangPicker,
  LANG_NATIVE_LABELS,
  PushToTalk,
  detectLangFromText,
  getClipDuration,
  listClipIds,
  playClip,
  recordClip,
  speak,
  useVoiceCoverage,
} from '../voice';

const ALL_LANGS = Object.keys(LANG_NATIVE_LABELS) as LangCode[];

export function VoiceLab() {
  const [lang, setLang] = useState<LangCode>('hi');
  const [lastResult, setLastResult] = useState<ListenResult | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);
  const [clips, setClips] = useState<Array<{ id: string; duration: number }>>([]);
  const [ttsStatus, setTtsStatus] = useState<string | null>(null);
  const coverage = useVoiceCoverage();

  const refreshClips = async () => {
    const ids = await listClipIds();
    const withDurations = await Promise.all(
      ids.map(async (id) => ({ id, duration: await getClipDuration(id) }))
    );
    setClips(withDurations);
  };

  useEffect(() => {
    void refreshClips();
  }, []);

  const handleRecord4s = async () => {
    setErrorMsg(null);
    setRecording(true);
    try {
      await recordClip(4000);
      await refreshClips();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setRecording(false);
    }
  };

  const handleSpeakSample = async () => {
    const sample =
      lang === 'hi'
        ? 'रुकें। पीछे के पैनल को छूने से पहले मेन पावर प्लग निकालें।'
        : lang === 'ta'
          ? 'நிறுத்துங்கள். பின்புற பேனலைத் தொடும் முன் மெயின் பவர் பிளக்கை எடுக்கவும்.'
          : 'Stop. Unplug mains power before touching the rear panel.';
    const res = await speak(sample, lang);
    setTtsStatus(res.spoken ? `Spoke (${lang})` : `Not spoken: ${res.reason ?? 'UNKNOWN'}`);
  };

  const detected = lastResult ? detectLangFromText(lastResult.transcript) : null;

  return (
    <div className="max-w-2xl mx-auto p-4 space-y-6">
      <div className="flex items-center justify-between gap-2 bg-white border border-slate-200 rounded-xl p-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Voice Lab</h2>
          <p className="text-[16px] text-slate-600">STT, noise meter, 4s clips, and TTS coverage</p>
        </div>
        <LangPicker value={lang} onChange={setLang} detected={detected} />
      </div>

      {errorMsg && (
        <div className="rounded-xl bg-red-50 border border-red-300 text-red-900 p-3 text-[16px]">
          {errorMsg}
        </div>
      )}

      <section className="rounded-xl bg-white border border-slate-200 p-4 space-y-4">
        <h3 className="font-bold text-slate-900">1. Push-to-Talk &amp; Noise Meter</h3>
        <PushToTalk
          lang={lang}
          onResult={(res) => {
            setErrorMsg(null);
            setLastResult(res);
          }}
          onError={(err) => setErrorMsg(`${err.name}: ${err.message}`)}
        />
        <div className="bg-slate-900 text-slate-100 rounded-lg p-3 overflow-x-auto text-[16px]">
          <pre data-testid="voice-lab-json">
            {lastResult ? JSON.stringify(lastResult, null, 2) : 'No ListenResult yet'}
          </pre>
        </div>
      </section>

      <section className="rounded-xl bg-white border border-slate-200 p-4 space-y-3">
        <h3 className="font-bold text-slate-900">2. 4-Second Engineer Clips (IndexedDB)</h3>
        <button
          type="button"
          onClick={handleRecord4s}
          disabled={recording}
          className="min-h-[56px] px-4 py-2 rounded-xl bg-teal-600 text-white font-semibold disabled:opacity-50"
        >
          {recording ? 'Recording (4s max)…' : 'Record 4s'}
        </button>
        {clips.length === 0 ? (
          <p className="text-[16px] text-slate-500">No saved clips yet.</p>
        ) : (
          <ul className="space-y-2">
            {clips.map((c) => (
              <li
                key={c.id}
                className="flex items-center justify-between gap-2 border border-slate-200 rounded-lg p-2.5"
              >
                <span className="text-[16px] font-mono truncate">
                  {c.id} ({c.duration}s)
                </span>
                <button
                  type="button"
                  onClick={() => void playClip(c.id)}
                  className="min-h-[48px] px-4 rounded-lg bg-slate-100 hover:bg-slate-200 font-semibold text-slate-900"
                >
                  Play
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="rounded-xl bg-white border border-slate-200 p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-bold text-slate-900">3. TTS &amp; Voice Coverage</h3>
          <button
            type="button"
            onClick={handleSpeakSample}
            className="min-h-[48px] px-4 rounded-xl bg-teal-600 text-white font-semibold"
          >
            Test Speak ({lang})
          </button>
        </div>
        {ttsStatus && <p className="text-[16px] text-slate-700">{ttsStatus}</p>}
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
          {ALL_LANGS.map((code) => (
            <div
              key={code}
              className="flex items-center justify-between border border-slate-200 rounded-lg px-3 py-2 text-[16px]"
            >
              <span>
                {LANG_NATIVE_LABELS[code]} ({code})
              </span>
              <span
                className={
                  coverage[code]
                    ? 'font-bold text-green-700'
                    : 'font-semibold text-red-700'
                }
              >
                {coverage[code] ? 'YES' : 'NO_VOICE'}
              </span>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
