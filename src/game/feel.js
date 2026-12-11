import * as THREE from 'three';

const clamp01 = value => Math.max(0, Math.min(1, value));
const TRAIL_SEGMENTS = 18;
const TRAIL_BASE = new THREE.Vector3();
const TRAIL_TIP = new THREE.Vector3();

/**
 * A ribbon that follows the actual blade transform each frame. Unlike a
 * fixed crescent overlay, this produces a trail that matches the swing,
 * shortens naturally and never blocks the whole screen.
 */
class BladeTrail {
  constructor(feel, texture) {
    this.camera = feel.camera;
    this.maxAge = .095;
    this.samples = [];
    this.geometry = new THREE.BufferGeometry();
    const positions = new Float32Array(TRAIL_SEGMENTS * 2 * 3);
    const uvs = new Float32Array(TRAIL_SEGMENTS * 2 * 2);
    const indices = [];
    for (let i = 0; i < TRAIL_SEGMENTS - 1; i++) {
      const a = i * 2;
      indices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
    const positionAttribute = new THREE.BufferAttribute(positions, 3);
    const uvAttribute = new THREE.BufferAttribute(uvs, 2);
    positionAttribute.setUsage(THREE.DynamicDrawUsage);
    uvAttribute.setUsage(THREE.DynamicDrawUsage);
    this.geometry.setAttribute('position', positionAttribute);
    this.geometry.setAttribute('uv', uvAttribute);
    this.geometry.setIndex(indices);
    this.material = new THREE.MeshBasicMaterial({
      map: texture,
      color: '#aefcff',
      transparent: true,
      opacity: .78,
      blending: THREE.AdditiveBlending,
      depthTest: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: false
    });
    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 39;
    this.mesh.visible = false;
    this.camera.add(this.mesh);
  }

  setColor(color) {
    this.material.color.set(color);
  }

  push(baseWorld, tipWorld) {
    this.samples.unshift({
      base: this.camera.worldToLocal(baseWorld.clone()),
      tip: this.camera.worldToLocal(tipWorld.clone()),
      age: 0
    });
    if (this.samples.length > TRAIL_SEGMENTS) this.samples.length = TRAIL_SEGMENTS;
  }

  update(dt) {
    for (const sample of this.samples) sample.age += dt;
    while (this.samples.length && this.samples[this.samples.length - 1].age > this.maxAge) {
      this.samples.pop();
    }
    const count = this.samples.length;
    if (count < 2) {
      this.mesh.visible = false;
      return;
    }
    this.mesh.visible = true;
    const positions = this.geometry.attributes.position.array;
    const uvs = this.geometry.attributes.uv.array;
    for (let i = 0; i < count; i++) {
      const sample = this.samples[i];
      const positionIndex = i * 6;
      positions[positionIndex] = sample.base.x;
      positions[positionIndex + 1] = sample.base.y;
      positions[positionIndex + 2] = sample.base.z;
      positions[positionIndex + 3] = sample.tip.x;
      positions[positionIndex + 4] = sample.tip.y;
      positions[positionIndex + 5] = sample.tip.z;
      const u = Math.max(0, 1 - sample.age / this.maxAge);
      const uvIndex = i * 4;
      uvs[uvIndex] = u;
      uvs[uvIndex + 1] = 0;
      uvs[uvIndex + 2] = u;
      uvs[uvIndex + 3] = 1;
    }
    this.geometry.attributes.position.needsUpdate = true;
    this.geometry.attributes.uv.needsUpdate = true;
    this.geometry.setDrawRange(0, (count - 1) * 6);
  }
}

/**
 * PC-first combat feedback layer:
 * hit-stop, camera shake, FOV punch, sword trail, hit markers,
 * floating damage numbers, impact flashes and player damage feedback.
 */
export class CombatFeel {
  constructor(game) {
    this.game = game;
    this.camera = game.camera;
    this.scene = game.scene;
    this.baseFov = this.camera.fov || 72;

    this.hitStop = 0;
    this.trauma = 0;
    this.fovKick = 0;
    this.flashAlpha = 0;
    this.flashColor = '#ffffff';
    this.damageVignette = 0;
    this.hitMarkerLife = 0;
    this.hitMarkerMax = .16;
    this.hitMarkerCrit = false;

    this.trailColor = '#8ff8ff';

    this.damageNumbers = [];
    this.sparks = [];
    this.sparkTexture = this.createSparkTexture();
    this.createDom();
    this.ribbon = new BladeTrail(this, this.createTrailTexture());
  }

