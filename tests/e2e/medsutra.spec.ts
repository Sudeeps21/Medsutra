import { expect, test, type Page } from '@playwright/test';
import compileHinglish from '../fixtures/llm/compile_hinglish.json' with { type: 'json' };
import applySafety from '../fixtures/llm/apply_safety.json' with { type: 'json' };
import applyPsiNo from '../fixtures/llm/apply_psi_no.json' with { type: 'json' };
import verifyTranslations from '../fixtures/llm/verify_translations.json' with { type: 'json' };

async function installSpeechAndMediaMocks(
  page: Page,
  opts: {
    transcript: string;
    confidence: number;
    loudPreRoll?: boolean;
  }
) {
  await page.addInitScript(
    ({ transcript, confidence, loudPreRoll }) => {
      // Mock speechSynthesis so speak() resolves immediately
      Object.defineProperty(window, 'speechSynthesis', {
        configurable: true,
        value: {
          getVoices: () => [{ lang: 'en-IN', name: 'Google English' }],
          cancel: () => {},
          speak: (u: { onend?: () => void }) => {
            setTimeout(() => u.onend?.(), 10);
          },
          addEventListener: () => {},
        },
      });

      // Mock getUserMedia + AudioContext for deterministic pre-roll RMS dB
      Object.defineProperty(navigator, 'mediaDevices', {
        configurable: true,
        value: {
          getUserMedia: async () => ({
            getTracks: () => [{ stop: () => {} }],
          }),
        },
      });

      class MockAnalyser {
        fftSize = 512;
        getByteTimeDomainData(arr: Uint8Array) {
          for (let i = 0; i < arr.length; i += 1) {
            arr[i] = loudPreRoll ? (i % 2 === 0 ? 255 : 0) : 128;
          }
        }
      }

      class MockAudioContext {
        state = 'running';
        createMediaStreamSource() {
          return { connect: () => {} };
        }
        createAnalyser() {
          return new MockAnalyser();
        }
        async close() {
          this.state = 'closed';
        }
      }

      (window as unknown as Record<string, unknown>).AudioContext = MockAudioContext;

      class MockSpeechRecognition {
        lang = 'en-IN';
        interimResults = true;
        continuous = false;
        maxAlternatives = 3;
        onresult: ((ev: unknown) => void) | null = null;
        onerror: ((ev: unknown) => void) | null = null;
        onend: (() => void) | null = null;

        start() {
          setTimeout(() => {
            this.onresult?.({
              results: {
                length: 1,
                0: {
                  isFinal: true,
                  length: 1,
                  0: { transcript, confidence },
                },
              },
            });
          }, 30);
        }

        stop() {
          setTimeout(() => {
            this.onend?.();
          }, 20);
        }

        abort() {
          this.onend?.();
        }
      }

      (window as unknown as Record<string, unknown>).SpeechRecognition = MockSpeechRecognition;
    },
    opts
  );
}

async function mockLlmRoutes(page: Page, failAll = false) {
  await page.route('**/api/llm', async (route) => {
    if (failAll) {
      await route.fulfill({
        status: 504,
        contentType: 'application/json',
        body: JSON.stringify({ error: 'Timeout' }),
      });
      return;
    }

    const reqBody = route.request().postDataJSON() as { system?: string; user?: string };
    const sys = reqBody.system ?? '';
    const user = reqBody.user ?? '';

    // 1. Classifier (matchSymptom)
    if (sys.includes('You are a classifier')) {
      const parsed = JSON.parse(user) as {
        candidates: Array<{ tree_id: string }>;
        user_text: string;
      };
      const lower = parsed.user_text.toLowerCase();
      if (lower.includes('ventilator')) {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            content: JSON.stringify({ tree_id: 'NONE', confidence: 0.95 }),
          }),
        });
        return;
      }
      const firstId = parsed.candidates[0]?.tree_id ?? 'NONE';
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          content: JSON.stringify({ tree_id: firstId, confidence: 0.92 }),
        }),
      });
      return;
    }

    // 2. Compile transcript
    if (sys.includes('Convert a biomedical engineer')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ content: JSON.stringify(compileHinglish) }),
      });
      return;
    }

    // 3. Apply gap answer
    if (sys.includes('patch ONE validation gap')) {
      if (user.includes('MISSING_SAFETY_LOCKOUT')) {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ content: JSON.stringify(applySafety) }),
        });
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ content: JSON.stringify(applyPsiNo) }),
      });
      return;
    }

    // 4. Verify translations
    if (sys.includes('Translate medical equipment troubleshooting prompts')) {
      const parsed = JSON.parse(user) as {
        lang: string;
        items: Array<{ id: string; en: string }>;
      };
      const langDict =
        (verifyTranslations as Record<string, Record<string, string>>)[parsed.lang] ?? {};
      const items = parsed.items.map((it) => ({
        id: it.id,
        text: langDict[it.id] ?? it.en,
      }));
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ content: JSON.stringify({ items }) }),
      });
      return;
    }

    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ content: JSON.stringify({ text: user }) }),
    });
  });
}

