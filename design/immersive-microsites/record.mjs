import { chromium } from '../../core/runtime/node_modules/playwright/index.mjs';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';

const output = resolve(process.argv[2] ?? '/tmp/direcciones-microsites');
const base = process.argv[3] ?? 'http://127.0.0.1:8913';
const videos = resolve(output, 'videos');
await mkdir(videos, { recursive: true });

const browser = await chromium.launch({ executablePath: '/usr/bin/chromium' });
try {
  for (const concept of ['cinematic', 'editorial']) {
    const context = await browser.newContext({ viewport: { width: 1120, height: 700 } });
    await context.route(/^https?:/, route => {
      const url = new URL(route.request().url());
      if (url.origin === new URL(base).origin) return route.continue();
      if (url.hostname === 'raw.githubusercontent.com' && /\/img\/the1920\/[a-z]+\.jpg$/.test(url.pathname)) {
        return route.fulfill({ path: resolve(output, 'media', url.pathname.split('/').at(-1)) });
      }
      return route.abort();
    });
    const page = await context.newPage();
    await page.goto(`${base}/${concept}-premium-pro.html`);
    await page.getByRole('button', { name: 'Rechazar', exact: true }).click();
    await page.locator('#loaderOverlay').waitFor({ state: 'hidden' });
    await page.locator('body.concept-ready').waitFor();
    await page.evaluate(() => document.fonts.ready);
    await page.evaluate(() => {
      for (const e of document.querySelectorAll('.concept-orbit,.concept-orbit .orbit-trace,#nombre')) {
        e.getAnimations().filter(a => a.timeline === document.timeline).forEach(a => a.pause());
      }
    });
    const video = spawn('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'image2pipe', '-framerate', '12', '-vcodec', 'mjpeg', '-i', 'pipe:0', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '21', '-movflags', '+faststart', resolve(videos, concept + '.mp4')]);
    const done = once(video, 'exit');
    const maxScroll = await page.evaluate(() => document.documentElement.scrollHeight - innerHeight);
    for (let frame = 0; frame < 86; frame++) {
      const t = frame / 12;
      const progress = Math.min(1, Math.max(0, (t - 1.5) / 5.1));
      await page.evaluate(({ t, y }) => {
        scrollTo(0, y);
        for (const e of document.querySelectorAll('.concept-orbit,.concept-orbit .orbit-trace,#nombre')) {
          e.getAnimations().filter(a => a.timeline === document.timeline).forEach(a => { a.currentTime = t * 1000; });
        }
      }, { t, y: maxScroll * (1 - Math.cos(progress * Math.PI)) / 2 });
      const jpg = await page.screenshot({ type: 'jpeg', quality: 83,
        ...(frame === 14 ? { path: resolve(videos, concept + '.jpg') } : {}),
      });
      if (!video.stdin.write(jpg)) await once(video.stdin, 'drain');
    }
    video.stdin.end();
    const [exitCode] = await done;
    if (exitCode !== 0) throw new Error('ffmpeg exit ' + exitCode);
    await context.close();
    console.log('Grabación: ' + concept);
  }
} finally {
  await browser.close();
}