  setBaseFov(fov) {
    const next = Number(fov);
    if (Number.isFinite(next)) this.baseFov = Math.max(40, Math.min(120, next));
  }

  createDom() {
    const hud = document.querySelector('#hud');
    if (!hud) return;

    this.screenVignetteEl = document.createElement('div');
    this.screenVignetteEl.id = 'screenVignette';
    hud.appendChild(this.screenVignetteEl);

    this.grainEl = document.createElement('div');
    this.grainEl.id = 'filmGrain';
    hud.appendChild(this.grainEl);

    this.flashEl = document.createElement('div');
    this.flashEl.id = 'impactFlash';
    hud.appendChild(this.flashEl);

    this.vignetteEl = document.createElement('div');
    this.vignetteEl.id = 'damageVignette';
    hud.appendChild(this.vignetteEl);

    this.hitMarkerEl = document.createElement('div');
    this.hitMarkerEl.id = 'hitMarker';
    this.hitMarkerEl.innerHTML = '<i></i><i></i><i></i><i></i>';
    hud.appendChild(this.hitMarkerEl);
  }

  createSparkTexture() {
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 128;
    const ctx = canvas.getContext('2d');
    const gradient = ctx.createRadialGradient(64, 64, 0, 64, 64, 62);
    gradient.addColorStop(0, 'rgba(255,255,255,1)');
    gradient.addColorStop(.22, 'rgba(255,255,255,.95)');
    gradient.addColorStop(.52, 'rgba(255,255,255,.32)');
    gradient.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 128, 128);
    ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = 'rgba(255,255,255,.9)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(64, 5); ctx.lineTo(64, 123);
    ctx.moveTo(5, 64); ctx.lineTo(123, 64);
    ctx.stroke();
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(20, 20); ctx.lineTo(108, 108);
    ctx.moveTo(108, 20); ctx.lineTo(20, 108);
    ctx.stroke();
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
  }

  createTrailTexture() {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 64;
    const ctx = canvas.getContext('2d');
    const alongTime = ctx.createLinearGradient(0, 0, 256, 0);
    alongTime.addColorStop(0, 'rgba(255,255,255,0)');
    alongTime.addColorStop(.24, 'rgba(255,255,255,.12)');
    alongTime.addColorStop(.6, 'rgba(255,255,255,.62)');
    alongTime.addColorStop(.9, 'rgba(255,255,255,1)');
    alongTime.addColorStop(1, 'rgba(255,255,255,.86)');
    ctx.fillStyle = alongTime;
    ctx.fillRect(0, 0, 256, 64);
    ctx.globalCompositeOperation = 'destination-in';
    const alongBlade = ctx.createLinearGradient(0, 0, 0, 64);
    alongBlade.addColorStop(0, 'rgba(255,255,255,.32)');
    alongBlade.addColorStop(.22, 'rgba(255,255,255,1)');
    alongBlade.addColorStop(.62, 'rgba(255,255,255,.82)');
    alongBlade.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = alongBlade;
    ctx.fillRect(0, 0, 256, 64);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
  }

  tick(raw) {
    this.hitStop = Math.max(0, this.hitStop - raw);
    return this.hitStop > 0 ? .06 : 1;
  }

  applyCamera(raw) {
    this.fovKick = THREE.MathUtils.damp(this.fovKick, 0, 9, raw);
    const targetFov = this.baseFov + this.fovKick;
    if (Math.abs(this.camera.fov - targetFov) > .02) {
      this.camera.fov = targetFov;
      this.camera.updateProjectionMatrix();
    }

    const shake = this.trauma * this.trauma;
    if (shake > .0001) {
      const t = performance.now() * .001;
      const nx = Math.sin(t * 39.7) + Math.sin(t * 67.1) * .5;
      const ny = Math.sin(t * 43.3 + 1.7) + Math.sin(t * 71.9) * .5;
      const nz = Math.sin(t * 31.1 + 3.1);
      this.camera.position.x += nx * .034 * shake;
      this.camera.position.y += ny * .029 * shake;
      this.camera.position.z += nz * .02 * shake;
      this.camera.rotation.z = nz * .027 * shake;
      this.camera.rotation.x += ny * .011 * shake;
    } else {
      this.camera.rotation.z = 0;
    }
  }

  slash(color = '#8ff8ff', power = 1) {
    this.trailColor = color || '#8ff8ff';
    this.ribbon.setColor(this.trailColor);
    this.slashPower = Math.max(.5, Math.min(2.4, Number(power) || 1));
  }