test.describe('Checkpoint 1 — PHC Field Mode E2E', () => {
  test('1) Tamil sample -> Safety -> Filter NO -> PSI YES -> Escalate -> Ticket', async ({
    page,
  }) => {
    await mockLlmRoutes(page);
    await page.goto('/');

    await page.getByRole('button', { name: 'Sample: Tamil nurse' }).click();
    await expect(page.getByTestId('safety-banner')).toBeVisible();

    await page.getByRole('button', { name: 'Done', exact: true }).click();
    await expect(page.getByTestId('check-card')).toBeVisible();

    // Filter clogged? -> NO
    await page.getByRole('button', { name: 'NO' }).click();
    // PSI below 20? -> YES
    await page.getByRole('button', { name: 'YES' }).click();

    await expect(page.getByTestId('escalate-stop')).toBeVisible();
    await expect(page.getByTestId('ticket-view')).toBeVisible({ timeout: 5000 });
    await expect(page.getByTestId('ticket-suspected-part')).toHaveText(
      'Compressor cup seal kit'
    );
  });

  test('2) Hindi sample -> Safety -> Filter YES -> green Action card', async ({ page }) => {
    await mockLlmRoutes(page);
    await page.goto('/');

    await page.getByRole('button', { name: 'Sample: Hindi nurse' }).click();
    await expect(page.getByTestId('safety-banner')).toBeVisible();

    await page.getByRole('button', { name: 'Done', exact: true }).click();
    await expect(page.getByTestId('check-card')).toBeVisible();

    await page.getByRole('button', { name: 'YES' }).click();
    await expect(page.getByTestId('action-card')).toBeVisible();
  });

  test('3) Unmatched device -> no-guide ticket with NO_VERIFIED_GUIDE', async ({ page }) => {
    await mockLlmRoutes(page);
    await page.goto('/');

    await page.getByRole('button', { name: 'Type / Wispr Flow' }).click();
    await page.locator('#wispr-flow-input').fill('ventilator alarm beeping');
    await page.getByRole('button', { name: 'Send' }).click();

    await expect(page.getByTestId('ticket-view')).toBeVisible({ timeout: 5000 });
    await expect(page.getByText('NO_VERIFIED_GUIDE')).toBeVisible();
  });

  test('4) Noisy speech (stt_confidence 0.5, rms_db -15) triggers reprompt without advancing', async ({
    page,
  }) => {
    await mockLlmRoutes(page);
    await installSpeechAndMediaMocks(page, {
      transcript: 'laal batti',
      confidence: 0.5,
      loudPreRoll: true,
    });
    await page.goto('/');

    const mic = page.getByRole('button', { name: 'Describe the alarm' });
    await mic.dispatchEvent('pointerdown');
    await page.waitForTimeout(420);
    await mic.dispatchEvent('pointerup');

    await expect(page.getByTestId('reprompt-card')).toBeVisible();
    await expect(page.getByTestId('safety-banner')).toHaveCount(0);
  });

  test('5) Mic input containing "12 PSI" shows number-confirmation screen first', async ({
    page,
  }) => {
    await mockLlmRoutes(page);
    await installSpeechAndMediaMocks(page, {
      transcript: '12 PSI',
      confidence: 0.9,
      loudPreRoll: false,
    });
    await page.goto('/');

    const mic = page.getByRole('button', { name: 'Describe the alarm' });
    await mic.dispatchEvent('pointerdown');
    await page.waitForTimeout(420);
    await mic.dispatchEvent('pointerup');

    await expect(page.getByTestId('number-confirm-card')).toBeVisible();
    await expect(page.getByTestId('number-confirm-card')).toContainText('12 PSI');
  });
});

