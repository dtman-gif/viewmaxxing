import { chromium } from 'playwright';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';

// This is deliberately a small, native UI canary. It must not be turned into
// a route sweep: the first failed case stops the matrix and the JSON evidence
// makes the exact gate decision reviewable.
const CASES = [
  { key: 'movie', title: 'Dune: Part Two', kind: 'movie', expectedAudio: 'movie' },
  { key: 'tv', title: 'Snowfall', kind: 'tv', season: 1, episode: 1, expectedAudio: 'original' },
  { key: 'anime-sub', title: 'Naruto: Shippuden', kind: 'anime', season: 1, episode: 1, expectedAudio: 'sub' },
  { key: 'anime-dub', title: 'Naruto: Shippuden', kind: 'anime', season: 1, episode: 1, expectedAudio: 'dub' },
];

function readArg(name, fallback) {
  const prefix = `--${name}=`;
  const value = process.argv.find(argument => argument.startsWith(prefix));
  return value ? value.slice(prefix.length) : fallback;
}

function hasFlag(name) {
  return process.argv.includes(`--${name}`);
}

async function visibleBodyText(page) {
  return page.locator('body').innerText().catch(() => '');
}

async function waitForTitleHeading(page, title, timeout) {
  const heading = page.locator('h1').filter({ hasText: title }).first();
  await heading.waitFor({ state: 'visible', timeout });
  const text = await heading.innerText();
  if (text.trim() !== title) throw new Error(`title identity mismatch: ${JSON.stringify(text)}`);
  return text.trim();
}

async function openTitle(page, testCase, timeout) {
  const search = page.locator('input[placeholder*="Search"]').first();
  await search.waitFor({ state: 'visible', timeout });
  await search.fill(testCase.title);
  await page.waitForTimeout(500);

  const card = page.locator('[role="button"]').filter({ hasText: testCase.title }).first();
  await card.waitFor({ state: 'visible', timeout });
  await card.click();
  await waitForTitleHeading(page, testCase.title, timeout);
}

async function startPlayback(page, testCase, timeout) {
  if (testCase.kind === 'movie') {
    const play = page.getByRole('button', { name: /Play (Movie|Stream|CAM copy)/i }).first();
    await play.waitFor({ state: 'visible', timeout });
    await play.click();
  } else {
    const pattern = new RegExp(`Play .*episode ${testCase.episode}\\b`, 'i');
    const play = page.getByRole('button', { name: pattern }).first();
    await play.waitFor({ state: 'visible', timeout });
    await play.click();
  }
}

async function selectSeason(page, testCase, timeout) {
  if (testCase.kind === 'movie' || !testCase.season) return;
  const season = page.getByRole('button', {
    name: new RegExp(`Season ${testCase.season} \\(\\d+ Eps\\)`),
  }).first();
  await season.waitFor({ state: 'visible', timeout });
  await season.click();
}

async function waitForPlayerIdentity(page, testCase, timeout) {
  const heading = page.locator('h2').filter({ hasText: testCase.title }).last();
  await heading.waitFor({ state: 'visible', timeout });
  const headingText = (await heading.innerText()).trim();
  if (headingText !== testCase.title) throw new Error(`player title identity mismatch: ${JSON.stringify(headingText)}`);

  const subtitle = testCase.kind === 'movie'
    ? page.getByText(new RegExp(`^Movie \\(${testCase.title.includes('Dune') ? '2024' : '\\d{4}'}\\)$`)).last()
    : page.getByText(new RegExp(`^Season ${testCase.season} \\u00b7 Episode ${testCase.episode} \\u00b7 `)).last();
  await subtitle.waitFor({ state: 'visible', timeout });
  const subtitleText = (await subtitle.innerText()).trim();
  if (testCase.kind !== 'movie' && !new RegExp(`Season ${testCase.season} \\u00b7 Episode ${testCase.episode} \\u00b7 `).test(subtitleText)) {
    throw new Error(`player episode identity mismatch: ${JSON.stringify(subtitleText)}`);
  }
  return { headingText, subtitleText };
}

async function waitForAudioLabel(page, testCase, timeout) {
  if (testCase.expectedAudio === 'movie') return 'movie';
  const expected = testCase.expectedAudio === 'sub'
    ? /Japanese audio/i
    : testCase.expectedAudio === 'original'
    ? /Original audio/i
    : /English audio/i;
  await page.getByText(expected).last().waitFor({ state: 'visible', timeout });
  const labels = await page.locator('body').innerText();
  if (!expected.test(labels)) throw new Error(`expected ${testCase.expectedAudio} audio label was not visible`);
  return testCase.expectedAudio;
}

