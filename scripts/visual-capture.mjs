import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';

// Lightweight screenshot-only workflow. The full browser-smoke suite covers
// gameplay regressions; this script exists so the art direction can be
// reviewed from CI artifacts without waiting for every interaction check.
const baseURL = 'http://127.0.0.1:4173/';
const server = spawn('npm', ['run', 'preview', '--', '--host', '127.0.0.1', '--port', '4173', '--strictPort'], { stdio: 'inherit' });
let browser;
const pageErrors = [];
const consoleErrors = [];
let page;

const shot = async (name, wait = 0) => {
  if (wait) await page.waitForTimeout(wait);
  await page.screenshot({ path: `artifacts/${name}.png`, timeout: 180000 });
  console.log('SHOT: ' + name);
};

try {
  await mkdir('artifacts', { recursive: true });
  let ready = false;
  for (let i = 0; i < 60; i++) {
    try { const response = await fetch(baseURL); if (response.ok) { ready = true; break; } } catch {}
    await new Promise(resolve => setTimeout(resolve, 1000));
  }
  if (!ready) throw new Error('Vite preview server did not become ready.');

  browser = await chromium.launch({ headless: true, args: ['--no-sandbox', '--enable-webgl', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-dev-shm-usage'] });
  const context = await browser.newContext({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 });
  page = await context.newPage();
  page.on('pageerror', error => pageErrors.push(error.stack || error.message));
  page.on('console', message => { if (message.type() === 'error') consoleErrors.push(message.text()); });
  await page.goto(baseURL + '?test=1', { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.locator('#hud:not(.hidden)').waitFor({ state: 'visible', timeout: 120000 });
  await page.locator('#app canvas:not(#miniMap)').waitFor({ state: 'visible', timeout: 90000 });

  // Force the review conditions: rainy neon night, katana equipped.
  await page.evaluate(() => {
    const t = window.__NEON_STREETS_TEST__;
    t.world.environment.setTime(22);
    t.world.environment.setWeather('rain');
    t.game.cameraYaw = 0;
    t.game.cameraPitch = 0.02;
  });
  await page.waitForTimeout(1200);

  await shot('01-night-street');
  await page.evaluate(() => document.querySelector('#hud').classList.add('hidden'));
  await shot('02-night-clean');
  await page.evaluate(() => document.querySelector('#hud').classList.remove('hidden'));

  // Put a scanned enemy three metres ahead so silhouette, idle pose and the
  // removed shoulder armor can be judged directly.
  const enemyPlaced = await page.evaluate(() => {
    const { game } = window.__NEON_STREETS_TEST__;
    if (!game.enemies.length) game.spawnWave(1, 0);
    const enemy = game.enemies.find(e => !e.dead && !e.boss);
    if (!enemy) return false;
    const p = game.player.root.position;
    enemy.model.root.position.set(p.x + .4, 0, p.z - 3.1);
    enemy.model.root.rotation.y = 0;
    enemy.model.root.visible = true;
    game.cameraYaw = 0;
    game.cameraPitch = -0.02;
    return true;
  });
  console.log('enemy placed: ' + enemyPlaced);
  await page.waitForTimeout(700);
  await shot('03-enemy-idle');

  await page.evaluate(() => document.querySelector('#hud').classList.add('hidden'));
  await page.evaluate(() => window.__NEON_STREETS_TEST__.game.attack());
  await shot('04-katana-slash', 80);
  await page.evaluate(() => window.__NEON_STREETS_TEST__.game.spawnBladeWave(10, '#9ff4ff'));
  await shot('05-blade-wave', 120);
  await page.waitForTimeout(600);
  await page.evaluate(() => window.__NEON_STREETS_TEST__.game.iaido());
  await shot('06-iaido', 120);
  await page.evaluate(() => document.querySelector('#hud').classList.remove('hidden'));

  if (pageErrors.length) throw new Error('Page errors:\n' + pageErrors.join('\n'));
  if (consoleErrors.length) console.log('Console errors (non-fatal):\n' + consoleErrors.join('\n'));
  console.log('VISUAL CAPTURE OK');
} catch (error) {
  console.error(error);
  if (page) { try { await page.screenshot({ path: 'artifacts/capture-failure.png', fullPage: true, timeout: 60000 }); } catch {} }
  process.exitCode = 1;
} finally {
  await browser?.close();
  server.kill('SIGTERM');
}
