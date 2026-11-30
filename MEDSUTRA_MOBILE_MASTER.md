# MedSutra Mobile: Master Build Guide (for Antigravity)

> **Goal:** Turn the existing MedSutra React + TypeScript web app into an installable **Android app (APK)** with a simple voice-first home screen, **white and green** theme.
> **Strategy:** Do NOT rewrite. Wrap the existing Vite build with **Capacitor**, add native speech and microphone plugins, and add one new mobile home screen.

---

## 0. Instructions to the Antigravity agent (read first)

You are helping a student who wants to **understand** every step, not just get working code.

1. Work in **phases** (Section 5). Finish one phase, run its tests, then **stop and explain**.
2. After every phase, write a short **"What just happened"** note in `docs/LEARNING_LOG.md` (plain English, 5 to 10 lines, no jargon without a definition).
3. **Never modify** the validation engine, fault-tree compiler, Zod schemas, or number-fidelity check unless a task says so. Those are the safety core.
4. Before installing any package, say what it is and why it is needed.
5. Prefer small commits: one commit per phase, message format `phase-N: summary`.
6. If a command fails, show the error, explain it, then fix it. Do not silently retry.
7. Do not invent API keys. Read secrets from environment variables only. Never commit `.env`.
8. Keep all STT/TTS calls behind interfaces (Section 6) so engines can be swapped.

---

## 1. What we are building

```
 Nurse phone (Android app)
 +--------------------------+        +-----------------------------+
 | React UI (same web code) |  HTTPS | Vercel serverless /api/llm  |
 | inside Capacitor shell   | -----> | (auth + rate limit)         |
 | Native mic + speech      |        |  -> LLM (gpt-4o-mini etc.)  |
 | IndexedDB / local files  |        +-----------------------------+
 +--------------------------+
```

- **Frontend:** the existing app, running inside a native Android container.
- **Backend:** the existing `api/llm.ts` serverless proxy, hardened.
- **Speech:** native Android speech recognition first, cloud STT for Hinglish/Tanglish later.

---

## 2. Tech stack

| Layer | Choice | Why |
|---|---|---|
| UI | React 19 + TypeScript + Vite 6 (existing) | No rewrite needed |
| Styling | Tailwind CSS 3 (existing) + green theme tokens | Fast, consistent |
| Mobile shell | **Capacitor 6+** (`@capacitor/core`, `/cli`, `/android`) | Packages the web app as a real Android app |
| Speech to text | `@capacitor-community/speech-recognition` (native) + optional cloud STT via backend | Web Speech API is unreliable inside WebView |
| Text to speech | `@capacitor-community/text-to-speech` | Native voices, works offline |
| Audio recording | `capacitor-voice-recorder` | For reference clips and cloud STT |
| Storage | `idb-keyval` now; later `@capacitor/preferences` + `@capacitor/filesystem` | IndexedDB can be cleared by the OS |
| Backend | Vercel Serverless (`api/llm.ts`, `api/stt.ts`) | Already in place |
| Validation | Zod (existing) | Keep as is |
| Tests | Vitest, Playwright, adb + real device | See Section 8 |
| Build | Android Studio + Gradle (APK) | Needed to produce the installable file |

---

## 3. UI specification (from the hand sketch)

### 3.1 Wireframe

```
+---------------------------------------+
|  MedSutra                       (logo) |
|                                       |
|  [ Hindi ]  [ Hinglish ]  [ Tamil ]   |   <- language chips
|  [ Tanglish ]                         |
|                                       |
|              ( o )                    |
|            TAP to                     |   <- big round record button
|            Record                     |
|                                       |
|  +---------------------------------+  |
|  | Speech-to-text box              |  |   <- transcript, same language
|  | (shown in the selected language)|  |      as the chip chosen above
|  +---------------------------------+  |
|                                       |
|  [  Nurse  ]          [  Engineer  ]  |   <- bottom mode switch
+---------------------------------------+
```

### 3.2 Behaviour

