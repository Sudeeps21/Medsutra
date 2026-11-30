import { useEffect, useState } from 'react';
import type { LangCode } from '../types';
import { LangPicker } from '../voice';
import { VoiceLab } from '../pages/VoiceLab';
import { CaptureMode } from './capture/CaptureMode';
import { FieldMode } from './field/FieldMode';
import {
  loadSavedLang,
  loadSavedTab,
  resetDemoData,
  saveLang,
  saveTab,
  type AppTab,
} from './store';

export function App() {
  const [tab, setTab] = useState<AppTab>(() => loadSavedTab());
  const [lang, setLang] = useState<LangCode>(() => loadSavedLang());
  const [pathname, setPathname] = useState<string>(() =>
    typeof window !== 'undefined' ? window.location.pathname : '/'
  );

  useEffect(() => {
    const onPop = () => setPathname(window.location.pathname);
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const handleTabChange = (next: AppTab) => {
    setTab(next);
    saveTab(next);
    if (pathname === '/voice-lab') {
      window.history.pushState({}, '', '/');
      setPathname('/');
    }
  };

  const handleLangChange = (next: LangCode) => {
    setLang(next);
    saveLang(next);
  };

  const handleResetDemo = () => {
    resetDemoData();
    window.location.reload();
  };

  const isVoiceLab = pathname === '/voice-lab';

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 overflow-x-hidden">
      <header className="sticky top-0 z-20 bg-white border-b border-slate-200 px-3 py-3 shadow-sm">
        <div className="max-w-2xl mx-auto flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <h1 className="text-xl font-extrabold text-teal-700 tracking-tight truncate">
              MedSutra
            </h1>
            <button
              type="button"
              onClick={handleResetDemo}
              className="text-[16px] px-2.5 py-1 min-h-[44px] rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 whitespace-nowrap"
              title="Restore seeded demo guide"
            >
              Reset demo data
            </button>
          </div>
          <LangPicker value={lang} onChange={handleLangChange} />
        </div>

        <nav className="max-w-2xl mx-auto mt-3 grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => handleTabChange('capture')}
            className={`min-h-[56px] rounded-xl font-bold px-3 py-2 border transition-colors ${
              !isVoiceLab && tab === 'capture'
                ? 'bg-teal-600 text-white border-teal-600'
                : 'bg-white text-slate-900 border-slate-300 hover:bg-slate-50'
            }`}
          >
            BME Capture
          </button>
          <button
            type="button"
            onClick={() => handleTabChange('field')}
            className={`min-h-[56px] rounded-xl font-bold px-3 py-2 border transition-colors ${
              !isVoiceLab && tab === 'field'
                ? 'bg-teal-600 text-white border-teal-600'
                : 'bg-white text-slate-900 border-slate-300 hover:bg-slate-50'
            }`}
          >
            PHC Field
          </button>
        </nav>
      </header>

      <main className="max-w-2xl mx-auto p-3 sm:p-4">
        {isVoiceLab ? (
          <VoiceLab />
        ) : tab === 'capture' ? (
          <CaptureMode lang={lang} />
        ) : (
          <FieldMode lang={lang} onLangChange={handleLangChange} />
        )}
      </main>
    </div>
  );
}

export default App;