test.describe('Checkpoint 2 — Capture -> Field loop E2E', () => {
  test('Compiles Hinglish sample, resolves 2 gaps, records clip, verifies, and walks new tree in Field Mode', async ({
    page,
  }) => {
    await mockLlmRoutes(page);

    // Mock MediaRecorder + playback so 4s clip works cleanly in headless browser
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'mediaDevices', {
        configurable: true,
        value: {
          getUserMedia: async () => ({
            getTracks: () => [{ stop: () => {} }],
          }),
        },
      });
      class FastMediaRecorder {
        mimeType = 'audio/webm';
        state = 'inactive';
        ondataavailable: ((e: { data: Blob }) => void) | null = null;
        onstop: (() => void) | null = null;
        static isTypeSupported() {
          return true;
        }
        start() {
          this.state = 'recording';
          setTimeout(() => this.stop(), 60);
        }
        stop() {
          if (this.state === 'inactive') return;
          this.state = 'inactive';
          this.ondataavailable?.({ data: new Blob(['demo'], { type: 'audio/webm' }) });
          this.onstop?.();
        }
      }
      (window as unknown as Record<string, unknown>).MediaRecorder = FastMediaRecorder;
    });

    await page.goto('/');
    await page.evaluate(() => {
      localStorage.setItem('medsutra.trees.v1', '[]');
    });
    await page.reload();

    await page.getByRole('button', { name: 'BME Capture' }).click();
    await page.getByRole('button', { name: 'Sample: Hinglish' }).click();

    // 1) Two red ghost nodes, first pulsing (MISSING_SAFETY_LOCKOUT)
    const ghosts = page.getByTestId('graph-ghost-node');
    await expect(ghosts).toHaveCount(2);
    await expect(ghosts.nth(0)).toHaveAttribute('data-active', 'true');
    await expect(ghosts.nth(0)).toHaveAttribute('data-gap-kind', 'MISSING_SAFETY_LOCKOUT');

    // 2) Answer safety gap
    await page.getByRole('button', { name: 'Type / Wispr Flow' }).click();
    await page.locator('#wispr-flow-input').fill('Yes, unplug mains first');
    await page.getByRole('button', { name: 'Send' }).click();

    await expect(page.getByTestId('record-clip-card')).toBeVisible();
    await page.getByRole('button', { name: /Record 4s clip/i }).click();

    await expect(page.getByTestId('graph-node-safe_unplug')).toBeVisible();
    await expect(page.getByTestId('graph-ghost-node')).toHaveCount(1);
    await expect(page.getByTestId('graph-ghost-node').first()).toHaveAttribute(
      'data-gap-kind',
      'MISSING_NO_BRANCH'
    );

    // 3) Answer PSI NO gap
    await page.getByRole('button', { name: 'Type / Wispr Flow' }).click();
    await page
      .locator('#wispr-flow-input')
      .fill('Above 20 PSI, escalate to BME for sieve-bed replacement');
    await page.getByRole('button', { name: 'Send' }).click();

    await expect(page.getByTestId('record-clip-card')).toBeVisible();
    await page.getByRole('button', { name: 'Skip clip' }).click();

    // 4) Verify & Publish
    await page.getByRole('button', { name: /Verify & Publish/i }).click();
    await expect(page.getByTestId('verified-toast')).toBeVisible();
    await expect(page.getByTestId('capture-status-badge')).toHaveText('Verified');

    // 5) Switch to PHC Field, run Tamil sample on NEW tree, see Play Engineer's Voice on node with clip
    await page.getByRole('button', { name: 'PHC Field' }).click();
    await page.getByRole('button', { name: 'Sample: Tamil nurse' }).click();

    await expect(page.getByTestId('safety-banner')).toBeVisible();
    await expect(page.getByRole('button', { name: /Play Engineer's Voice/i })).toBeVisible();
  });

  test('Offline replay fallback resolves sample Hinglish flow and shows offline replay badge when /api/llm fails', async ({
    page,
  }) => {
    await mockLlmRoutes(page, true);
    await page.goto('/');
    await page.evaluate(() => {
      localStorage.setItem('medsutra.trees.v1', '[]');
    });
    await page.reload();

    await page.getByRole('button', { name: 'BME Capture' }).click();
    await page.getByRole('button', { name: 'Sample: Hinglish' }).click();

    await expect(page.getByTestId('offline-replay-badge')).toBeVisible();
    await expect(page.getByTestId('graph-ghost-node')).toHaveCount(2);
  });
});
