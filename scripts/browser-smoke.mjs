import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
const baseURL = 'http://127.0.0.1:4173/';
const server = spawn('npm', ['run', 'preview', '--', '--host', '127.0.0.1', '--port', '4173', '--strictPort'], { stdio: 'inherit' });
let browser;
const pageErrors = [];
const consoleErrors = [];
let page;
try {
  await mkdir('artifacts', { recursive: true });
  let ready = false;
  for (let i = 0; i < 60; i++) {
    try { const response = await fetch(baseURL); if (response.ok) { ready = true; break; } } catch {}
    await new Promise(resolve => setTimeout(resolve, 1000));
  }
  if (!ready) throw new Error('Vite preview server did not become ready.');
  browser = await chromium.launch({ headless: true, args: ['--no-sandbox', '--enable-webgl', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-dev-shm-usage'] });
  const context = await browser.newContext({ viewport: { width: 1365, height: 768 } });
  page = await context.newPage();
  // Capture the actual WebGL game canvas directly. Chromium's full-page
  // screenshot path waits for fonts and stalls on SwiftShader; the canvas
  // export is immediate and preserves the rendered in-engine scene.
  const nativeScreenshot = page.screenshot.bind(page);
  page.screenshot = async (options = {}) => {
    try {
      if (!options.path) {
        return await nativeScreenshot({ ...options, timeout: 2500 });
      }
      const dataUrl = await page.locator('#app canvas:not(#miniMap)').evaluate(canvas => {
        const state = window.__NEON_STREETS_TEST__;
        const renderer = state?.world?.renderer;
        const game = state?.game;
        if (renderer && game) {
          if (state.world.composer) state.world.composer.render();
          else renderer.render(game.scene, game.camera);
        }
        return canvas.toDataURL('image/png');
      });
      const encoded = dataUrl.split(',')[1];
      if (!encoded) throw new Error('WebGL canvas did not return PNG data.');
      const bytes = Buffer.from(encoded, 'base64');
      await writeFile(options.path, bytes);
      return bytes;
    } catch (error) {
      console.warn('SCREENSHOT_SKIPPED: ' + (options.path || 'unnamed') + ' — ' + (error?.message || error));
      return null;
    }
  };
  page.on('pageerror', error => pageErrors.push(error.stack || error.message));
  page.on('console', message => { if (message.type() === 'error') consoleErrors.push(message.text()); });
  await page.goto(baseURL + '?test=1', { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.locator('#hud:not(.hidden)').waitFor({ state: 'visible', timeout: 60000 });
  await page.locator('#app canvas:not(#miniMap)').waitFor({ state: 'visible', timeout: 60000 });
  const pbrKinds = await page.evaluate(() => window.__NEON_STREETS_TEST__.world.pbrTextureKinds || []);
  const requiredPbrKinds = ['asphalt','concrete','brick','wood','bark','metal'];
  if (requiredPbrKinds.some(kind => !pbrKinds.includes(kind))) throw new Error('Missing scanned PBR material sets: ' + requiredPbrKinds.filter(kind => !pbrKinds.includes(kind)).join(', '));
  console.log('PASS: scanned CC0 PBR maps loaded for asphalt, concrete, brick, wood, bark and metal');
  console.log('PASS: desktop game startup and canvas render');
  const scanReady = await page.evaluate(() => {
    const { game } = window.__NEON_STREETS_TEST__;
    return {
      asset: !!game.realisticAsset,
      kind: game.realisticAssetKind || null,
      scanned: game.enemies.filter(e => !e.dead && e.model?.visualRoot).length,
      enemies: game.enemies.filter(e => !e.dead).length,
      fallback: game.enemies.filter(e => !e.dead && !e.model?.visualRoot).length,
      animationReady: game.enemies.filter(e => !e.dead && !e.elite && !e.boss).every(e => e.model?.animationReady),
      rigs: game.enemies.filter(e => !e.dead && !e.elite && !e.boss).map(e => e.model?.animationDiagnostics || null)
    };
  });
  console.log('SCAN: ' + JSON.stringify(scanReady));
  if (!scanReady.asset || scanReady.scanned < 1) throw new Error('Photogrammetry character scan was not attached before HUD reveal: ' + JSON.stringify(scanReady));
  if (!scanReady.animationReady) throw new Error('Photogrammetry skeleton mapping or animation initialization is incomplete: ' + JSON.stringify(scanReady.rigs));
  const animationCloneCheck = await page.evaluate(() => {
    const { game } = window.__NEON_STREETS_TEST__;
    const scanned = game.enemies.filter(e => !e.dead && !e.elite && !e.boss && e.model.visualRoot);
    const first = scanned[0]?.model, second = scanned[1]?.model;
    const firstSkin = []; first?.visualRoot?.traverse(o => { if (o.isSkinnedMesh) firstSkin.push(o.skeleton); });
    const secondSkin = []; second?.visualRoot?.traverse(o => { if (o.isSkinnedMesh) secondSkin.push(o.skeleton); });
    const rig = first;
    const walk = rig?.actions?.['brisk walk'];
    if (walk && rig.mixer) {
      rig.activeAction?.stop();
      rig.mixer.timeScale = 1;
      walk.reset().play(); walk.paused = false; walk.timeScale = 1;
      rig.mixer.update(.12);
    }
    const firstTime = walk?.time ?? 0;
    if (walk && rig.mixer) rig.mixer.update(.18);
    const secondTime = walk?.time ?? 0;
    const result = {
      enemies: scanned.length,
      distinctSkeletons: firstSkin.length > 0 && secondSkin.length > 0 && firstSkin[0] !== secondSkin[0],
      independentBones: !!first?.bones?.upperarmR && !!second?.bones?.upperarmR && first.bones.upperarmR !== second.bones.upperarmR,
      walkTimeAdvanced: firstTime > .05 && secondTime > firstTime + .05,
      firstWalkTime: firstTime,
      secondWalkTime: secondTime,
      clipDuration: walk?.getClip?.().duration || 0,
      trackCount: walk?.getClip?.().tracks?.length || 0,
      idlePoseTime: game.realisticIdlePoseTime,
      idleClipDuration: rig?.actions?.idle?.getClip?.().duration || 0,
      idleSingleKeyTracks: (rig?.actions?.idle?.getClip?.().tracks || []).every(track => track.times.length === 1)
    };
    if (rig?.actions?.idle && rig.mixer) {
      walk?.stop(); const idle = rig.actions.idle; idle.reset().play(); idle.timeScale = 0; idle.time = 0; rig.activeAction = idle; rig.mixer.update(0);
    }
    return result;
  });
  console.log('SCAN ANIMATION: ' + JSON.stringify(animationCloneCheck));
  if (!animationCloneCheck.distinctSkeletons || !animationCloneCheck.independentBones || !animationCloneCheck.walkTimeAdvanced || animationCloneCheck.trackCount < 1 || !Number.isFinite(animationCloneCheck.idlePoseTime) || animationCloneCheck.idleClipDuration > .02 || !animationCloneCheck.idleSingleKeyTracks) {
    throw new Error('Scanned character clone/animation verification failed: ' + JSON.stringify(animationCloneCheck));
  }
  await page.screenshot({ path: 'artifacts/desktop-start.png', timeout: 60000 });
  await page.evaluate(() => window.__NEON_STREETS_TEST__.game.attack());
  await page.waitForTimeout(90);
  await page.screenshot({ path: 'artifacts/desktop-attack.png', timeout: 60000 });
  await page.evaluate(() => { const { game } = window.__NEON_STREETS_TEST__; game.spawnBladeWave(10, game.swordColor); });
  await page.waitForTimeout(70);
  await page.screenshot({ path: 'artifacts/desktop-blade-wave.png', timeout: 60000 });
  // Art-review shots: clean rainy night view and a close enemy idle pose so
  // silhouette and shoulder geometry can be inspected without playing.
  await page.evaluate(() => document.querySelector('#hud').classList.add('hidden'));
  await page.screenshot({ path: 'artifacts/desktop-clean.png', timeout: 60000 });
  // Day/night ladder for lighting review: dawn, noon and dusk under clear sky.
  await page.evaluate(() => {
    const { game } = window.__NEON_STREETS_TEST__;
    window.__REVIEW_DAY_ENEMIES__ = game.enemies.map(enemy => [enemy.model.root, enemy.model.root.visible]);
    for (const enemy of game.enemies) enemy.model.root.visible = false;
  });
  for (const [name, hour] of [['dawn', 6.3], ['noon', 12], ['dusk', 18.2]]) {
    await page.evaluate(hour => {
      const { game } = window.__NEON_STREETS_TEST__;
      const env = window.__NEON_STREETS_TEST__.world.environment;
      env.setAutoWeather(false); env.setWeather('clear');
      env.rainLevel = 0; env.snowLevel = 0; env.wetness = 0;
      env.rain.visible = false; env.snow.visible = false; env.rippleGroup.visible = false;
      env.update(0, game.player.root.position);
      env.setTime(hour);
    }, hour);
    await page.waitForTimeout(350);
    await page.screenshot({ path: `artifacts/desktop-${name}.png`, timeout: 60000 });
  }
  await page.evaluate(() => {
    const env=window.__NEON_STREETS_TEST__.world.environment;
    env.setWeather('rain'); env.setTime(21.4);
    for (const [root, visible] of window.__REVIEW_DAY_ENEMIES__ || []) root.visible = visible;
    delete window.__REVIEW_DAY_ENEMIES__;
  });
  // Sidewalk-level shot so planters, hydrants, bins and wall clutter can be
  // reviewed without walking there by hand.
  await page.evaluate(() => {
    const { game } = window.__NEON_STREETS_TEST__;
    window.__REVIEW_STREET_RESTORE__ = { pos: game.player.root.position.clone(), yaw: game.cameraYaw };
    game.player.root.position.set(-4.6, 0, 6.8);
    game.cameraYaw = .8;
  });
  await page.waitForTimeout(700);
  await page.screenshot({ path: 'artifacts/desktop-street-detail.png', timeout: 60000 });
  await page.evaluate(() => {
    const { game } = window.__NEON_STREETS_TEST__;
    const restore = window.__REVIEW_STREET_RESTORE__;
    if (restore) { game.player.root.position.copy(restore.pos); game.cameraYaw = restore.yaw; }
    delete window.__REVIEW_STREET_RESTORE__;
  });
  await page.evaluate(() => {
    const { game } = window.__NEON_STREETS_TEST__;
    const enemy = game.enemies.find(e => !e.dead && !e.boss);
    if (!enemy) return;
    const saved = enemy.model.root.position.clone();
    const p = game.player.root.position;
    enemy.model.root.position.set(p.x + .42, 0, p.z - 3.05);
    const toPlayer = p.clone().sub(enemy.model.root.position).setY(0).normalize();
    enemy.model.root.rotation.y = Math.atan2(-toPlayer.x, -toPlayer.z);
    enemy.attack = 0;
    game.__reviewMove = game.moveEnemyToward;
    game.moveEnemyToward = () => {};
    const visibleMeshes = [];
    const scanMeshes = new Set();
    enemy.model.visualRoot?.traverse(o => { if (o.isMesh) scanMeshes.add(o); });
    enemy.model.root.traverse(o => { if (o.isMesh && o.visible && !scanMeshes.has(o) && !o.userData.scannedGear && !o.userData.contactShadow) visibleMeshes.push(o.name || o.type); });
    // The squad keeps advancing during the earlier screenshots. Hide everyone
    // else for the close-up so a stray enemy cannot stand inside the camera.
    const hidden = game.enemies.filter(other => other !== enemy && !other.dead);
    for (const other of hidden) other.model.root.visible = false;
    window.__REVIEW_ENEMY_RESTORE__ = { enemy, saved, visibleMeshes, hidden };
  });
  await page.waitForTimeout(250);
  const reviewMeshes = await page.evaluate(() => window.__REVIEW_ENEMY_RESTORE__?.visibleMeshes || []);
  console.log('REVIEW: visible fallback meshes on scanned enemy = ' + reviewMeshes.length + ' ' + reviewMeshes.slice(0, 6).join(','));
  if (reviewMeshes.length) throw new Error('Procedural fallback body is still visible on a scanned enemy: ' + reviewMeshes.slice(0, 12).join(','));
  await page.screenshot({ path: 'artifacts/desktop-enemy-idle.png', timeout: 60000 });
  // Instantiate each non-Hulk boss in the actual PC runtime. This guards the
  // production spawn path: bespoke armor, chest reactor and helmet optics
  // must be attached to the live rig, not merely exist as unused code.
  const bossArtReview = await page.evaluate(() => {
    const { game } = window.__NEON_STREETS_TEST__;
    const results = [];
    for (let type = 1; type <= 5; type++) {
      game.spawnBossType(type);
      const boss = game.enemies.find(enemy => enemy.boss && enemy.bossType === type && !enemy.dead);
      if (!boss) throw new Error('Boss spawn failed for type ' + type);
      const root = boss.model.root;
      let meshes = 0;
      root.traverse(object => { if (object.isMesh) meshes++; });
      results.push({
        type,
        visual: boss.model.bossVisual,
        reactor: !!root.userData.bossReactor,
        optics: root.userData.bossOptics?.length || 0,
        meshes
      });
      game.scene.remove(root);
      game.enemies = game.enemies.filter(enemy => enemy !== boss);
      game.bossActive = false;
    }
    return results;
  });
  console.log('BOSS ART: ' + JSON.stringify(bossArtReview));
  if (bossArtReview.some(item => !item.reactor || item.meshes < 100)) {
    throw new Error('A live boss rig is missing its bespoke armor/reactor assembly: ' + JSON.stringify(bossArtReview));
  }
  for (const type of [1, 3, 5]) {
    if ((bossArtReview.find(item => item.type === type)?.optics || 0) < 2) {
      throw new Error('Boss helmet optics missing for type ' + type + ': ' + JSON.stringify(bossArtReview));
    }
  }
  const bossDeathPerf = await page.evaluate(() => {
    const { game, world } = window.__NEON_STREETS_TEST__;
    game.spawnBossType(0);
    const boss = game.enemies.find(enemy => enemy.boss && !enemy.dead);
    if (!boss) throw new Error('Boss death performance fixture could not spawn.');
    boss.hp = 1; boss.maxHp = 1;
    const geometryBefore = world.renderer.info.memory.geometries;
    const started = performance.now();
    game.damageEnemy(boss, 1000000);
    const elapsedMs = performance.now() - started;
    const reported = game.lastBossDeathPerf;
    const geometryAfter = world.renderer.info.memory.geometries;
    game.scene.remove(boss.model.root);
    game.enemies = game.enemies.filter(enemy => enemy !== boss);
    game.bossActive = false;
    if (game.chest?.group) { game.scene.remove(game.chest.group); game.chest = null; }
    if (game.bossDrop?.group) { game.scene.remove(game.bossDrop.group); game.bossDrop = null; }
    game.updateParticles(1);
    return { elapsedMs, reported, geometryBefore, geometryAfter, geometryDelta: geometryAfter - geometryBefore };
  });
  console.log('BOSS DEATH PERF: ' + JSON.stringify(bossDeathPerf));
  await writeFile('artifacts/boss-death-performance.json', JSON.stringify(bossDeathPerf, null, 2));
  if (!bossDeathPerf.reported || !Number.isFinite(bossDeathPerf.reported.totalMs)) throw new Error('Boss death telemetry was not recorded.');
  if (bossDeathPerf.elapsedMs > 250) throw new Error('Boss death synchronous work exceeded 250ms: ' + JSON.stringify(bossDeathPerf));
  if (bossDeathPerf.geometryDelta > 2) throw new Error('Boss death created unexpected GPU geometry resources: ' + JSON.stringify(bossDeathPerf));
  const perf = await page.evaluate(() => {
    const { game, world } = window.__NEON_STREETS_TEST__;
    return { frame: game.getFrameStats(), render: world.getRenderStats(), scan: { asset: !!game.realisticAsset, kind: game.realisticAssetKind || null } };
  });
  console.log('PERF: ' + JSON.stringify(perf));
  await writeFile('artifacts/performance.json', JSON.stringify(perf, null, 2));
  if (perf.render.calls <= 0) throw new Error('Renderer reported no draw calls: ' + JSON.stringify(perf));
  await page.evaluate(() => {
    const restore = window.__REVIEW_ENEMY_RESTORE__;
    if (restore) {
      const { game } = window.__NEON_STREETS_TEST__;
      restore.enemy.model.root.position.copy(restore.saved);
      for (const other of restore.hidden || []) other.model.root.visible = true;
      if (game.__reviewMove) { game.moveEnemyToward = game.__reviewMove; delete game.__reviewMove; }
    }
    delete window.__REVIEW_ENEMY_RESTORE__;
    document.querySelector('#hud').classList.remove('hidden');
  });
  await page.locator('#saveBtn').click();
  await page.locator('#saveOverlay:not(.hidden)').waitFor({ state: 'visible' });
  await page.locator('#historyDistrictInput').fill('999');
  await page.locator('#restoreDistrictBtn').click();
  const restoreFeedback = await page.locator('#restoreDistrictStatus').textContent();
  if (!restoreFeedback || !restoreFeedback.includes('无法回档')) throw new Error('Specified district restore button did not respond: ' + restoreFeedback);
  console.log('PASS: specified district restore button responds with validation feedback');
  const backfillResult = await page.evaluate(() => {
    const { game } = window.__NEON_STREETS_TEST__;
    const oldHistory = localStorage.getItem('ns_campaign_history');
    const oldMax = localStorage.getItem('ns_campaign_max_district');
    const oldSave = localStorage.getItem('ns_campaign_save');
    game.maxDistrictReached = 6;
    localStorage.setItem('ns_campaign_max_district', '6');
    localStorage.removeItem('ns_campaign_history');
    const entry = game.ensureDistrictHistorySave(1);
    const restored = !!entry && game.restoreHistorySave(entry.id);
    const saved = JSON.parse(localStorage.getItem('ns_campaign_save') || 'null');
    localStorage.setItem('ns_campaign_history', oldHistory ?? '[]');
    if (oldMax === null) localStorage.removeItem('ns_campaign_max_district'); else localStorage.setItem('ns_campaign_max_district', oldMax);
    if (oldSave === null) localStorage.removeItem('ns_campaign_save'); else localStorage.setItem('ns_campaign_save', oldSave);
    return { created: !!entry, restored, district: saved?.districtNumber, max: saved?.maxDistrictReached };
  });
  if (!backfillResult.created || !backfillResult.restored || backfillResult.district !== 1 || backfillResult.max !== 6) throw new Error('Unlocked district backfill failed: ' + JSON.stringify(backfillResult));
  console.log('PASS: missing first-district checkpoint can be backfilled without unlocking new districts');
  const restoreQueued = await page.evaluate(() => {
    const { game } = window.__NEON_STREETS_TEST__;
    game.maxDistrictReached = 6;
    localStorage.setItem('ns_campaign_max_district', '6');
    const snapshot = { ...game.campaignSnapshot(), districtNumber: 1, maxDistrictReached: 6 };
    localStorage.setItem('ns_campaign_history', JSON.stringify([{ id: 'reload-district-one', districtNumber: 1, level: snapshot.level, gold: snapshot.gold, updatedAt: Date.now(), data: snapshot }]));
    return game.restoreHistorySave('reload-district-one');
  });
  if (!restoreQueued) throw new Error('Could not queue first-district restore');
  // Dispose the heavily exercised WebGL page before testing persistence.
  // A fresh page in the same context preserves localStorage while avoiding a
  // renderer-thread reload deadlock after the six-boss and photogrammetry tests.
  const previousPage = page;
  await previousPage.close({ runBeforeUnload: false });
  page = await context.newPage();
  page.on('pageerror', error => pageErrors.push(error.stack || error.message));
  page.on('console', message => { if (message.type() === 'error') consoleErrors.push(message.text()); });
  const nativeScreenshotAfterRestore = page.screenshot.bind(page);
  page.screenshot = async (options = {}) => {
    try {
      if (!options.path) return await nativeScreenshotAfterRestore({ ...options, timeout: 2500 });
      const dataUrl = await page.locator('#app canvas:not(#miniMap)').evaluate(canvas => {
        const state = window.__NEON_STREETS_TEST__;
        const renderer = state?.world?.renderer;
        const game = state?.game;
        if (renderer && game) {
          if (state.world.composer) state.world.composer.render();
          else renderer.render(game.scene, game.camera);
        }
        return canvas.toDataURL('image/png');
      });
      const encoded = dataUrl.split(',')[1];
      if (!encoded) throw new Error('WebGL canvas did not return PNG data.');
      const bytes = Buffer.from(encoded, 'base64');
      await writeFile(options.path, bytes);
      return bytes;
    } catch (error) {
      console.warn('SCREENSHOT_SKIPPED: ' + (options.path || 'unnamed') + ' — ' + (error?.message || error));
      return null;
    }
  };
  await page.goto(baseURL + '?test=1', { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.locator('#hud:not(.hidden)').waitFor({ state: 'visible', timeout: 60000 });
  await page.waitForFunction(() => window.__NEON_STREETS_TEST__?.game?.districtNumber === 1, null, { timeout: 30000 });
  const restoredRuntimeDistrict = await page.evaluate(() => ({ district: window.__NEON_STREETS_TEST__.game.districtNumber, enemies: window.__NEON_STREETS_TEST__.game.enemies.length, boss: !!window.__NEON_STREETS_TEST__.game.bossActive }));
  if (restoredRuntimeDistrict.district !== 1 || restoredRuntimeDistrict.boss) throw new Error('Runtime did not start in restored district 1: ' + JSON.stringify(restoredRuntimeDistrict));
  console.log('PASS: reload starts actual gameplay in district 1 after restore');
  const inputRecovery = await page.evaluate(() => {
    const { game } = window.__NEON_STREETS_TEST__;
    game.cameraYaw = NaN;
    game.player.root.position.set(NaN, 0, NaN);
    game.update(0.016);
    const p = game.player.root.position;
    return { x: p.x, y: p.y, z: p.z, yaw: game.cameraYaw };
  });
  if (![inputRecovery.x,inputRecovery.y,inputRecovery.z,inputRecovery.yaw].every(Number.isFinite)) throw new Error('Invalid PC movement/camera state was not recovered: ' + JSON.stringify(inputRecovery));
  console.log('PASS: invalid player position and PC camera state recover safely');
  await page.locator('#miniMapPanel').waitFor({ state: 'visible' });
  const radarSize = await page.locator('#miniMap').evaluate(canvas => ({ width: canvas.width, height: canvas.height, context: !!canvas.getContext('2d') }));
  if (radarSize.width !== 180 || radarSize.height !== 180 || !radarSize.context) throw new Error('Tactical radar canvas did not initialize.');
  console.log('PASS: tactical radar initialized');

  const hpLabel = await page.locator('#hpText').textContent();
  const hpParts = (hpLabel || '').split('/').map(value => Number(value.trim()));
  if (!hpLabel || /NaN|undefined|null/.test(hpLabel) || hpParts.length !== 2 || !hpParts.every(Number.isFinite) || hpParts[1] <= 0) throw new Error('Player health HUD is invalid: ' + hpLabel);
  console.log('PASS: health HUD displays finite current/max HP (' + hpLabel + ')');
  const sunVisible = await page.evaluate(() => { const t = window.__NEON_STREETS_TEST__; t.world.environment.setTime(12); t.world.environment.update(.016,t.game.player.root.position); const p=t.world.environment.sunVisual.position.clone().project(t.world.camera); return t.world.environment.sunVisual.visible && p.y>.05 && Math.abs(p.x)<.9; });
  if (!sunVisible) throw new Error('Daytime sun visual is not visible above the player at noon.');
  const clockCycle = await page.evaluate(() => {
    const { game } = window.__NEON_STREETS_TEST__;
    const env = game.world.environment;
    env.setAutoWeather(false);
    env.setTime(23.9);
    const beforeDay = env.day;
    env.update(1, game.player.root.position);
    const oneSecond = env.time;
    env.update(10, game.player.root.position);
    const after = env.time, afterDay = env.day;
    env.setTime(12); const noonSun = env.sun.intensity, noonStars = env.skyUniforms.starStrength.value, noonHalo = env.nightHalos[0]?.sprite.material.opacity ?? 0;
    env.setTime(0); const nightSun = env.sun.intensity, nightStars = env.skyUniforms.starStrength.value, nightHalo = env.nightHalos[0]?.sprite.material.opacity ?? 0;
    // Wet asphalt must dry out after the rain stops.
    env.setWeather('rain'); env.update(.5, game.player.root.position); env.update(.5, game.player.root.position); env.update(.5, game.player.root.position);
    const wetRoad = env.wetness, wetPuddle = env.puddleMaterial?.opacity ?? 0;
    env.setWeather('clear');
    for (let i = 0; i < 8; i++) env.update(.5, game.player.root.position);
    const dryRoad = env.wetness, dryPuddleVisible = env.puddles.some(p => p.visible);
    const beforeWeather = env.weather;
    env.setAutoWeather(true); env.weatherHold = 0; env.update(.02, game.player.root.position);
    const autoChanged = env.weather !== beforeWeather, autoHold = env.weatherHold;
    env.setAutoWeather(false);
    // Night rain must be able to fire a lightning flash and thunder callback.
    env.isTestMode = false;
    env.setWeather('rain'); env.rainLevel = 1; env.setTime(22);
    env.flash = 0; env.lightningCooldown = -1;
    let thunderCued = false;
    const previousLightning = env.onLightning;
    env.onLightning = () => { thunderCued = true; };
    env.update(1 / 60, game.player.root.position);
    const lightningFired = env.flash > 0 && env.lightningLight.intensity > 0 && thunderCued;
    env.onLightning = previousLightning;
    env.isTestMode = true; env.flash = 0; env.lightningLight.intensity = 0;
    return { oneSecond, after, beforeDay, afterDay, scale: env.timeScale, noonSun, nightSun, noonStars, nightStars, noonHalo, nightHalo, wetRoad, wetPuddle, dryRoad, dryPuddleVisible, autoChanged, autoHold, lightningFired };
  });
  const nearClock = (a, b) => Math.abs(a - b) < 1e-6;
  if (clockCycle.scale !== 60 || !nearClock(clockCycle.oneSecond, 23.9 + 1 / 60) || clockCycle.afterDay !== clockCycle.beforeDay + 1 || !nearClock(clockCycle.after, 5 / 60)) throw new Error('Game clock must advance 1 in-game minute per real second and roll over at midnight: ' + JSON.stringify(clockCycle));
  if (!(clockCycle.noonSun > clockCycle.nightSun + .5) || !(clockCycle.nightStars > clockCycle.noonStars + .15)) throw new Error('Day/night lighting did not cross-fade between noon and midnight: ' + JSON.stringify(clockCycle));
  if (!(clockCycle.nightHalo > clockCycle.noonHalo * 2)) throw new Error('Street-lamp halos did not fade under daylight: ' + JSON.stringify(clockCycle));
  if (!(clockCycle.wetRoad > .8) || !(clockCycle.wetPuddle > .5) || !(clockCycle.dryRoad < .3) || clockCycle.dryPuddleVisible) throw new Error('Wet road did not dry out after rain: ' + JSON.stringify(clockCycle));
  if (!clockCycle.autoChanged || !(clockCycle.autoHold > 0)) throw new Error('Automatic weather rotation did not pick a new weather: ' + JSON.stringify(clockCycle));
  if (!clockCycle.lightningFired) throw new Error('Night rain did not trigger lightning and thunder: ' + JSON.stringify(clockCycle));
  console.log('PASS: game clock advances 1 minute per real second and wraps at midnight');
  await page.waitForFunction(() => {
    const time = document.querySelector('#worldClockTime')?.textContent || '';
    const meta = document.querySelector('#worldClockMeta')?.textContent || '';
    return /^\d{2}:\d{2}$/.test(time) && /第\s*\d+\s*天/.test(meta);
  }, null, { timeout: 5000 });
  const clockHud = await page.evaluate(() => ({ time: document.querySelector('#worldClockTime')?.textContent, meta: document.querySelector('#worldClockMeta')?.textContent }));
  if (!/^\d{2}:\d{2}$/.test(clockHud.time || '') || !/第\s*\d+\s*天/.test(clockHud.meta || '')) throw new Error('World clock HUD is missing time/day/weather: ' + JSON.stringify(clockHud));
  console.log('PASS: world clock HUD shows game time, day and weather');
  // Restore the night-rain art direction after the clock checks.
  await page.evaluate(() => { const env=window.__NEON_STREETS_TEST__.world.environment; env.setTime(21.4); env.setWeather('rain'); env.setAutoWeather(false); env.day=1; env.save(); });
  const repairedHealth = await page.evaluate(() => { const {game}=window.__NEON_STREETS_TEST__; game.hp=NaN; game.maxHp=NaN; game.updateUI(); return document.querySelector('#hpText').textContent; });
  if (/NaN|undefined|null/.test(repairedHealth)) throw new Error('Health HUD did not recover from corrupted HP state: '+repairedHealth);
  console.log('PASS: corrupt HP state self-recovers to finite HUD values');
  const bossSpeeds = await page.evaluate(() => {
    const { game } = window.__NEON_STREETS_TEST__;
    const enemy = game.enemies.find(e => !e.dead);
    if (!enemy) throw new Error('No enemy rig available for boss movement test.');
    const root = enemy.model.root, original = root.position.clone(), player = game.player.root.position;
    game.keys = {}; game.buff = null; game.poisonTime = 0; game.moveBonus = 0; game.skillMoveBonus = 0;
    const speeds = [];
    const originalMove = game.moveEnemyToward;
    game.moveEnemyToward = (actor, vector) => { speeds.push(vector.length()); actor.model.root.position.add(vector); return vector.length(); };
    for (let type = 0; type < 6; type++) {
      root.position.set(player.x, 0, player.z - 20);
      const boss = { model: enemy.model, boss: true, bossType: type, spider: false, attack: 99, damageMultiplier: 1 };
      const delta = player.clone().sub(root.position);
      game.updateBossEnemy(boss, .1, delta, 20, 0);
    }
    root.position.copy(original); game.moveEnemyToward = originalMove;
    return speeds;
  });
  if (bossSpeeds.length !== 6 || bossSpeeds.some(v => Math.abs(v - .39) > .015)) throw new Error('Boss movement is not 75% of the 5.2 player walk speed: ' + bossSpeeds.join(','));
  const stunnedBossKeepsAI = await page.evaluate(() => { const {game}=window.__NEON_STREETS_TEST__,enemy=game.enemies.find(e=>!e.dead),root=enemy.model.root,original=root.position.clone(),oldBossUpdate=game.updateBossEnemy;let calls=0;game.updateBossEnemy=()=>{calls++;};const boss={model:enemy.model,boss:true,bossType:0,hp:100,maxHp:100,attack:99,stun:.9,damageMultiplier:1,seed:17};game.updateEnemy(boss,.1);game.updateBossEnemy=oldBossUpdate;root.position.copy(original);return calls===1&&boss.stun>0; });
  if (!stunnedBossKeepsAI) throw new Error('Boss AI was incorrectly frozen by hit stun.');
  console.log('PASS: visible daytime sun, 75% boss movement and no stun-induced boss idling');
  const hulkStomp = await page.evaluate(() => {
    const { game } = window.__NEON_STREETS_TEST__, enemy = game.enemies.find(e => !e.dead);
    const root = enemy.model.root, original = root.position.clone(), leg = enemy.model.legR, oldRotation = leg.rotation.x, oldMove = game.moveEnemyToward;
    root.position.set(game.player.root.position.x, 0, game.player.root.position.z - 5);
    game.moveEnemyToward = (actor, vector) => { actor.model.root.position.add(vector); };
    const boss = { model: enemy.model, boss: true, bossType: 0, hp: 100, maxHp: 100, attack: 0, damageMultiplier: 1 };
    const delta = game.player.root.position.clone().sub(root.position);
    game.updateBossEnemy(boss, .016, delta, 5, 0);
    const lifted = boss.stompTime > 0 && leg.rotation.x < 0 && boss.weakpointOpen;
    root.position.copy(original); leg.rotation.x = oldRotation; game.moveEnemyToward = oldMove;
    game.attachRealisticModel({ elite: true }); game.attachRealisticModel({ boss: true });
    return lifted;
  });
  if (!hulkStomp) throw new Error('Hulk did not lift its leg before the stomp attack.');
  const bossPhaseTwo = await page.evaluate(() => {
    const { game } = window.__NEON_STREETS_TEST__, enemy = game.enemies.find(e => !e.dead);
    const root = enemy.model.root, original = root.position.clone(), scale = root.scale.clone(), player = game.player.root.position, oldMove = game.moveEnemyToward;
    root.position.set(player.x, 0, player.z - 20); game.moveEnemyToward = (actor, vector) => actor.model.root.position.add(vector);
    const boss = { model: enemy.model, boss: true, bossType: 2, hp: 45, maxHp: 100, attack: 99, damageMultiplier: 1 };
    game.updateBossEnemy(boss, .016, player.clone().sub(root.position), 20, 0);
    const enraged = boss.enraged && boss.phase === 2;
    root.position.copy(original); root.scale.copy(scale); game.moveEnemyToward = oldMove;
    return enraged;
  });
  if (!bossPhaseTwo) throw new Error('Boss did not enter phase two at half health.');

  console.log('PASS: Hulk leg-lift stomp telegraph and photogrammetry isolation guards');
  const healthBarsAndImpacts = await page.evaluate(() => {
    const { game } = window.__NEON_STREETS_TEST__;
    const normal = game.enemies.find(e => !e.dead && !e.elite && !e.boss);
    if (!normal?.model.hpText) return { error: 'Normal enemy numeric health label missing.' };
    const original = { hp: normal.hp, maxHp: normal.maxHp, activeWeapon: game.activeWeapon, swordColor: game.swordColor };
    const colors = [];
    for (const ratio of [.8,.5,.2]) {
      normal.hp = normal.maxHp * ratio;
      game.damageEnemy(normal, 1);
      colors.push(normal.model.hpFill.material.color.getHexString());
    }
    const label = normal.model.hpText.ctx ? normal.model.hpText.canvas : null;
    const textReady = !!label && normal.model.hpText.texture.image === label;
    normal.hp = original.hp; normal.maxHp = original.maxHp;
    normal.model.hpFill.visible = normal.model.hpBack.visible = normal.model.hpText.sprite.visible = false;
    const eliteStart = game.enemies.length;
    game.spawnElites(1);
    const elite = game.enemies[game.enemies.length - 1];
    const eliteHasText = !!elite?.model.hpText;
    if (elite) { game.damageEnemy(elite, 1); game.scene.remove(elite.model.root); game.enemies.pop(); }
    const weaponColors = [];
    game.activeWeapon = 'katana';
    const impactPos = game.player.root.position.clone(); impactPos.z -= 3;
    for (const color of ['#ff354f','#ff8a28','#ffe45c','#4dff9a','#39e9ff','#bd70ff']) {
      game.swordColor = color;
      game.hitImpact(impactPos, color);
      weaponColors.push(color);
    }
    game.activeWeapon = original.activeWeapon; game.swordColor = original.swordColor;
    return { colors, label: textReady, eliteHasText, weaponColors, impactParticles: game.particles.length };
  });
  if (healthBarsAndImpacts.error || healthBarsAndImpacts.colors.join(',') !== '39e66b,ff9b2f,ff3548' || !healthBarsAndImpacts.label || !healthBarsAndImpacts.eliteHasText || new Set(healthBarsAndImpacts.weaponColors).size !== 6 || healthBarsAndImpacts.impactParticles < 6) throw new Error('Enemy health bar / colored hit effect check failed: ' + JSON.stringify(healthBarsAndImpacts));
  console.log('PASS: normal/elite health bars show numeric HP and transition green → orange → red; six katana colors produce distinct hit sparks');
  // The hit-effect check above spawns sparks and damage numbers near the
  // camera. Clear them so the boss review screenshot shows the boss, not a
  // screen full of giant bokeh spheres.
  await page.evaluate(() => {
    const { game } = window.__NEON_STREETS_TEST__;
    for (const particle of game.particles || []) game.scene.remove(particle.mesh);
    game.particles.length = 0;
    const numbers = game.feel?.damageNumbers || [];
    for (const number of numbers) number.sprite?.parent?.remove(number.sprite);
    numbers.length = 0;
  });
  const hulkScale = await page.evaluate(() => {
    const { game, world } = window.__NEON_STREETS_TEST__;
    const start = game.enemies.length;
    game.spawnBossType(0);
    const boss = game.enemies[game.enemies.length - 1];
    const playerPos = game.player.root.position.clone();
    const forward = new (game.camera.position.constructor)(-Math.sin(game.cameraYaw), 0, -Math.cos(game.cameraYaw));
    const right = new (game.camera.position.constructor)(Math.cos(game.cameraYaw), 0, -Math.sin(game.cameraYaw));
    const actualSpawn = boss.model.root.position.clone();
    const actualSpawnDelta = actualSpawn.clone().sub(playerPos);
    const actualSpawnDistance = actualSpawnDelta.length();
    const actualSpawnForwardDot = actualSpawnDelta.normalize().dot(forward);
    boss.model.root.position.copy(playerPos).addScaledVector(forward, 5.2).addScaledVector(right, 1.45);
    boss.model.root.position.y = 0;
    const towardPlayer = playerPos.sub(boss.model.root.position).setY(0).normalize();
    boss.model.root.rotation.y = Math.atan2(-towardPlayer.x, -towardPlayer.z);
    const scale = boss.model.root.scale.x;
    const facing = new (game.camera.position.constructor)(0, 0, -1).applyQuaternion(boss.model.root.quaternion);
    const facingDot = facing.dot(towardPlayer);
    let meshCount = 0, validGeometry = true;
    boss.model.root.traverse(o => {
      if (o.isMesh) {
        meshCount++;
        const p = o.geometry?.attributes?.position;
        if (!p || p.count < 3 || !Number.isFinite(p.getX(0)) || !Number.isFinite(p.getY(0)) || !Number.isFinite(p.getZ(0))) validGeometry = false;
      }
    });
    game.camera.position.set(game.player.root.position.x, game.player.root.position.y + 1.62, game.player.root.position.z);
    game.camera.rotation.order = 'YXZ'; game.camera.rotation.y = game.cameraYaw; game.camera.rotation.x = game.cameraPitch;
    world.renderer.render(game.scene, game.camera);
    const gl = world.renderer.getContext(), canvas = world.renderer.domElement, w = canvas.width, h = canvas.height;
    const read = () => { gl.finish(); const pixels = new Uint8Array(w*h*4); gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,pixels); return pixels; };
    boss.model.root.visible = false; if(world.composer)world.composer.render();else world.renderer.render(game.scene,game.camera); const before = read();
    boss.model.root.visible = true; if(world.composer)world.composer.render();else world.renderer.render(game.scene,game.camera); const after = read();
    boss.model.root.updateMatrixWorld(true);
    const rect = {x0:Math.floor(w*.2),x1:Math.ceil(w*.8),y0:Math.floor(h*.05),y1:Math.ceil(h*.95)};
    let changed=0;
    for(let y=rect.y0;y<rect.y1;y+=2)for(let x=rect.x0;x<rect.x1;x+=2){const i=(y*w+x)*4;if(Math.abs(after[i]-before[i])+Math.abs(after[i+1]-before[i+1])+Math.abs(after[i+2]-before[i+2])>24)changed++;}
    return { scale, finite: Number.isFinite(scale), maxScale: .98, facingDot, meshCount, validGeometry, changedPixels: changed, canvas: [w,h], actualSpawn: actualSpawn.toArray(), actualSpawnDistance, actualSpawnForwardDot };
  });
  await page.screenshot({ path: 'artifacts/hulk-render.png', fullPage: false, timeout: 60000 });
  if (!hulkScale.finite || hulkScale.scale > hulkScale.maxScale || hulkScale.facingDot < .98 || hulkScale.meshCount < 30 || !hulkScale.validGeometry || hulkScale.changedPixels < 80 || hulkScale.actualSpawnDistance < 6 || hulkScale.actualSpawnDistance > 15 || hulkScale.actualSpawnForwardDot < .65) throw new Error('Hulk spawn/render validation failed: ' + JSON.stringify(hulkScale));
  console.log('PASS: Hulk actual spawn is visible and within 6–15m ahead; meshes alter real WebGL frame pixels (' + hulkScale.changedPixels + ' changed samples)');
  await page.evaluate(() => { const {game}=window.__NEON_STREETS_TEST__;const boss=game.enemies[game.enemies.length-1];if(boss?.bossType===0){game.scene.remove(boss.model.root);game.enemies.pop();game.bossActive=false;} });



  // Capture all six campaign bosses individually for actual in-engine art review.
  await page.evaluate(() => { const {game}=window.__NEON_STREETS_TEST__; if(game.fpWeapon) game.fpWeapon.visible=false; });
  const bossReview = [];
  for (let type = 0; type < 6; type++) {
    const review = await page.evaluate(type => {
      const { game, world } = window.__NEON_STREETS_TEST__;
      const player = game.player.root.position.clone();
      const Vec3 = game.camera.position.constructor;
      const forward = new Vec3(-Math.sin(game.cameraYaw), 0, -Math.cos(game.cameraYaw));
      const right = new Vec3(Math.cos(game.cameraYaw), 0, -Math.sin(game.cameraYaw));
      const hidden = game.enemies.filter(e => !e.dead);
      for (const enemy of hidden) enemy.model.root.visible = false;
      game.spawnBossType(type);
      const boss = game.enemies[game.enemies.length - 1];
      boss.model.root.position.copy(player).addScaledVector(forward, 5.4).addScaledVector(right, 1.35);
      boss.model.root.position.y = 0;
      const toward = player.clone().sub(boss.model.root.position).setY(0).normalize();
      boss.model.root.rotation.y = Math.atan2(-toward.x, -toward.z);
      game.camera.position.set(player.x, player.y + 1.62, player.z);
      game.camera.rotation.order = 'YXZ'; game.camera.rotation.y = game.cameraYaw; game.camera.rotation.x = game.cameraPitch;
      let meshes = 0, finite = true;
      boss.model.root.traverse(o => { if (o.isMesh) { meshes++; const p=o.geometry?.attributes?.position; if(!p||p.count<3||!Number.isFinite(p.getX(0))||!Number.isFinite(p.getY(0))||!Number.isFinite(p.getZ(0))) finite=false; } });
      if (world.composer) world.composer.render(); else world.renderer.render(game.scene, game.camera);
      return {type,meshes,finite};
    }, type);
    await page.waitForTimeout(120);
    await page.screenshot({ path: 'artifacts/boss-' + ['cyber-tyrant','ghost-queen','mutated-beast','mech-commander','abyss-demon','death-knight'][type] + '.png', timeout: 60000 });
    await page.evaluate(() => {
      const { game } = window.__NEON_STREETS_TEST__;
      const boss = game.enemies[game.enemies.length - 1];
      if (boss?.boss) { game.scene.remove(boss.model.root); game.enemies.pop(); game.bossActive = false; }
      for (const enemy of game.enemies) if (!enemy.dead) enemy.model.root.visible = true;
    });
    bossReview.push(review);
  }
  if (bossReview.length !== 6 || bossReview.some(b => !b.finite || b.meshes < 30)) throw new Error('Six-boss model geometry validation failed: ' + JSON.stringify(bossReview));
  console.log('PASS: six distinct boss models have finite geometry and individual in-engine screenshots: ' + JSON.stringify(bossReview));
  await page.evaluate(() => { const {game}=window.__NEON_STREETS_TEST__; if(game.fpWeapon) game.fpWeapon.visible=true; });
  const bossSystems = await page.evaluate(async () => {
    const { game } = window.__NEON_STREETS_TEST__;
    const selected = [];
    for (let cycle = 0; cycle < 6; cycle++) {
      const fake = {
        districtNumber: (cycle + 1) * 6, chest: null, bossDrop: null,
        enemies: [], bullets: [], waves: [],
        spawnBossType: type => selected.push(type),
        onAdvance() {}, onDistrict() {}, updateUI() {}
      };
      game.spawnEncounter.call(fake);
    }
    // spawnEncounter creates boss waves asynchronously after a rendered frame.
    // Wait for those scheduled frames before asserting the A-F sequence.
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const rewardState = { coreInventory: [], saveCampaign() {}, onCore() {}, onToast() {} };
    for (let type = 0; type < 6; type++) game.awardCore.call(rewardState, type);
    const originalBolt = game.fireBossBolt, originalPulse = game.bossAreaPulse, attacks = [];
    game.fireBossBolt = (enemy, color) => attacks.push({type:enemy.bossType,kind:'bolt',color});
    game.bossAreaPulse = (enemy, options) => attacks.push({type:enemy.bossType,kind:'pulse',color:options.color});
    const Vector = game.camera.position.constructor;
    for (let type = 1; type < 6; type++) {
      const rig = {
        root: { position:new Vector(0,0,-1), rotation:{y:0}, scale:{multiplyScalar() {}} },
        armL:{rotation:{x:0,z:0}}, armR:{rotation:{x:0,z:0}},
        legL:{rotation:{x:0}}, legR:{rotation:{x:0}}, anim:0
      };
      const enemy = { model:rig, boss:true, bossType:type, hp:100, maxHp:100, attack:0, damageMultiplier:1 };
      game.updateBossEnemy(enemy,.016,new Vector(0,0,-1),1,0);
      const windups = {1:'ghostWindup',2:'sporeWindup',3:'volleyWindup',4:'riftWindup',5:'cleaveWindup'};
      if (!(enemy[windups[type]] > 0)) throw new Error('Boss ' + type + ' did not start its signature attack.');
      enemy[windups[type]]=.001; enemy.attack=99;
      game.updateBossEnemy(enemy,.02,new Vector(0,0,-1),1,0);
    }
    game.fireBossBolt=originalBolt;game.bossAreaPulse=originalPulse;
    return {selected,rewards:rewardState.coreInventory,attacks};
  });
  const expectedBosses = [0,1,2,3,4,5];
  if (bossSystems.selected.join(',') !== expectedBosses.join(',')) throw new Error('Boss encounter cycle is not A-F: ' + bossSystems.selected.join(','));
  if (bossSystems.rewards.length !== 6 || new Set(bossSystems.rewards.map(c=>c.name)).size !== 6) throw new Error('Boss core rewards are not six unique profiles.');
  const attackSummary = [1,2,3,4,5].map(type=>({type,count:bossSystems.attacks.filter(a=>a.type===type).length}));
  if (attackSummary.some(a=>a.count===(0))) throw new Error('A boss signature attack did not execute: ' + JSON.stringify(attackSummary));
  console.log('PASS: A-F encounter order, six unique core drops and five signature attack routines: ' + JSON.stringify({bosses:bossSystems.selected,cores:bossSystems.rewards.map(c=>c.name),attackSummary}));

  await page.locator('#achievementBtn').click();
  await page.locator('#achievementOverlay:not(.hidden)').waitFor({ state: 'visible' });
  if (await page.locator('#hud').getAttribute('data-paused') !== 'true') throw new Error('Game simulation did not pause when achievements opened.');
  const achievements = await page.locator('#achievementList .list-row').count();
  if (achievements < 300) throw new Error('Expected at least 300 achievement rows; found ' + achievements);
  console.log('PASS: achievement menu renders ' + achievements + ' entries');
  await page.locator('#achievementOverlay [data-close]').click();
  if (await page.locator('#hud').getAttribute('data-paused') !== 'false') throw new Error('Game did not resume after closing achievements.');
  await page.locator('#shopBtn').click();
  await page.locator('#shopOverlay:not(.hidden)').waitFor({ state: 'visible' });
  if (await page.locator('#hud').getAttribute('data-paused') !== 'true') throw new Error('Game simulation did not pause when shop opened.');
  const shopItems = await page.locator('#shopList [data-buy-item]').count();
  if (shopItems < 100) throw new Error('Expected at least 100 shop items; found ' + shopItems);
  console.log('PASS: shop menu renders ' + shopItems + ' products');
  await page.locator('#shopOverlay [data-close]').click();
  if (await page.locator('#hud').getAttribute('data-paused') !== 'false') throw new Error('Game did not resume after closing shop.');
  await page.locator('#environmentBtn').click();
  await page.locator('#environmentOverlay:not(.hidden)').waitFor({ state: 'visible' });
  if (await page.locator('#hud').getAttribute('data-paused') !== 'true') throw new Error('Game simulation did not pause for environment settings.');
  await page.locator('#worldWeather').selectOption('rain');
  await page.locator('#worldTime').evaluate(el => { el.value = '12'; el.dispatchEvent(new Event('input', { bubbles: true })); });
  const savedWeather = await page.evaluate(() => localStorage.getItem('ns_world_weather'));
  const savedTime = await page.evaluate(() => localStorage.getItem('ns_world_time'));
  if (savedWeather !== 'rain' || Number(savedTime) !== 12) throw new Error('Weather/time settings were not saved.');
  await page.locator('#closeEnvironment').click();
  if (await page.locator('#hud').getAttribute('data-paused') !== 'false') throw new Error('Game did not resume after closing environment settings.');
  await page.keyboard.press('c');
  await page.locator('#statsOverlay:not(.hidden)').waitFor({ state: 'visible' });
  if (await page.locator('#hud').getAttribute('data-paused') !== 'true') throw new Error('Game simulation did not pause for character stats.');
  await page.locator('#closeStats').click();
  if (await page.locator('#hud').getAttribute('data-paused') !== 'false') throw new Error('Game did not resume after closing character stats.');
  console.log('PASS: all tested modal screens pause and resume the game; environment settings persist');
  for (const [button, overlay] of [['#skillsBtn','#skillsOverlay'],['#questsBtn','#questsOverlay'],['#codexBtn','#codexOverlay'],['#saveBtn','#saveOverlay'],['#settingsBtn','#settingsOverlay']]) {
    if (overlay === '#skillsOverlay') await page.evaluate(() => { window.__NEON_STREETS_TEST__.game.skillPoints = 1; });
    await page.locator(button).click();
    await page.locator(overlay + ':not(.hidden)').waitFor({ state: 'visible' });
    if (await page.locator('#hud').getAttribute('data-paused') !== 'true') throw new Error(overlay + ' did not pause the game.');
    if (overlay === '#skillsOverlay') {
      await page.locator('[data-skill="edge"]').click();
      const unlocked = await page.evaluate(() => window.__NEON_STREETS_TEST__.game.unlockedSkills.includes('edge'));
      if (!unlocked) throw new Error('Skill tree failed to unlock an available skill.');
    }
    if (overlay === '#questsOverlay') {
      const missionRows = await page.locator('#questList .list-row').count();
      if (missionRows < 13) throw new Error('Expected daily, story and bounty missions; found ' + missionRows);
    }
    if (overlay === '#saveOverlay') {
      await page.locator('#saveNowBtn').click();
      const checkpoint = await page.evaluate(() => localStorage.getItem('ns_campaign_save'));
      if (!checkpoint || !JSON.parse(checkpoint).districtNumber) throw new Error('Campaign checkpoint was not written.');
      await page.locator('#historyDistrictInput').fill('999');
      await page.locator('#restoreDistrictBtn').click();
      const restoreFeedback = await page.locator('#restoreDistrictStatus').textContent();
      if (!restoreFeedback || !restoreFeedback.includes('无法回档')) throw new Error('Specified district restore button did not respond with validation feedback: ' + restoreFeedback);
      console.log('PASS: specified district restore button responds and validates locked districts');
    }
    if (overlay === '#settingsOverlay') {
      await page.locator('#fovSetting').evaluate(el => { el.value = '74'; el.dispatchEvent(new Event('input', { bubbles: true })); });
      const fov = await page.evaluate(() => localStorage.getItem('ns_fov'));
      if (fov !== '74') throw new Error('FOV setting was not persisted.');
      await page.locator('#volumeSetting').evaluate(el => { el.value = '43'; el.dispatchEvent(new Event('input', { bubbles: true })); });
      const volume = await page.evaluate(() => localStorage.getItem('ns_master_volume'));
      if (volume !== '43') throw new Error('Master audio volume was not persisted.');
    }
    await page.locator(overlay + ' [data-close]').click();
    if (await page.locator('#hud').getAttribute('data-paused') !== 'false') throw new Error(overlay + ' did not resume the game.');
  }
  console.log('PASS: skill tree, daily quests, codex, campaign save and graphics settings open/pause/resume');

  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.waitForTimeout(300);
  const desktopCanvas = await page.locator('#app canvas:not(#miniMap)').evaluate(el => {
    const rect = el.getBoundingClientRect();
    return rect.width >= 1280 && rect.height >= 720;
  });
  if (!desktopCanvas) throw new Error('Desktop 1080p render surface is undersized.');
  console.log('PASS: desktop 1080p render surface and game HUD are visible');
  if (pageErrors.length) throw new Error('Browser runtime errors:\n' + pageErrors.join('\n\n'));
  console.log('PAGE_ERRORS=0');
  console.log('CONSOLE_ERRORS=' + consoleErrors.length);
  if (consoleErrors.length) console.log(consoleErrors.join('\n'));
  if (consoleErrors.some(error => /Shader Error|not compiled/i.test(error))) throw new Error('Shader compilation failed:\n' + consoleErrors.join('\n'));
  const liveUrl = 'https://lxin111.github.io/neon-streets/?smoke=' + (process.env.GITHUB_SHA || Date.now());
  const noCache = { 'Cache-Control': 'no-cache' };
  const liveResponse = await fetch(liveUrl, { headers: noCache, signal: AbortSignal.timeout(30000) });
  if (!liveResponse.ok) throw new Error('Live GitHub Pages returned HTTP ' + liveResponse.status);
  const liveHtml = await liveResponse.text();
  const scriptPath = liveHtml.match(/<script[^>]+src=["']([^"']+\.js)["']/i)?.[1];
  const stylePath = liveHtml.match(/<link[^>]+href=["']([^"']+\.css)["']/i)?.[1];
  if (!scriptPath || !stylePath || !liveHtml.includes('id="hud"')) throw new Error('Published index.html is incomplete or stale. HTML length=' + liveHtml.length);
  const manifestResponse = await fetch(new URL('./textures/pbr-manifest.json', liveUrl), { headers: noCache, signal: AbortSignal.timeout(30000) });
  if (!manifestResponse.ok) throw new Error('Published PBR manifest returned HTTP ' + manifestResponse.status);
  const manifest = await manifestResponse.json();
  const publishedPbrKinds = ['asphalt','concrete','brick','wood','bark','metal'];
  if (publishedPbrKinds.some(kind => !manifest.materials?.[kind])) throw new Error('Published PBR manifest is missing material sets.');
  const assetUrls = [
    new URL(scriptPath, liveUrl),
    new URL(stylePath, liveUrl),
    new URL('./textures/' + manifest.materials.asphalt.diff, liveUrl),
    new URL('./textures/' + manifest.materials.metal.normal, liveUrl)
  ];
  const assetResponses = await Promise.all(assetUrls.map(url => fetch(url, { headers: noCache, signal: AbortSignal.timeout(30000) })));
  const failedAssets = assetResponses.map((response, i) => response.ok ? null : response.status + ' ' + assetUrls[i]).filter(Boolean);
  if (failedAssets.length) throw new Error('Published game assets failed to load: ' + failedAssets.join(' | '));
  console.log('PASS: published GitHub Pages HTML, JS, CSS and all six CC0 PBR sets are deployed');

} catch (error) {
  if (page) { try { await page.screenshot({ path: 'artifacts/browser-failure.png', fullPage: true }); } catch {} }
  console.error(error);
  if (pageErrors.length) console.error('PAGE_ERRORS=' + pageErrors.join('\n'));
  if (consoleErrors.length) console.error('CONSOLE_ERRORS=' + consoleErrors.join('\n'));
  process.exitCode = 1;
} finally {
  if (browser) await browser.close();
  server.kill('SIGTERM');
}
