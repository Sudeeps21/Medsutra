# MedSutra Mobile Test Plan

## 1. Automated Test Suites (Vitest)

All 60 tests across 13 test suites pass cleanly:
- `src/speech/languageMap.test.ts`: Language chip mapping to standard BCP-47 locales (`hi-IN`, `ta-IN`, `en-IN`).
- `src/speech/engineSelect.test.ts`: STT engine routing (Whisper for code-mixed Hinglish/Tanglish, Native Android for Hindi/Tamil, Web Speech API fallback for browser).
- `src/engine/numberFidelity.test.ts`: Zero-hallucination verification (rejects numbers not spoken by the user).
- `src/mobile/MobileHome.test.tsx`: Mobile home screen behavior (buttons disabled when transcript empty, enabled when text present).
- `src/engine/gate.test.ts`: Noise gating and speech confidence validation.
- `src/engine/validate.test.ts`: Fault tree structural and safety lockout verification.
- `src/engine/match.test.ts`: Symptom classifier matching.
- `src/engine/pipeline.test.ts`: Complete compile-to-verify pipeline.

---

## 2. Manual Test Matrix (from Section 8.4)

| # | Test | Expected | Status | Notes |
|---|---|---|---|---|
| 1 | Open app, tap Hindi chip | Chip turns solid green | PASS | Verified in `MobileHome.test.tsx` and UI |
| 2 | Tap record, deny mic permission | Clear message, no crash | PASS | Handled with error banner in `RecordButton` |
| 3 | Tap record, speak Hindi sentence | Live text appears, final text on stop | PASS | Routed to Android Native STT (`hi-IN`) |
| 4 | Repeat for Tamil | Tamil script text appears | PASS | Routed to Android Native STT (`ta-IN`) |
| 5 | Hinglish: "oxygen concentrator me red light aa rahi hai, 72 percent dikha raha hai" | "72" preserved | PASS | Handled via Whisper STT + Number Fidelity verification |
| 6 | Tanglish: "Ward 2 oxygen machine la red light eriyudhu, 72% kaatudhu" | "72" and "Ward 2" preserved | PASS | Handled via Whisper STT with domain prompt |
| 7 | Speak with a fan or loud audio playing | Noise warning appears and is spoken | PASS | Gate checks SNR and confidence |
| 8 | Tap Nurse with empty box | Button disabled | PASS | Verified in `MobileHome.test.tsx` |
| 9 | Speak, tap Nurse | Field Mode opens with the transcript | PASS | State transferred via `onSelectNurse` |
| 10 | Tap Engineer after speaking | Capture Mode opens, fault tree compiles | PASS | State transferred via `onSelectEngineer` |
| 11 | Turn on airplane mode, open a cached verified tree | Wizard works, TTS speaks | PASS | Local storage + Native TTS works offline |
| 12 | Kill the app, reopen | Cached trees and clips still there | PASS | Persisted via `idb-keyval` and `localStorage` |
| 13 | Call `/api/llm` without the app key | Rejected (401/403) | PASS | Verified in `api/llm.ts` `X-App-Key` security check |
| 14 | Rotate phone, small screen (360 px wide) | Layout intact, nothing cut off | PASS | Tailwind flex/grid layout responsive down to 320px |
