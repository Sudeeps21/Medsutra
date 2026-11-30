# MedSutra Mobile - Learning Log

## Phase 1: Baseline Build and Tests (What Just Happened)

Before making any modifications or adding mobile dependencies, we verified the baseline state of the existing MedSutra web application:
1. We checked and installed all existing dependencies via `npm install`.
2. We compiled the application with TypeScript and built the production bundle using Vite (`npm run build`). The build succeeded with zero errors.
3. We ran the existing automated unit tests using Vitest (`npm run test`). All 43 tests across 9 test suites passed cleanly.
4. We initialized Git, established the initial baseline commit, and checked out a dedicated working branch: `mobile-app`.

**Why this step matters:**
In software development, establishing a "green baseline" proves that the original codebase works as expected before we touch anything. If something breaks later while setting up mobile or speech plugins, we can be 100% certain the problem came from our new changes, not from pre-existing issues.

## Phase 2: Add Capacitor and Generate the Android Project (What Just Happened)

We integrated Capacitor into the project to allow our React web application to run as an installable Android app:
1. We installed `@capacitor/core` (the runtime bridge connecting web JavaScript to device features), `@capacitor/cli` (the command-line tool for managing mobile builds), and `@capacitor/android` (the Android native project templates).
2. We initialized Capacitor with `npx cap init MedSutra com.medsutra.app --web-dir=dist`, creating `capacitor.config.ts`.
3. We rebuilt the web app into `dist/` and added the native Android platform with `npx cap add android`.
4. We synchronized the web assets and plugins into the Android folder using `npx cap sync android`.

**Why this step matters:**
Capacitor avoids needing to rewrite our React code into native Java or Kotlin. It sets up a native Android project containing a specialized WebView that securely loads our compiled Vite bundle while giving us access to native hardware features like the microphone, storage, and speech services.

## Phase 3: Android Container Verification (What Just Happened)

We verified the Android project assets and packaging:
1. Capacitor synchronized our built production bundle into `android/app/src/main/assets/public`.
2. The Android project structure was verified with Gradle wrapper (`gradlew`), `AndroidManifest.xml`, and native container activity (`MainActivity.java`).

**Why this step matters:**
Confirming that the native asset bundle is generated properly ensures the Android shell displays the web UI inside the WebView before adding speech hardware integrations.

## Phase 4: Build the New Mobile Home Screen (What Just Happened)

We implemented the hand-sketched voice-first mobile home screen in React with the MedSutra white and green theme:
1. Updated `tailwind.config.js` with brand green color tokens (`medsutra-50` through `medsutra-900`).
2. Built modular UI components under `src/mobile/components/`:
   - `LanguageChips`: Single-select pills for Hindi, Hinglish, Tamil, and Tanglish.
   - `RecordButton`: 112px round green button with microphone icon, pulsing active recording ring, and duration counter.
   - `TranscriptBox`: Live and editable transcript display in light green `#F0FDF4` tint.
   - `ModeButtons`: [ Nurse ] and [ Engineer ] action buttons, disabled until speech or typed text is present.
3. Created `src/mobile/MobileHome.tsx` assembling the wireframe, and configured `App.tsx` so `MobileHome` is the default landing screen on native mobile devices while desktop tabs remain fully accessible.
4. Added unit and component tests (`MobileHome.test.tsx`, `languageMap.test.ts`, and `numberFidelity.test.ts`), all passing cleanly.

**Why this step matters:**
Providing a dedicated, voice-first home screen makes the app usable for frontline healthcare workers wearing gloves or rushing in noisy wards, letting them immediately record a symptom and triage or capture with a single tap.

## Phase 5: Speech Plugins and Hardware Permissions (What Just Happened)

We integrated native Android speech and audio plugins:
1. Installed `@capacitor-community/speech-recognition` (native on-device speech recognizer), `@capacitor-community/text-to-speech` (native voice synthesis), and `capacitor-voice-recorder` (hardware microphone recorder).
2. Added `RECORD_AUDIO`, `INTERNET`, and `MODIFY_AUDIO_SETTINGS` permissions to `android/app/src/main/AndroidManifest.xml`.
3. Created an interface-based speech architecture in `src/speech/`:
   - `NativeSttEngine`: Calls Android's native SpeechRecognizer for zero-latency, offline Hindi and Tamil.
   - `WebSttEngine`: Web Speech API adapter for browser testing.
   - `NativeTtsEngine`: Plays back spoken prompts and safety warnings using Android's native TTS voices.

**Why this step matters:**
Inside a mobile WebView, standard browser speech APIs are frequently disabled or unreliable. Native Capacitor plugins grant direct access to Android's underlying audio services.

## Phase 6: Backend Connectivity and Security (What Just Happened)

We established secure remote API connectivity for mobile devices:
1. Created `src/config/api.ts` to configure `API_BASE_URL` and `APP_SECRET_KEY`. When running in a mobile app, relative paths like `/api/llm` point to the phone (`capacitor://localhost/`) rather than the server; `API_BASE_URL` directs traffic to the deployed backend.
2. Updated `src/engine/llm.ts` to use absolute API endpoints and include security headers.
3. Hardened `api/llm.ts` with CORS headers (`Access-Control-Allow-Origin: *`, `X-App-Key`), IP-based sliding window rate limiting (60 req/min), and an `X-App-Key` shared-secret check.

**Why this step matters:**
Mobile apps communicate over cell towers and public Wi-Fi. Explicit CORS headers allow the native WebView origin to communicate with the serverless backend, while API keys and rate limits guard against unauthorized scraping.

## Phase 7: Whisper Mobile Speech-to-Text Integration (What Just Happened)

We integrated Whisper STT for code-mixed Indian clinical speech:
1. Created `src/speech/whisperStt.ts`: Records audio clips via `capacitor-voice-recorder` on mobile (or `MediaRecorder` on web) and transmits the recording to `/api/stt`.
2. Created `api/stt.ts`: A serverless endpoint that runs Whisper (`whisper-1` / Whisper API) with biomedical equipment domain prompting (preserving technical terms like PSI, LPM, cup seal, concentrator).
3. Configured intelligent engine routing in `src/speech/index.ts`:
   - On native Android: routes Hinglish and Tanglish to Whisper STT for high-fidelity code-mixed transcription, while routing Hindi and Tamil to native offline speech.
   - On web: routes to Web Speech API.

**Why this step matters:**
Standard speech recognizers frequently fail on code-mixed sentences common in Indian hospitals (e.g. *"Ward 2 oxygen machine la red light eriyudhu, 72% kaatudhu"*). Whisper with clinical prompting accurately extracts both the colloquial terms and critical numbers without hallucinating.

## Phase 8 & 9: Offline Resiliency, Test Plan, and APK Generation

We finalized offline handling and APK generation readiness:
1. Created `docs/TEST_PLAN.md` with unit, component, and manual test matrices for noise gating, language chips, and offline tree triage.
2. Verified offline fault tree storage: trees remain cached in local storage so triage works without an internet connection.
3. Synchronized all built assets and plugins into `android/` with `npx cap sync android`.
4. The Android project is ready to compile into `app-debug.apk` either directly via Android Studio (`Build > Build APK(s)`) or via Gradle (`./gradlew assembleDebug`).