async function proveNativePlayback(page, timeout) {
  const video = page.locator('video').last();
  await video.waitFor({ state: 'attached', timeout });
  const evidence = await page.waitForFunction(() => {
    const element = document.querySelector('video:last-of-type');
    if (!(element instanceof HTMLVideoElement)) return null;
    const source = element.currentSrc || element.src || '';
    const duration = element.duration;
    const start = element.currentTime;
    const readyState = element.readyState;
    if (!source || readyState < 2 || !Number.isFinite(duration) || duration <= 60) return null;
    return { source, duration, start, readyState };
  }, undefined, { timeout }).then(handle => handle.jsonValue());

  await page.evaluate(() => {
    const element = document.querySelector('video:last-of-type');
    if (element instanceof HTMLVideoElement) {
      element.muted = true;
      void element.play().catch(() => {});
    }
  });
  await page.waitForTimeout(8000);
  const advanced = await page.evaluate(() => {
    const element = document.querySelector('video:last-of-type');
    if (!(element instanceof HTMLVideoElement)) return null;
    return {
      end: element.currentTime,
      duration: element.duration,
      readyState: element.readyState,
      paused: element.paused,
      source: element.currentSrc || element.src || '',
    };
  });
  if (!advanced || !Number.isFinite(advanced.end) || advanced.end <= evidence.start + 2) {
    throw new Error(`native playhead did not advance (${evidence.start} -> ${advanced?.end ?? 'unknown'})`);
  }
  return { ...evidence, ...advanced, playheadAdvanced: true };
}

async function runCase(page, testCase, timeout) {
  const checkedAt = new Date().toISOString();
  await openTitle(page, testCase, timeout);
  await selectSeason(page, testCase, timeout);
  await startPlayback(page, testCase, timeout);
  if (testCase.expectedAudio === 'sub') {
    const subButton = page.getByRole('button', { name: /Japanese \/ Subtitles/i }).last();
    // Server tabs render after the player opens. Do not silently leave the
    // default English route selected when the subtitle route is still loading;
    // wait for the control so this canary proves the requested audio mode.
    await subButton.waitFor({ state: 'visible', timeout });
    await subButton.click();
  } else if (testCase.expectedAudio === 'dub') {
    const dubButton = page.getByRole('button', { name: /English Dub/i }).last();
    await dubButton.waitFor({ state: 'visible', timeout });
    await dubButton.click();
  }
  const identity = await waitForPlayerIdentity(page, testCase, timeout);
  const audio = await waitForAudioLabel(page, testCase, timeout);
  const native = await proveNativePlayback(page, timeout);
  return {
    key: testCase.key,
    title: testCase.title,
    kind: testCase.kind,
    season: testCase.season ?? null,
    episode: testCase.episode ?? null,
    expectedAudio: testCase.expectedAudio,
    identity,
    audio,
    native,
    checkedAt,
  };
}

async function main() {
  const origin = readArg('origin', process.env.VIEWMAXXING_AUDIT_ORIGIN || 'https://view.maxxtopia.com');
  const timeout = Number(readArg('timeout', '30000'));
  const out = path.resolve(readArg('out', 'work/native-canary-latest.json'));
  const browser = await chromium.launch({ headless: !hasFlag('headed') });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const report = {
    origin,
    checkedAt: new Date().toISOString(),
    matrix: CASES.map(testCase => ({ key: testCase.key, title: testCase.title, status: 'pending' })),
    passed: [],
    failure: null,
  };

  try {
    await page.goto(origin, { waitUntil: 'domcontentloaded', timeout });
    for (const testCase of CASES) {
      const entry = report.matrix.find(candidate => candidate.key === testCase.key);
      try {
        const result = await runCase(page, testCase, timeout);
        entry.status = 'passed';
        entry.evidence = result;
        report.passed.push(result);
        await page.getByRole('button', { name: 'Close Player' }).click().catch(() => {});
        await page.keyboard.press('Escape').catch(() => {});
        await page.waitForTimeout(500);
      } catch (error) {
        entry.status = 'failed';
        entry.error = error instanceof Error ? error.message : String(error);
        const body = await visibleBodyText(page);
        report.failure = { key: testCase.key, title: testCase.title, error: entry.error, visibleError: body.slice(-1200) };
        break;
      }
    }
  } catch (error) {
    report.failure = { key: 'navigation', title: null, error: error instanceof Error ? error.message : String(error) };
  } finally {
    await mkdir(path.dirname(out), { recursive: true });
    await writeFile(out, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
    await browser.close();
  }

  if (report.failure) {
    console.error(`Native playback canary failed at ${report.failure.key}: ${report.failure.error}`);
    console.error(`Evidence written to ${out}`);
    process.exitCode = 1;
    return;
  }
  console.log(`Native playback canary passed: ${report.passed.length}/${CASES.length} cases.`);
  console.log(`Evidence written to ${out}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename)) {
  await main();
}

export { CASES, runCase };