  hitMarker(crit = false) {
    this.hitMarkerLife = this.hitMarkerMax;
    this.hitMarkerCrit = !!crit;
    if (this.hitMarkerEl) this.hitMarkerEl.classList.toggle('crit', !!crit);
  }

  flash(color, alpha) {
    this.flashColor = color || '#ffffff';
    this.flashAlpha = Math.max(this.flashAlpha, clamp01(alpha));
  }

  enemyHit(position, damage, crit = false, killed = false) {
    const hitPosition = position.clone();
    hitPosition.y += 1.45;
    this.hitStop = Math.max(this.hitStop, killed ? .095 : crit ? .072 : .045);
    this.trauma = Math.min(1, this.trauma + (killed ? .48 : crit ? .3 : .16));
    this.fovKick = Math.max(this.fovKick, killed ? 2.2 : crit ? 1.6 : .85);
    this.hitMarker(crit);
    this.spawnDamageNumber(hitPosition, damage, crit);
    this.spawnSpark(hitPosition, crit ? '#ffd45c' : '#a9fbff', crit ? 1.25 : .78);
    if (killed) {
      this.flash('#ffd45c', .16);
      this.spawnSpark(hitPosition, '#ff9d3c', 1.7);
    }
  }

  playerHit(amount = 0) {
    this.damageVignette = Math.min(1, this.damageVignette + .62);
    this.trauma = Math.min(1, this.trauma + .58);
    this.fovKick = Math.min(this.fovKick, -1.6);
    this.hitStop = Math.max(this.hitStop, .035);
    this.flash('#ff2338', .14);
    // Do not spawn a hit spark here. This used to appear 1.2m in front of the
    // camera, where its additive cross texture covered most of the screen.
  }

  bossPhase() {
    this.hitStop = Math.max(this.hitStop, .12);
    this.trauma = Math.min(1, this.trauma + .85);
    this.fovKick = Math.max(this.fovKick, 3.2);
    this.flash('#ff3355', .26);
    this.hitMarker(true);
  }

  parry(position) {
    const point = position.clone();
    point.y += 1.3;
    this.hitStop = Math.max(this.hitStop, .105);
    this.trauma = Math.min(1, this.trauma + .3);
    this.fovKick = Math.max(this.fovKick, 1.2);
    this.flash('#8ffcff', .24);
    this.hitMarker(true);
    this.spawnSpark(point, '#b9ffff', 1.5);
    this.spawnSpark(point, '#37e9ff', 1.05);
  }

  block(position) {
    const point = position.clone();
    point.y += 1.2;
    this.hitStop = Math.max(this.hitStop, .028);
    this.trauma = Math.min(1, this.trauma + .16);
    this.flash('#8ffcff', .07);
    this.spawnSpark(point, '#9ffcff', .7);
  }

  spawnDamageNumber(position, damage, crit) {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 128;
    const ctx = canvas.getContext('2d');
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.font = crit ? '900 78px Arial, sans-serif' : '800 64px Arial, sans-serif';
    ctx.lineWidth = crit ? 11 : 9;
    ctx.strokeStyle = 'rgba(2,8,14,.92)';
    const label = String(Math.max(1, Math.round(Number(damage) || 0)));
    ctx.strokeText(label, 128, crit ? 54 : 62);
    ctx.fillStyle = crit ? '#ffd45c' : '#effdff';
    ctx.fillText(label, 128, crit ? 54 : 62);
    if (crit) {
      ctx.font = '800 22px Arial, sans-serif';
      ctx.lineWidth = 6;
      ctx.strokeStyle = 'rgba(2,8,14,.9)';
      ctx.strokeText('CRITICAL', 128, 103);
      ctx.fillStyle = '#ff9d2e';
      ctx.fillText('CRITICAL', 128, 103);
    }

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    const material = new THREE.SpriteMaterial({
      map: texture,
      transparent: true,
      depthTest: false,
      depthWrite: false
    });
    const sprite = new THREE.Sprite(material);
    sprite.renderOrder = 50;
    sprite.position.copy(position);
    sprite.position.x += (Math.random() - .5) * .34;
    sprite.position.z += (Math.random() - .5) * .34;
    const width = crit ? 1.55 : 1.05;
    const height = crit ? .78 : .53;
    sprite.scale.set(width, height, 1);
    this.scene.add(sprite);
    this.damageNumbers.push({
      sprite,
      texture,
      material,
      life: .92,
      maxLife: .92,
      startX: sprite.position.x,
      startY: sprite.position.y,
      driftX: (Math.random() - .5) * .5,
      width,
      height
    });
  }

