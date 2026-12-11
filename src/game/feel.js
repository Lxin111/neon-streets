import * as THREE from 'three';

const clamp01 = value => Math.max(0, Math.min(1, value));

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

    this.trailLife = 0;
    this.trailMax = .2;
    this.trailDir = 1;

    this.damageNumbers = [];
    this.sparks = [];
    this.sparkTexture = this.createSparkTexture();
    this.createDom();
    this.createTrail();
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

  createTrail() {
    this.trailGroup = new THREE.Group();
    this.trailGroup.position.set(.5, -.26, -.8);
    this.trailGroup.rotation.z = -.4;
    this.trailGroup.visible = false;
    this.camera.add(this.trailGroup);

    this.trailMaterial = new THREE.MeshBasicMaterial({
      color: '#8ff8ff',
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthTest: false,
      depthWrite: false,
      side: THREE.DoubleSide
    });
    this.trailGlowMaterial = new THREE.MeshBasicMaterial({
      color: '#8ff8ff',
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthTest: false,
      depthWrite: false,
      side: THREE.DoubleSide
    });

    const trailGeometry = new THREE.RingGeometry(.3, .42, 40, 1, -.18, 1.5);
    this.trailMesh = new THREE.Mesh(trailGeometry, this.trailMaterial);
    this.trailMesh.renderOrder = 40;
    this.trailGroup.add(this.trailMesh);

    const glowGeometry = new THREE.RingGeometry(.27, .47, 40, 1, -.22, 1.58);
    this.trailGlow = new THREE.Mesh(glowGeometry, this.trailGlowMaterial);
    this.trailGlow.renderOrder = 39;
    this.trailGroup.add(this.trailGlow);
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
    const strength = Math.max(.5, Math.min(2.4, Number(power) || 1));
    this.trailLife = this.trailMax = .12 + strength * .05;
    this.trailDir *= -1;
    this.trailMaterial.color.set(color);
    this.trailGlowMaterial.color.set(color);
    this.trailMesh.rotation.z = this.trailDir * -1.05;
    this.trailGlow.rotation.z = this.trailMesh.rotation.z - .05;
    this.trailGroup.visible = true;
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
    if (amount > 0) this.spawnSpark(this.camera.position.clone().add(new THREE.Vector3(0, 0, -1.2)), '#ff334d', 1.1);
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

  update(dt, raw = dt) {
    this.trauma = Math.max(0, this.trauma - raw * 1.45);
    this.flashAlpha = Math.max(0, this.flashAlpha - raw * 3.4);
    this.damageVignette = Math.max(0, this.damageVignette - raw * 1.15);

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

    if (this.trailLife > 0) {
      this.trailLife = Math.max(0, this.trailLife - raw);
      const progress = 1 - this.trailLife / this.trailMax;
      const eased = 1 - Math.pow(1 - progress, 3);
      const fade = Math.sin(Math.min(1, progress) * Math.PI);
      this.trailMesh.rotation.z = this.trailDir * (-.85 + eased * 1.7);
      this.trailGlow.rotation.z = this.trailMesh.rotation.z - .05;
      this.trailMaterial.opacity = fade * .58;
      this.trailGlowMaterial.opacity = fade * .16;
      this.trailMesh.scale.setScalar(.96 + eased * .18);
      this.trailGlow.scale.setScalar(.98 + eased * .22);
      if (this.trailLife <= 0) this.trailGroup.visible = false;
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