| Element | Behaviour |
|---|---|
| Language chips | Single select. Selected chip = solid green, others = white with green outline. Default: Hinglish. |
| Language mapping | Hindi -> `hi-IN`; Tamil -> `ta-IN`; Hinglish -> `en-IN` locale with code-mixed handling (see 6.3); Tanglish -> `en-IN` with code-mixed handling |
| TAP to Record | Tap to start, tap again to stop. While recording: pulsing green ring and a timer. Disabled if mic permission is denied (show a clear message). |
| Transcript box | Live partial text while speaking, final text after stop. Editable so the user can fix mistakes. Text is shown in the **same language** as the chosen chip. |
| Nurse button | Opens **Field Mode** (triage wizard) with the transcript as the problem description. |
| Engineer button | Opens **Capture Mode** (fault-tree creation) with the transcript as input. |
| Both bottom buttons | Disabled until the transcript box has text. |

> **Assumption:** the two bottom buttons in the sketch read as "Nurse" and "Engineer". If the second one means something else, change the label only; the layout stays.

### 3.3 White and green theme

Add to `tailwind.config.ts` under `theme.extend.colors`:

```ts
medsutra: {
  50:  '#F0FDF4',  // page tint, transcript box background
  100: '#DCFCE7',  // chip hover, soft fills
  200: '#BBF7D0',  // borders
  500: '#22C55E',  // accents, recording pulse
  600: '#16A34A',  // PRIMARY: buttons, selected chip
  700: '#15803D',  // pressed state
  900: '#14532D',  // headings and strong text
}
```

Rules:
- Background `#FFFFFF`. Text `medsutra-900` or slate-700. No dark mode in v1.
- Primary button: `bg-medsutra-600 text-white`, pressed `bg-medsutra-700`.
- Chip (unselected): `bg-white border border-medsutra-600 text-medsutra-700`.
- Record button: 112 px circle, `bg-medsutra-600`, white mic icon, soft shadow. Recording state: `bg-medsutra-500` with an animated ring.
- Minimum touch target 48 px. Font size at least 16 px (nurses may be wearing gloves or in a rush).
- Safety red is allowed **only** for SafetyLockout and error states. Do not use red for decoration.

---

## 4. Project structure to add

```
src/
  mobile/
    MobileHome.tsx            # the sketch screen
    components/
      LanguageChips.tsx
      RecordButton.tsx
      TranscriptBox.tsx
      ModeButtons.tsx
  speech/
    types.ts                  # SttEngine / TtsEngine interfaces
    nativeStt.ts              # Capacitor speech-recognition adapter
    webStt.ts                 # existing Web Speech API adapter (browser fallback)
    cloudStt.ts               # records audio, sends to /api/stt
    index.ts                  # picks engine by platform and language
  config/
    api.ts                    # API_BASE_URL logic
docs/
  LEARNING_LOG.md
  TEST_PLAN.md
capacitor.config.ts
android/                      # generated by Capacitor
```

---

## 5. Build pathway (phase by phase)

### Phase 1: Prepare and baseline
**Do:**
1. `npm install`, `npm run build`, `npm run test`. Everything must pass before changes.
2. Create branch `mobile-app`.
3. Create `docs/LEARNING_LOG.md`.

**Explain to the student:** why we confirm the web app builds first (so we know any later failure is ours).
**Done when:** build and tests are green.

### Phase 2: Add Capacitor and generate the Android project
```bash
npm i @capacitor/core
npm i -D @capacitor/cli
npm i @capacitor/android
npx cap init MedSutra com.medsutra.app --web-dir=dist
npm run build
npx cap add android
npx cap sync android
```
**Explain:** Capacitor takes the `dist/` folder (your built website) and places it inside an Android project. `cap sync` copies the latest build and plugins into it.
**Done when:** `android/` folder exists and `npx cap open android` opens Android Studio.

### Phase 3: Run the unchanged app on a phone or emulator
```bash
npx cap run android
```
**Explain:** this proves the packaging works before we add features.
**Expected:** the old web UI appears. Voice will likely **not** work yet. That is normal and is exactly why Phase 5 exists.