  spawnSpark(position, color, size = 1) {
    let spark = this.sparks.find(item => !item.active);
    if (!spark) {
      const material = new THREE.SpriteMaterial({
        map: this.sparkTexture,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthTest: false,
        depthWrite: false
      });
      const sprite = new THREE.Sprite(material);
      sprite.visible = false;
      sprite.renderOrder = 45;
      this.scene.add(sprite);
      spark = { sprite, material, active: false, life: 0, maxLife: .14, baseScale: 1 };
      this.sparks.push(spark);
    }
    spark.active = true;
    spark.life = spark.maxLife = .13;
    spark.baseScale = size;
    spark.sprite.visible = true;
    spark.sprite.position.copy(position);
    spark.sprite.scale.setScalar(size);
    spark.material.color.set(color);
    spark.material.opacity = 1;
  }

  updateBladeTrail(dt) {
    const game = this.game;
    const inner = game.fpWeaponInner;
    const swinging = (game.attackTime > 0 || game.iaidoTime > 0) && game.activeWeapon !== 'ak';
    if (swinging && inner && game.fpWeapon?.visible !== false) {
      game.camera.updateMatrixWorld();
      inner.updateWorldMatrix(true, false);
      TRAIL_BASE.set(.43, -.58, -1.02);
      TRAIL_TIP.set(.43, .56, -1.02);
      inner.localToWorld(TRAIL_BASE);
      inner.localToWorld(TRAIL_TIP);
      this.ribbon.push(TRAIL_BASE, TRAIL_TIP);
    }
    this.ribbon.update(dt);
    this.ribbon.material.opacity = .58 + Math.min(1, (this.slashPower || 1) / 2.4) * .34;
  }

  update(dt, raw = dt) {
    this.trauma = Math.max(0, this.trauma - raw * 1.45);
    this.flashAlpha = Math.max(0, this.flashAlpha - raw * 3.4);
    this.damageVignette = Math.max(0, this.damageVignette - raw * 1.15);
    this.updateBladeTrail(dt);

    if (this.flashEl) {
      this.flashEl.style.backgroundColor = this.flashColor;
      this.flashEl.style.opacity = this.flashAlpha.toFixed(3);
    }

    const hpRatio = Number.isFinite(this.game.maxHp) && this.game.maxHp > 0
      ? clamp01(this.game.hp / this.game.maxHp)
      : 1;
    const lowHealth = clamp01((.32 - hpRatio) / .32);
    const heartbeat = lowHealth > 0
      ? lowHealth * (.1 + .055 * Math.sin(performance.now() * .0045))
      : 0;
    if (this.vignetteEl) {
      this.vignetteEl.style.opacity = Math.max(this.damageVignette, heartbeat).toFixed(3);
    }

    if (this.hitMarkerEl) {
      if (this.hitMarkerLife > 0) {
        this.hitMarkerLife = Math.max(0, this.hitMarkerLife - raw);
        const alpha = this.hitMarkerLife / this.hitMarkerMax;
        const pop = 1 + (1 - alpha) * .5;
        this.hitMarkerEl.style.opacity = alpha.toFixed(3);
        this.hitMarkerEl.style.transform = 'translate(-50%,-50%) scale(' + pop.toFixed(3) + ') rotate(' + ((1 - alpha) * 16).toFixed(2) + 'deg)';
      } else {
        this.hitMarkerEl.style.opacity = '0';
      }
    }

    for (let i = this.damageNumbers.length - 1; i >= 0; i--) {
      const number = this.damageNumbers[i];
      number.life -= dt;
      const progress = 1 - number.life / number.maxLife;
      number.sprite.position.y = number.startY + progress * 1.35;
      number.sprite.position.x = number.startX + Math.sin(progress * Math.PI) * number.driftX;
      number.material.opacity = Math.min(1, number.life / number.maxLife * 2.2);
      const pop = 1 + Math.max(0, .28 - progress * 1.8);
      number.sprite.scale.set(number.width * pop, number.height * pop, 1);
      if (number.life <= 0) {
        this.scene.remove(number.sprite);
        number.material.dispose();
        number.texture.dispose();
        this.damageNumbers.splice(i, 1);
      }
    }

    for (const spark of this.sparks) {
      if (!spark.active) continue;
      spark.life -= dt;
      const progress = 1 - spark.life / spark.maxLife;
      const scale = spark.baseScale * (.75 + progress * 1.4);
      spark.sprite.scale.setScalar(scale);
      spark.material.opacity = Math.max(0, 1 - progress);
      if (spark.life <= 0) {
        spark.active = false;
        spark.sprite.visible = false;
      }
    }
  }
}
