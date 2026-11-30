import type { LangCode } from '../../types';

export const LANG_NATIVE_LABELS: Record<LangCode, string> = {
  en: 'English',
  hi: 'हिन्दी',
  ta: 'தமிழ்',
  te: 'తెలుగు',
  bn: 'বাংলা',
  mr: 'मराठी',
  gu: 'ગુજરાતી',
  kn: 'ಕನ್ನಡ',
  ml: 'മലയാളം',
  pa: 'ਪੰਜਾਬੀ',
  or: 'ଓଡ଼ିଆ',
  ur: 'اردو',
};

const ALL_LANGS = Object.keys(LANG_NATIVE_LABELS) as LangCode[];

export interface LangPickerProps {
  value: LangCode;
  onChange: (lang: LangCode) => void;
  detected?: LangCode | null;
}

export function LangPicker({ value, onChange, detected }: LangPickerProps) {
  return (
    <div className="inline-flex items-center gap-1.5">
      {detected && (
        <span className="hidden sm:inline-block text-[16px] px-2 py-0.5 rounded-full bg-teal-50 text-teal-800 border border-teal-200 font-medium">
          Detected: {LANG_NATIVE_LABELS[detected]}
        </span>
      )}
      <label className="sr-only" htmlFor="lang-picker-select">
        Language
      </label>
      <select
        id="lang-picker-select"
        value={value}
        onChange={(e) => onChange(e.target.value as LangCode)}
        className="min-h-[44px] rounded-full bg-teal-50 border border-teal-300 text-teal-900 font-semibold px-3 py-1.5 text-[16px] focus:outline-none focus:ring-2 focus:ring-teal-600"
        aria-label="Language"
      >
        {ALL_LANGS.map((code) => (
          <option key={code} value={code}>
            {LANG_NATIVE_LABELS[code]} ({code.toUpperCase()})
          </option>
        ))}
      </select>
    </div>
  );
}