### Phase 4: Build the new mobile home screen (UI only)
1. Add the green theme tokens (3.3).
2. Create the components in Section 4 using **mock data** (fake transcript, no real speech yet).
3. Make `MobileHome` the default route when running on Android (`Capacitor.isNativePlatform()`), keep the old routes reachable.
4. Wire Nurse -> Field Mode and Engineer -> Capture Mode by passing the transcript as a route parameter or store value.

**Done when:** the screen matches the wireframe, chips switch language state, and the transcript box accepts typed text.

### Phase 5: Real speech (the hardest phase)
1. Define the interfaces in `speech/types.ts` (Section 6.1).
2. Install plugins:
   ```bash
   npm i @capacitor-community/speech-recognition @capacitor-community/text-to-speech capacitor-voice-recorder
   npx cap sync android
   ```
3. In `android/app/src/main/AndroidManifest.xml` make sure the app declares:
   ```xml
   <uses-permission android:name="android.permission.RECORD_AUDIO" />
   <uses-permission android:name="android.permission.INTERNET" />
   ```
4. Implement `nativeStt.ts`: request permission, start with the chosen locale, stream partial results into the transcript box, stop on second tap.
5. Implement `index.ts` engine selection (6.3).
6. Reuse the existing noise-gating logic but see the calibration note in 6.4.

**Explain:** a WebView is a browser inside an app, and it often does not expose `SpeechRecognition`. The native plugin talks to Android's own speech service instead.
**Done when:** speaking Hindi and Tamil fills the transcript box on a real phone.

### Phase 6: Make the backend reachable from the app
**Problem:** inside the app, a relative URL like `/api/llm` points to the phone itself, not your server.

1. Create `src/config/api.ts`:
   ```ts
   export const API_BASE_URL =
     import.meta.env.VITE_API_BASE_URL ?? '';
   ```
2. Set `VITE_API_BASE_URL=https://<your-project>.vercel.app` in `.env.production` (do not commit secrets).
3. Replace every `fetch('/api/llm')` with `fetch(`${API_BASE_URL}/api/llm`)`.
4. In the Vercel functions, add CORS headers allowing origins `https://localhost` and `capacitor://localhost` (Capacitor's default app origins).
5. Add a shared-secret header (`X-App-Key`) check and basic rate limiting in `api/llm.ts`.

**Explain:** CORS is the browser rule that blocks a page from calling a different website unless that website allows it. Your app counts as a different origin.
**Done when:** Capture Mode compiles a fault tree from the phone over mobile data.

### Phase 7: Cloud STT for Hinglish and Tanglish (optional but recommended)
1. Add `api/stt.ts` that accepts an audio file and forwards it to a speech provider that supports Indian languages and code-mixed speech (for example Sarvam AI, Google Cloud Speech-to-Text, or Whisper). **Check the provider's current docs for supported language codes and modes before coding.**
2. Implement `cloudStt.ts`: record with `capacitor-voice-recorder`, upload, return text.
3. Route Hinglish and Tanglish to `cloudStt`, and Hindi and Tamil to `nativeStt` (6.3).

**Done when:** a mixed sentence like "Ward 2 oxygen machine la red light eriyudhu, 72% kaatudhu" is transcribed with numbers intact.

### Phase 8: Offline and storage hardening
1. Keep `idb-keyval` for now, but add a startup check that warns if cached fault trees are missing.
2. Move audio clips to `@capacitor/filesystem` so the OS cannot silently clear them.
3. Test with airplane mode: cached verified trees must still run in Field Mode, TTS must still speak.

### Phase 9: Build the APK
- **Debug APK (for testing):** open Android Studio, Build > Build Bundle(s)/APK(s) > Build APK(s). Or:
  ```bash
  npm run build && npx cap sync android
  cd android && ./gradlew assembleDebug
  ```
  Output: `android/app/build/outputs/apk/debug/app-debug.apk`
- Install on a phone: `adb install -r app-debug.apk`
- **Release build** (for Play Store) later: create a keystore, `./gradlew bundleRelease`, sign it. Do not lose the keystore.

---

## 6. Speech architecture

### 6.1 Interfaces (`speech/types.ts`)

```ts
export type LangChip = 'hindi' | 'hinglish' | 'tamil' | 'tanglish';

export interface SttResult {
  text: string;
  isFinal: boolean;
  confidence?: number;
}

export interface SttEngine {
  isAvailable(): Promise<boolean>;
  requestPermission(): Promise<boolean>;
  start(lang: LangChip, onResult: (r: SttResult) => void): Promise<void>;
  stop(): Promise<void>;
}
```

### 6.2 Language mapping

| Chip | Locale sent to engine | Notes |
|---|---|---|
| Hindi | `hi-IN` | Output usually in Devanagari |
| Tamil | `ta-IN` | Output in Tamil script |
| Hinglish | `en-IN` or provider's code-mix mode | Hindi words in Roman letters |
| Tanglish | `en-IN` or provider's code-mix mode | Tamil words in Roman letters |

### 6.3 Engine selection

```
if not native platform         -> webStt (browser testing only)
else if chip is hindi/tamil    -> nativeStt
else (hinglish/tanglish)       -> cloudStt if online, else nativeStt (en-IN) with a "lower accuracy" warning
```

### 6.4 Noise gate warning
The old 68 dB rule used the browser `AnalyserNode`, which gives **relative** loudness, not true dB SPL. On phones, mic gain differs per device. Keep the gate, but:
- Rename the setting to "noise level" and calibrate against a known device.
- Use signal-to-noise ratio plus STT confidence rather than a hard dB number.
- If audio is rejected, tell the nurse in plain words ("Too noisy. Move closer to the mic.") and speak it with TTS.

### 6.5 Number fidelity stays
Every number the LLM outputs must appear in the transcript. This check runs **after** STT, so a wrong transcription can still produce a wrong number. For Field Mode, read numbers back with TTS and ask the nurse to confirm ("You said 72 percent. Correct?").

---

## 7. Understanding what is happening (glossary)

| Term | Plain meaning |
|---|---|
| **Capacitor** | A tool that puts your website inside an Android app shell and gives it access to the phone's mic and files |
| **WebView** | The mini browser inside the app that displays your React UI |
| **Plugin** | A bridge that lets JavaScript call a phone feature (mic, speaker, files) |
| **`cap sync`** | Copies your latest build and plugins into the Android project |
| **APK** | The installable Android file |
| **adb** | A command line tool that talks to a connected phone |
| **CORS** | Browser rule about which websites may call your server |
| **STT / TTS** | Speech to text / text to speech |
| **Code-mixed** | Sentences mixing two languages (Hinglish, Tanglish) |
| **Engine interface** | A contract so we can swap speech providers without rewriting the UI |

**The loop you will repeat forever:**
```
edit code -> npm run build -> npx cap sync android -> run on phone -> look at result
```
Faster loop during UI work: run `npm run dev -- --host`, then `npx cap run android -l --external` (live reload from your laptop over the same Wi-Fi).

---

## 8. Testing guide

### 8.1 Layers

| Layer | Tool | What it proves | Command |
|---|---|---|---|
| Unit | Vitest | Engine logic, language mapping, number fidelity, engine selection | `npm run test` |
| Component | Vitest + Testing Library | Chips toggle, buttons disabled until text exists | `npm run test` |
| Browser E2E | Playwright with mobile viewport (`devices['Pixel 7']`) | UI flow works at phone size | `npx playwright test` |
| Emulator | Android Studio AVD | App installs and launches, layout fits | `npx cap run android` |
| **Real device** | USB phone + adb | Mic, speech, TTS, noise, real performance | `adb install -r app-debug.apk` |

> Emulator microphones are unreliable. **Always do speech testing on a real phone.**

### 8.2 Unit tests Antigravity must write
- `languageMap.test.ts`: each chip maps to the right locale.
- `engineSelect.test.ts`: engine chosen correctly for native/web, online/offline, each chip.
- `numberFidelity.test.ts`: numbers not in the transcript are rejected (including Indic digits).
- `MobileHome.test.tsx`: Nurse and Engineer buttons are disabled when the transcript is empty and enabled after text is entered.
- Mock the STT engine so tests never need a real microphone.

### 8.3 Debugging on a real phone
1. Enable Developer options and USB debugging on the phone.
2. Plug in, run `adb devices` (phone should be listed).
3. Run the app: `npx cap run android`.
4. On the laptop open Chrome and go to `chrome://inspect`, then click **inspect** under your app. You get the full DevTools console, network tab and storage view for the app's WebView.
5. For native crashes: `adb logcat | grep -i medsutra`.

### 8.4 Manual test script (fill in pass/fail in `docs/TEST_PLAN.md`)

| # | Test | Expected |
|---|---|---|
| 1 | Open app, tap Hindi chip | Chip turns solid green |
| 2 | Tap record, deny mic permission | Clear message, no crash |
| 3 | Tap record, speak Hindi sentence | Live text appears, final text on stop |
| 4 | Repeat for Tamil | Tamil script text appears |
| 5 | Hinglish: "oxygen concentrator me red light aa rahi hai, 72 percent dikha raha hai" | "72" preserved |
| 6 | Tanglish: "Ward 2 oxygen machine la red light eriyudhu, 72% kaatudhu" | "72" and "Ward 2" preserved |
| 7 | Speak with a fan or loud audio playing | Noise warning appears and is spoken |
| 8 | Tap Nurse with empty box | Button disabled |
| 9 | Speak, tap Nurse | Field Mode opens with the transcript |
| 10 | Tap Engineer after speaking | Capture Mode opens, fault tree compiles |
| 11 | Turn on airplane mode, open a cached verified tree | Wizard works, TTS speaks |
| 12 | Kill the app, reopen | Cached trees and clips still there |
| 13 | Call `/api/llm` without the app key | Rejected (401/403) |
| 14 | Rotate phone, small screen (360 px wide) | Layout intact, nothing cut off |

### 8.5 Accuracy test (do this before showing it to anyone as "working")
- Record 20 to 30 realistic phrases per language chip, with two or three different speakers.
- Measure: number correct, device name correct, symptom word correct.
- Test in a noisy room.
- Any hospital use requires testing with real nurses and a biomedical engineer reviewing the fault trees. This app guides medical equipment handling, so wrong output has real consequences.

---

## 9. Definition of done

- [ ] APK installs on a real Android phone and opens the new green and white home screen
- [ ] All four language chips work and change the speech locale
- [ ] Tap-to-record gives live and final text in the transcript box
- [ ] Nurse and Engineer buttons route correctly with the transcript
- [ ] LLM calls work over mobile data, and unauthenticated calls are blocked
- [ ] Cached verified trees work offline in Field Mode
- [ ] Vitest and Playwright suites pass
- [ ] `docs/LEARNING_LOG.md` has an entry for every phase
- [ ] `docs/TEST_PLAN.md` has the manual test table filled in

---

## 10. Known risks (do not hide these)

1. **Hinglish and Tanglish accuracy** depends heavily on the STT provider. Test early in Phase 5 or 7, not at the end.
2. **iOS** is out of scope for v1. Capacitor can add it later, but it needs a Mac and an Apple developer account.
3. **API abuse:** the app key can be extracted from an APK. Treat it as a speed bump and add per-device rate limits server-side.
4. **Medical safety:** keep SafetyLockout steps first, require the BME verification flag before any tree is usable in Field Mode, and never let the LLM invent numbers.
5. **Audio privacy:** recorded clips may contain patient or ward details. Decide a retention policy before any pilot.

---

## 11. First prompt to paste into Antigravity

```
Read MEDSUTRA_MOBILE_MASTER.md fully. Follow Section 0 strictly.
Start with Phase 1 only. Run the baseline build and tests, report results,
write the first entry in docs/LEARNING_LOG.md, then stop and wait for me
to say "next" before starting Phase 2.
```
