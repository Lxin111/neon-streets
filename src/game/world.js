import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import {EnvironmentSystem} from './environment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { SSAOPass } from 'three/addons/postprocessing/SSAOPass.js';


const yieldToUI = () => new Promise(resolve => {
  let finished = false;
  const finish = () => { if (finished) return; finished = true; resolve(); };
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(finish);
  setTimeout(finish, 40);
});

// Reuse immutable materials and box geometries: the city contains thousands of facade details.
const materialCache = new Map();
const cityCube = new THREE.BoxGeometry(1,1,1);
// Boxes are collected and emitted as InstancedMesh batches to avoid thousands of draw calls.
const batchesByGroup = new WeakMap();
let pbrTextureSets = {};
function streetWear(ctx,kind,size,rand){
 ctx.save();ctx.scale(size/1024,size/1024);
 if(kind==='asphalt'){
  for(let j=0;j<6;j++){
   const x=120+rand()*760,y=100+rand()*820;
   ctx.fillStyle='rgba(15,22,29,.18)';ctx.strokeStyle='rgba(9,12,17,.33)';ctx.lineWidth=2;
   ctx.beginPath();ctx.moveTo(x-63,y-27);ctx.lineTo(x+42,y-33);ctx.lineTo(x+54,y+27);ctx.lineTo(x-54,y+24);ctx.closePath();ctx.fill();ctx.stroke();
   const oil=ctx.createRadialGradient(x,y,2,x,y,51);oil.addColorStop(0,'rgba(8,17,24,.42)');oil.addColorStop(.66,'rgba(61,49,88,.12)');oil.addColorStop(1,'rgba(47,115,125,0)');ctx.fillStyle=oil;ctx.fillRect(x-52,y-52,104,104);
  }
  for(let i=0;i<7800;i++){ctx.fillStyle=rand()<.5?'rgba(229,221,197,.24)':'rgba(9,15,18,.37)';ctx.fillRect(rand()*1024,rand()*1024,.5+rand()*1.7,.5+rand());}
  for(const x of [198,490,711])for(let j=0;j<6;j++){
   const dx=x+j*3;ctx.strokeStyle='rgba(9,11,17,.17)';ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(dx,102);ctx.bezierCurveTo(dx+18,260,dx-25,515,dx+85,865);ctx.stroke();
  }
 }else if(!['concrete','brick','metal'].includes(kind)){ctx.restore();return;}
 for(let i=0;i<29;i++){
  let x=rand()*1024,y=rand()*1024;ctx.beginPath();ctx.moveTo(x,y);
  for(let k=0;k<7;k++){x+=rand()*28-13;y+=rand()*15;ctx.lineTo(x,y);}
  ctx.lineWidth=.45+rand()*1.25;ctx.strokeStyle='rgba(6,13,18,.32)';ctx.stroke();
  if(kind!=='asphalt'){
   const run=ctx.createLinearGradient(x,y,x,y+134);run.addColorStop(0,'rgba(44,37,26,.22)');run.addColorStop(1,'rgba(13,17,17,0)');ctx.fillStyle=run;ctx.fillRect(x,y,2+rand()*14,135);
   ctx.fillStyle='rgba(208,202,188,.22)';for(let p=0;p<6;p++)ctx.fillRect(x+rand()*10,y+rand()*6,1+rand()*4,1.5);
  }
 }
 ctx.restore();
}
function weatheredPbrDiffuse(sourceTexture, kind) {
  const source = sourceTexture?.image;
  if (!source) return sourceTexture;
  const width=source.width,height=source.height;
  if(kind==='wood'||kind==='bark')return sourceTexture;
  const canvas = document.createElement('canvas');
  canvas.width = width; canvas.height = height;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(source, 0, 0, width, height);
  let state = kind.split('').reduce((n, ch) => (n * 33 + ch.charCodeAt(0)) >>> 0, 17);
  const rand = () => { state = (state * 1664525 + 1013904223) >>> 0; return state / 4294967296; };
  if (kind === 'asphalt') {
    ctx.globalCompositeOperation = 'multiply';
    for (let i = 0; i < 26; i++) {
      const x = rand() * width, y = rand() * height, rx = width * (.012 + rand() * .035), ry = height * (.006 + rand() * .018);
      const stain = ctx.createRadialGradient(x, y, 1, x, y, Math.max(rx, ry));
      stain.addColorStop(0, 'rgba(90,98,102,.28)'); stain.addColorStop(1, 'rgba(170,176,178,1)');
      ctx.fillStyle = stain; ctx.beginPath(); ctx.ellipse(x, y, rx, ry, rand() * Math.PI, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalCompositeOperation = 'source-over';
    for (let i = 0; i < 80; i++) {
      const x = rand() * width, y = rand() * height;
      ctx.strokeStyle = 'rgba(8,13,17,.12)'; ctx.lineWidth = 1 + rand() * 2;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + 8 + rand() * 38, y + (rand() - .5) * 3); ctx.stroke();
    }
  } else if (kind === 'concrete' || kind === 'brick') {
    ctx.globalCompositeOperation = 'multiply';
    const grime = ctx.createLinearGradient(0, 0, 0, height);
    grime.addColorStop(0, 'rgba(112,122,128,.2)'); grime.addColorStop(.08, 'rgba(190,194,194,.98)');
    grime.addColorStop(.65, 'rgba(245,245,242,1)'); grime.addColorStop(1, 'rgba(190,198,200,.98)');
    ctx.fillStyle = grime; ctx.fillRect(0, 0, width, height);
    for (let i = 0; i < 58; i++) {
      const x = rand() * width, y = rand() * height, streakW = 2 + rand() * Math.max(3, width * .008), streakH = height * (.035 + rand() * .22);
      const streak = ctx.createLinearGradient(x, y, x + streakW, y + streakH);
      streak.addColorStop(0, 'rgba(52,61,67,.12)'); streak.addColorStop(1, 'rgba(52,61,67,0)');
      ctx.fillStyle = streak; ctx.fillRect(x, y, streakW, streakH);
    }
    ctx.globalCompositeOperation = 'source-over';
    for (let i = 0; i < 100; i++) {
      const x = rand() * width, y = rand() * height, r = 1 + rand() * 5;
      ctx.fillStyle = 'rgba(30,38,42,.08)'; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    }
  } else if (kind === 'metal') {
    ctx.globalCompositeOperation = 'multiply';
    for (let i = 0; i < 42; i++) {
      const x = rand() * width, y = rand() * height, len = 8 + rand() * 75;
      ctx.strokeStyle = rand() > .5 ? 'rgba(74,43,28,.22)' : 'rgba(18,28,34,.18)';
      ctx.lineWidth = .5 + rand() * 2; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + len, y + (rand() - .5) * 4); ctx.stroke();
    }
  }
  streetWear(ctx,kind,width,rand);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.copy(sourceTexture.repeat);
  texture.anisotropy=sourceTexture.anisotropy;
  texture.needsUpdate = true;
  return texture;
}

async function loadPbrTextureSets(renderer,onProgress=()=>{}) {
  const preset=localStorage.getItem('ns_quality')||'high';
  const cap=Math.min(renderer.capabilities.maxTextureSize,renderer.softwareRenderer||preset==='performance'?1024:preset==='balanced'?2048:4096);
  const aniso=Math.min(renderer.capabilities.getMaxAnisotropy(),cap===4096?8:4);
  let upload=Promise.resolve();
  async function decode(job){
    const path=import.meta.env.BASE_URL+'textures/'+job.filename;
    const limit=Math.min(cap,job.mapKind==='diff'||job.mapKind==='normal'?4096:1024);
    if(typeof createImageBitmap==='function'){
      const response=await fetch(path,{signal:AbortSignal.timeout(14500)});
      if(!response.ok)throw Error('texture HTTP '+response.status);
      const blob=await response.blob();
      // Diffuse maps go through Canvas in upright orientation. Other maps need GPU-oriented pixels.
      const bake=job.mapKind==='diff'&&!['bark','wood'].includes(job.kind);
      const opts={colorSpaceConversion:'none',imageOrientation:bake?'none':'flipY',premultiplyAlpha:'none'};
      let bitmap=await createImageBitmap(blob,opts);
      if(bitmap.width>limit){const h=Math.max(1,Math.round(bitmap.height*limit/bitmap.width));bitmap.close();bitmap=await createImageBitmap(blob,{...opts,resizeWidth:limit,resizeHeight:h,resizeQuality:'high'});}
      const texture=new THREE.Texture(bitmap);texture.flipY=false;texture.needsUpdate=true;return texture;
    }
    return new THREE.TextureLoader().loadAsync(path);
  }
  try {
    const manifestSignal = typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(12000) : undefined;
    const response = await fetch(`${import.meta.env.BASE_URL}textures/pbr-manifest.json?v=2`, { cache: 'force-cache', signal: manifestSignal });
    if (!response.ok) { onProgress(5, '扫描材质不可用，使用程序化材质…'); return; }
    const manifest = await response.json();
    const mapKinds = ['diff', 'normal', 'rough', 'height', 'metal'];
    const jobs = [];
    for (const [kind, files] of Object.entries(manifest.materials || {})) {
      for(const mapKind of mapKinds){
        if(!files[mapKind]||(mapKind==='height'&&files.normal))continue;
        jobs.push({kind,mapKind,filename:files[mapKind]});
      }
    }
    const total = jobs.length;
    onProgress(3.2, `正在载入扫描材质 0/${total}…`);
    let done = 0;
    // Load every map in parallel, but never let one stalled request hold the
    // whole game hostage: each texture gets a hard timeout and its own progress
    // tick so the loading bar keeps moving instead of freezing at 3%.
    const results = new Array(jobs.length);
    let nextJob = 0;
    const loadWorker = async () => {
      while (nextJob < jobs.length) {
        const index = nextJob++;
        const job = jobs[index];
        let timer;
        try {
          const texture = await Promise.race([
            decode(job),
            new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('texture timeout: ' + job.filename)), 15000); })
          ]);
          texture.colorSpace = job.mapKind === 'diff' ? THREE.SRGBColorSpace : THREE.NoColorSpace;
          texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
          texture.anisotropy=aniso;
          // One upload per frame, with network and decoding continuing in parallel.
          const ready=upload.then(async()=>{
            await yieldToUI();
            const map=job.mapKind==='diff'?weatheredPbrDiffuse(texture,job.kind):texture;
            if(map!==texture){texture.image.close?.();texture.dispose();}
            renderer.initTexture(map);
            results[index]={kind:job.kind,mapKind:job.mapKind,texture:map};
          });
          upload=ready.catch(()=>{});await ready;
        } catch (error) {
          console.warn('PBR map unavailable, falling back for this map: ' + job.filename, error);
          results[index] = null;
        } finally {
          clearTimeout(timer);
          done++;
          onProgress(3.2 + (done / Math.max(1, total)) * 6.3, `正在载入扫描材质 ${done}/${total}…`);
        }
      }
    };
    // Limit concurrent image decode and GPU uploads to avoid startup stalls.
    await Promise.all(Array.from({ length: Math.min(cap===4096?2:3, jobs.length) }, () => loadWorker()));
    const sets = {};
    for (const result of results) {
      if (!result) continue;
      (sets[result.kind] ||= {})[result.mapKind] = result.texture;
    }
    for (const [kind, maps] of Object.entries(sets)) {
      const repeatX=kind==='bark'?1.2:kind==='asphalt'?3.4:2.2,repeatY=kind==='bark'?2.8:2.2;
      for (const texture of Object.values(maps)) texture.repeat.set(repeatX, repeatY);
    }
    pbrTextureSets=Object.fromEntries(Object.entries(sets).filter(([,maps])=>maps.diff));
    onProgress(10,'扫描材质已分帧上传');
  } catch (error) {
    pbrTextureSets = {};
    console.warn('Poly Haven PBR 材质不可用，使用程序化纹理回退。', error);
    onProgress(5, '扫描材质不可用，使用程序化材质…');
  }
}

const mat = (color, roughness = .8, metalness = 0) => {
  const key = [color, roughness, metalness].join('|');
  if (!materialCache.has(key)) materialCache.set(key, new THREE.MeshStandardMaterial({ color, roughness, metalness }));
  return materialCache.get(key);
};
const glowMat = (color, roughness, metalness, emissive, intensity) => {
  const key = [color, roughness, metalness, emissive, intensity].join('|');
  if (!materialCache.has(key)) materialCache.set(key, new THREE.MeshStandardMaterial({ color, roughness, metalness, emissive, emissiveIntensity: intensity }));
  return materialCache.get(key);
};
function detailedSurface(color,kind='concrete',seed=1,roughness=.82,metalness=0){
  const key=[color,kind,seed%3,roughness,metalness].join('|');if(materialCache.has(key))return materialCache.get(key);
  const pbr=pbrTextureSets[kind]||(kind==='brick'?pbrTextureSets.concrete:null);
  if(pbr?.diff){
    const cloneMap=source=>source||null;
    const MaterialClass=kind==='asphalt'?THREE.MeshPhysicalMaterial:THREE.MeshStandardMaterial;
    const material=new MaterialClass({color:new THREE.Color(color),map:cloneMap(pbr.diff),normalMap:cloneMap(pbr.normal),roughnessMap:cloneMap(pbr.rough),bumpMap:cloneMap(pbr.height),metalnessMap:cloneMap(pbr.metal),normalScale:new THREE.Vector2(kind==='asphalt'?.92:.96,kind==='asphalt'?.92:.96),bumpScale:kind==='asphalt'?.034:kind==='metal'?.012:.018,roughness,metalness,...(kind==='asphalt'?{clearcoat:.28,clearcoatRoughness:.22}: {})});
    materialCache.set(key,material);return material;
  }
  const size=512,canvas=document.createElement('canvas');canvas.width=canvas.height=size;const ctx=canvas.getContext('2d');ctx.fillStyle=color;ctx.fillRect(0,0,size,size);
  let state=(seed>>>0)||1;const rand=()=>{state=(state*1664525+1013904223)>>>0;return state/4294967296;};
  const img=ctx.getImageData(0,0,size,size),data=img.data;
  for(let i=0;i<data.length;i+=4){const n=(rand()-.5)*(kind==='asphalt'?54:kind==='bark'?48:kind==='foliage'?68:kind==='metal'?25:42);data[i]=THREE.MathUtils.clamp(data[i]+n,0,255);data[i+1]=THREE.MathUtils.clamp(data[i+1]+n,0,255);data[i+2]=THREE.MathUtils.clamp(data[i+2]+n,0,255);}ctx.putImageData(img,0,0);
  if(kind==='asphalt'){
    // Aggregate, tyre scuff, patched repairs and thin oil films give the road
    // several readable scales of detail instead of uniform procedural noise.
    for(let i=0;i<4200;i++){const x=rand()*size,y=rand()*size,r=.25+rand()*2.1;ctx.fillStyle=rand()>.5?'rgba(225,226,216,.14)':'rgba(5,10,14,.26)';ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);ctx.fill();}
    for(let i=0;i<22;i++){const x=rand()*size,y=rand()*size,rx=12+rand()*42,ry=5+rand()*19;ctx.fillStyle=rand()>.5?'rgba(8,13,17,.24)':'rgba(105,113,112,.12)';ctx.beginPath();ctx.ellipse(x,y,rx,ry,rand()*Math.PI,0,Math.PI*2);ctx.fill();}
    for(let i=0;i<14;i++){const x=rand()*size,y=rand()*size;ctx.strokeStyle='rgba(4,8,12,.22)';ctx.lineWidth=2+rand()*5;ctx.beginPath();ctx.moveTo(x,y);ctx.bezierCurveTo(x+28,y+6,x+54,y-7,x+92,y+5);ctx.stroke();}
    ctx.strokeStyle='rgba(8,12,15,.48)';ctx.lineWidth=1.5;for(let i=0;i<24;i++){let x=rand()*size,y=rand()*size;ctx.beginPath();ctx.moveTo(x,y);for(let k=0;k<5;k++){x+=(rand()-.5)*45;y+=rand()*28;ctx.lineTo(x,y);}ctx.stroke();}
    ctx.fillStyle='rgba(205,210,204,.14)';for(let i=0;i<60;i++){ctx.fillRect(rand()*size,rand()*size,2+rand()*12,1);}
  }else if(kind==='concrete'||kind==='brick'){
    // Concrete gets subtle water run-off, soot at panel joints, chipped edges
    // and hairline cracks. The low opacity keeps it natural at street distance.
    const grime=ctx.createLinearGradient(0,0,0,size);grime.addColorStop(0,'rgba(5,11,16,.18)');grime.addColorStop(.12,'rgba(5,11,16,.035)');grime.addColorStop(.82,'rgba(5,11,16,0)');grime.addColorStop(1,'rgba(5,11,16,.12)');ctx.fillStyle=grime;ctx.fillRect(0,0,size,size);
    for(let i=0;i<34;i++){const x=rand()*size,y=rand()*size,w=3+rand()*18,h=22+rand()*120;ctx.fillStyle=rand()>.5?'rgba(7,13,18,.09)':'rgba(190,190,176,.07)';ctx.fillRect(x,y,w,h);}
    for(let i=0;i<14;i++){const x=rand()*size,y=rand()*size,r=8+rand()*28;const stain=ctx.createRadialGradient(x,y,1,x,y,r);stain.addColorStop(0,'rgba(5,10,14,.13)');stain.addColorStop(1,'rgba(5,10,14,0)');ctx.fillStyle=stain;ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);ctx.fill();}
    ctx.strokeStyle='rgba(17,25,30,.24)';ctx.lineWidth=2;for(let i=0;i<20;i++){const x=rand()*size,y=rand()*size;ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x+(rand()-.5)*100,y+(rand()-.5)*85);ctx.stroke();}
    for(let i=0;i<210;i++){ctx.fillStyle=rand()>.5?'rgba(245,245,232,.16)':'rgba(10,16,20,.19)';ctx.fillRect(rand()*size,rand()*size,2+rand()*8,2+rand()*6);}
    ctx.strokeStyle='rgba(12,20,26,.25)';ctx.lineWidth=3;for(let y=128;y<size;y+=128){ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(size,y);ctx.stroke();}
  }else if(kind==='wood'){
    for(let i=0;i<95;i++){const y=rand()*size;ctx.strokeStyle=rand()>.5?'rgba(25,14,8,.2)':'rgba(235,190,125,.17)';ctx.lineWidth=.5+rand()*3;ctx.beginPath();ctx.moveTo(0,y);ctx.bezierCurveTo(130,y+(rand()-.5)*18,360,y+(rand()-.5)*18,size,y+(rand()-.5)*10);ctx.stroke();}
    for(let i=0;i<18;i++){ctx.strokeStyle='rgba(25,16,10,.25)';ctx.beginPath();ctx.ellipse(rand()*size,rand()*size,4+rand()*18,2+rand()*7,rand(),0,Math.PI*2);ctx.stroke();}
  }else if(kind==='bark'){
    for(let i=0;i<180;i++){const x=rand()*size;ctx.strokeStyle=rand()>.5?'rgba(20,12,8,.3)':'rgba(205,155,105,.2)';ctx.lineWidth=1+rand()*5;ctx.beginPath();ctx.moveTo(x,0);ctx.bezierCurveTo(x+(rand()-.5)*15,150,x+(rand()-.5)*15,350,x+(rand()-.5)*20,size);ctx.stroke();}
  }else if(kind==='foliage'){
    for(let i=0;i<3000;i++){ctx.fillStyle=rand()>.48?'rgba(160,205,112,.2)':'rgba(8,35,20,.22)';ctx.beginPath();ctx.ellipse(rand()*size,rand()*size,1+rand()*5,1+rand()*9,rand()*Math.PI,0,Math.PI*2);ctx.fill();}
  }else if(kind==='metal'){
    ctx.strokeStyle='rgba(235,250,255,.16)';ctx.lineWidth=2;for(let y=0;y<size;y+=32){ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(size,y);ctx.stroke();}
    ctx.fillStyle='rgba(0,0,0,.22)';for(let y=18;y<size;y+=64)for(let x=18;x<size;x+=64){ctx.beginPath();ctx.arc(x,y,3,0,Math.PI*2);ctx.fill();}
  }
  streetWear(ctx,kind,size,rand);
  const map=new THREE.CanvasTexture(canvas);map.colorSpace=THREE.SRGBColorSpace;map.wrapS=map.wrapT=THREE.RepeatWrapping;map.repeat.set(kind==='bark'?1.2:kind==='asphalt'?3.4:2.2,kind==='bark'?2.8:2.2);map.anisotropy=16;
  const bumpCanvas=document.createElement('canvas');bumpCanvas.width=bumpCanvas.height=size;const bctx=bumpCanvas.getContext('2d');const source=ctx.getImageData(0,0,size,size),bump=bctx.createImageData(size,size);for(let i=0;i<source.data.length;i+=4){const v=(source.data[i]*.3+source.data[i+1]*.59+source.data[i+2]*.11);bump.data[i]=bump.data[i+1]=bump.data[i+2]=v;bump.data[i+3]=255;}bctx.putImageData(bump,0,0);
  const bumpMap=new THREE.CanvasTexture(bumpCanvas);bumpMap.wrapS=bumpMap.wrapT=THREE.RepeatWrapping;bumpMap.repeat.copy(map.repeat);bumpMap.anisotropy=16;
  const normalData=new Uint8Array(size*size*4),heightAt=(x,y)=>{const px=(y*size+x)*4;return bump.data[px]/255;},normalStrength=kind==='asphalt'?3.8:kind==='metal'?1.8:3.1;
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){const dx=(heightAt((x+1)%size,y)-heightAt((x+size-1)%size,y))*normalStrength,dy=(heightAt(x,(y+1)%size)-heightAt(x,(y+size-1)%size))*normalStrength,nx=-dx,ny=-dy,nz=1,len=Math.hypot(nx,ny,nz)||1,idx=(y*size+x)*4;normalData[idx]=Math.round((nx/len*.5+.5)*255);normalData[idx+1]=Math.round((ny/len*.5+.5)*255);normalData[idx+2]=Math.round((nz/len*.5+.5)*255);normalData[idx+3]=255;}
  const normalMap=new THREE.DataTexture(normalData,size,size,THREE.RGBAFormat);normalMap.wrapS=normalMap.wrapT=THREE.RepeatWrapping;normalMap.repeat.copy(map.repeat);normalMap.needsUpdate=true;
  const MaterialClass=kind==='asphalt'?THREE.MeshPhysicalMaterial:THREE.MeshStandardMaterial;
  const material=new MaterialClass({color:'#ffffff',map,bumpMap,normalMap,normalScale:new THREE.Vector2(kind==='asphalt'?.58:.42,kind==='asphalt'?.58:.42),bumpScale:kind==='metal'?.02:kind==='foliage'?.025:kind==='asphalt'?.062:.04,roughness,roughnessMap:bumpMap,metalness,...(kind==='asphalt'?{clearcoat:.32,clearcoatRoughness:.2}: {})});materialCache.set(key,material);return material;
}
function box(w, h, d, material, x, y, z, group) {
  let batches=batchesByGroup.get(group);
  if(!batches){batches=new Map();batchesByGroup.set(group,batches);}
  const casts=h>.29&&Math.min(w,d)>.19&&Math.max(Math.abs(x),Math.abs(z))<55;
  const batchKey=material.uuid+'|'+Number(casts);
  let batch=batches.get(batchKey);
  if(!batch){batch={geometry:cityCube,material,casts,matrices:[]};batches.set(batchKey,batch);}
  batch.matrices.push(new THREE.Matrix4().makeScale(w,h,d).setPosition(x,y,z));
}

function makeUnevenRoadSurface(width, depth, segmentsX, segmentsZ, material, seed=1, strength=1) {
  const geometry = new THREE.PlaneGeometry(width, depth, segmentsX, segmentsZ);
  const position = geometry.attributes.position;
  const pits = [];
  let state = (seed >>> 0) || 1;
  const rand = () => { state = (state * 1664525 + 1013904223) >>> 0; return state / 4294967296; };
  for (let i = 0; i < 13; i++) pits.push({
    x: (rand() - .5) * width * .78,
    z: (rand() - .5) * depth * .82,
    rx: .42 + rand() * .78,
    rz: .48 + rand() * .95,
    depth: (.022 + rand() * .032) * strength
  });
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i), z = -position.getY(i);
    let h = strength * (.008 * Math.sin(x * .34 + seed) * Math.sin(z * .23 - seed * .7)
          + .005 * Math.sin(x * .81 + z * .29) * Math.cos(z * .53));
    for (const pit of pits) {
      const dx = (x - pit.x) / pit.rx, dz = (z - pit.z) / pit.rz;
      const r2 = dx * dx + dz * dz;
      if (r2 < 8) {
        const bowl = Math.exp(-r2 * 1.25);
        const rim = Math.exp(-Math.pow(Math.sqrt(r2) - 1.12, 2) * 8);
        h -= pit.depth * bowl;
        h += .006 * rim * strength;
      }
    }
    position.setZ(i, h);
  }
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  const surface = new THREE.Mesh(geometry, material);
  surface.rotation.x = -Math.PI / 2;
  surface.position.y = .066;
  surface.receiveShadow = true;
  surface.castShadow = false;
  surface.frustumCulled = true;
  surface.userData.terrainDetail = 'subtle-potholes';
  return surface;
}
function flushBoxBatches(group) {
  const batches = batchesByGroup.get(group);
  if (!batches) return;
  for (const { geometry, material, casts, matrices } of batches.values()) {
    const mesh = new THREE.InstancedMesh(geometry, material, matrices.length);
    for (let i = 0; i < matrices.length; i++) mesh.setMatrixAt(i, matrices[i]);
    mesh.instanceMatrix.needsUpdate = true;
    mesh.castShadow=casts;mesh.matrixAutoUpdate=false;
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  batches.clear();
}
const signTextureCache = new Map();
function neonSignTexture(text, color) {
  const key = text + '|' + color;
  if (signTextureCache.has(key)) return signTextureCache.get(key);
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#05090d';
  ctx.fillRect(0, 0, 256, 512);
  ctx.strokeStyle = color;
  ctx.lineWidth = 9;
  ctx.shadowColor = color;
  ctx.shadowBlur = 30;
  ctx.strokeRect(11, 11, 234, 490);
  const chars = [...text];
  const fontSize = Math.min(150, Math.floor(340 / Math.max(1, chars.length)));
  const step = fontSize * 1.12;
  const startY = 250 - (chars.length - 1) * step * .5;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (let i = 0; i < chars.length; i++) {
    const y = startY + i * step;
    ctx.font = `900 ${fontSize}px "Noto Sans SC","Microsoft YaHei",sans-serif`;
    ctx.shadowColor = color;
    ctx.shadowBlur = 38;
    ctx.fillStyle = color;
    ctx.fillText(chars[i], 128, y);
    ctx.shadowBlur = 12;
    ctx.fillStyle = 'rgba(255,255,255,.78)';
    ctx.font = `900 ${fontSize * .72}px "Noto Sans SC","Microsoft YaHei",sans-serif`;
    ctx.fillText(chars[i], 128, y);
  }
  ctx.shadowColor = color;
  ctx.shadowBlur = 16;
  ctx.fillStyle = color;
  ctx.font = '700 24px Arial, sans-serif';
  ctx.fillText('N E O N', 128, 452);
  ctx.fillStyle = 'rgba(235,252,255,.75)';
  ctx.font = '500 15px Arial, sans-serif';
  ctx.letterSpacing = '5px';
  ctx.fillText('DISTRICT', 128, 478);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  signTextureCache.set(key, texture);
  return texture;
}
function addNeonSign(group, x, y, z, rotationY, text, color, width = 1.35, height = 2.7) {
  const holder = new THREE.Group();
  holder.position.set(x, y, z);
  holder.rotation.y = rotationY;
  const backing = new THREE.Mesh(
    new THREE.BoxGeometry(width + .16, height + .16, .1),
    detailedSurface('#0b1117', 'metal', 901, .42, .74)
  );
  // Signs hang slightly proud of the facade on brackets so wrapped window
  // panes never poke through the artwork.
  backing.position.z = .11;
  backing.castShadow = true;
  holder.add(backing);
  for (const side of [-1, 1]) {
    const bracket = new THREE.Mesh(new THREE.BoxGeometry(.05, .05, .22), detailedSurface('#2a353c', 'metal', 902, .38, .8));
    bracket.position.set(side * (width * .34), side * (height * .36), .025);
    holder.add(bracket);
  }
  const face = new THREE.Mesh(
    new THREE.PlaneGeometry(width, height),
    new THREE.MeshBasicMaterial({ map: neonSignTexture(text, color), transparent: true, toneMapped: false, side: THREE.DoubleSide })
  );
  face.position.z = .163;
  holder.add(face);
  group.add(holder);
  return holder;
}
function tiledClone(material, repeatX, repeatY) {
  const cloned = material.clone();
  for (const slot of ['map', 'normalMap', 'roughnessMap', 'bumpMap', 'metalnessMap']) {
    const texture = material[slot];
    if (!texture) continue;
    const copy = texture.clone();
    copy.wrapS = copy.wrapT = THREE.RepeatWrapping;
    copy.repeat.set(repeatX, repeatY);
    // Repeat only changes UV transforms and does not require resending shared pixels.
    cloned[slot] = copy;
  }
  return cloned;
}
const wetGlowCache = new Map();
function wetGlowTexture(color) {
  if (wetGlowCache.has(color)) return wetGlowCache.get(color);
  const canvas = document.createElement('canvas');
  canvas.width = 128; canvas.height = 256;
  const ctx = canvas.getContext('2d');
  const base = new THREE.Color(color);
  const rgba = a => `rgba(${Math.round(base.r * 255)},${Math.round(base.g * 255)},${Math.round(base.b * 255)},${a})`;
  const across = ctx.createLinearGradient(0, 0, 128, 0);
  across.addColorStop(0, 'rgba(0,0,0,0)');
  across.addColorStop(.3, rgba(.5));
  across.addColorStop(.5, rgba(.9));
  across.addColorStop(.7, rgba(.5));
  across.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = across; ctx.fillRect(0, 0, 128, 256);
  ctx.globalCompositeOperation = 'destination-in';
  const along = ctx.createLinearGradient(0, 256, 0, 0);
  along.addColorStop(0, 'rgba(255,255,255,.95)');
  along.addColorStop(.35, 'rgba(255,255,255,.42)');
  along.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = along; ctx.fillRect(0, 0, 128, 256);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  wetGlowCache.set(color, texture);
  return texture;
}
function addWetGlow(group, x, z, color, dirX, dirZ) {
  const holder = new THREE.Group();
  holder.position.set(x, .095, z);
  holder.rotation.y = Math.atan2(-dirX, -dirZ);
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(1.5, 6.4),
    new THREE.MeshBasicMaterial({ map: wetGlowTexture(color), transparent: true, opacity: .3, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false })
  );
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.z = -3.2;
  mesh.renderOrder = 2;
  holder.add(mesh);
  group.add(holder);
}
function makeBuilding(group,x,z,w,d,h,color,seed){
  const wall=detailedSurface(color,seed%3===0?'brick':'concrete',seed,.78+(seed%4)*.025,.055),dark=detailedSurface('#101a25','metal',seed+31,.42,.72),trim=detailedSurface('#34485a','metal',seed+32,.34,.8);
  const neonColors=['#12dfff','#ff3f9b','#a66bff','#ffb84d'],neon=neonColors[seed%neonColors.length];
  box(w,h,d,wall,x,h/2,z,group);box(w+.24,.22,d+.24,trim,x,h,z,group);box(w+.12,.12,d+.12,dark,x,.18,z,group);
  const floors=Math.max(2,Math.floor(h/2.45));
  // Facades are generated on all four sides. The old build only dressed the +Z
  // wall, so turning the camera exposed huge blank slabs; wrapping windows and
  // AC units around keeps every street angle believable.
  const addFacade=(axis,dir,span,street)=>{
    const count=Math.max(2,Math.floor(span/1.55));
    // Street-level bays are replaced by shopfronts below, so upper-floor panes
    // start one storey higher on the two faces that look into the plaza.
    for(let floor=street?1:0;floor<floors;floor++){
      const y=1.05+floor*2.25;if(y>h-.6)continue;
      for(let i=0;i<count;i++){
        const along=-span/2+.78+i*1.55;
        const lit=((seed*13+(axis==='x'?4:0)+floor*7+i*3)%9)<7;
        const pane=lit
          ? glowMat(lit&&(i+seed)%3===0?'#2b3540':'#1b3c50',.16,.65,(i+floor+(axis==='x'?1:0))%4===0?'#ff8b45':neon,.55+((i+seed)%4)*.25)
          : mat('#101a27',.16,.65);
        if(axis==='z'){
          const px=x+along,pz=z+dir*(d/2+.055);
          box(.72,1.12,.075,pane,px,y,pz,group);
          // Mullions and a transom turn the old flat glowing rectangles into
          // readable windows; an occasional dark curtain adds interior depth.
          box(.026,1.12,.085,dark,px,y,z+dir*(d/2+.008),group);
          box(.72,.024,.085,dark,px,y+.16,z+dir*(d/2+.008),group);
          if((i+floor)%5===0)box(.22,1.12,.088,dark,px-.21,y,z+dir*(d/2+.01),group);
          box(.78,.07,.1,dark,px,y-.6,z+dir*(d/2+.09),group);
          if(i%2===0)box(.035,1.16,.085,trim,px+.39,y,z+dir*(d/2+.1),group);
          if(floor%2===1&&i%2===0){
            box(.62,.34,.28,dark,px,y-.18,z+dir*(d/2+.16),group);
            box(.7,.055,.32,trim,px,y+.02,z+dir*(d/2+.18),group);
            for(let vent=0;vent<4;vent++)box(.48,.018,.018,trim,px,y-.28+vent*.065,z+dir*(d/2+.315),group);
            box(.12,.08,.06,glowMat('#263d4b',.28,.5,neon,.45),px+.38,y-.2,z+dir*(d/2+.2),group);
          }
        }else{
          const pz=z+along,px=x+dir*(w/2+.055);
          box(.075,1.12,.72,pane,px,y,pz,group);
          box(.085,1.12,.026,dark,x+dir*(w/2+.008),y,pz,group);
          box(.085,.024,.72,dark,x+dir*(w/2+.008),y+.16,pz,group);
          if((i+floor)%5===0)box(.088,1.12,.22,dark,x+dir*(w/2+.01),y,pz-.21,group);
          box(.1,.07,.78,dark,x+dir*(w/2+.09),y-.6,pz,group);
          if(i%2===0)box(.085,1.16,.035,trim,x+dir*(w/2+.1),y,pz+.39,group);
          if(floor%2===1&&i%2===0){
            box(.28,.34,.62,dark,x+dir*(w/2+.16),y-.18,pz,group);
            box(.32,.055,.7,trim,x+dir*(w/2+.18),y+.02,pz,group);
            for(let vent=0;vent<4;vent++)box(.018,.018,.48,trim,x+dir*(w/2+.315),y-.28+vent*.065,pz,group);
            box(.06,.08,.12,glowMat('#263d4b',.28,.5,neon,.45),x+dir*(w/2+.2),y-.2,pz+.38,group);
          }
        }
      }
      if(floor%2===0){
        const strip=glowMat('#162c3b',.3,.65,neon,.8);
        if(axis==='z')box(w*.82,.035,.1,strip,x,y+.78,z+dir*(d/2+.12),group);
        else box(.1,.035,d*.82,strip,x+dir*(w/2+.12),y+.78,z,group);
      }
    }
  };
  for(const dir of [-1,1])addFacade('z',dir,w,dir===(z>0?-1:1));
  for(const dir of [-1,1])addFacade('x',dir,d,dir===(x>0?-1:1));
  // A continuous run of lit shopfront glazing, awnings and sign bands at eye
  // level is what sells a night street. Upper floors alone read as an office
  // block from the sidewalk.
  const shopPanes=[glowMat('#2c2013',.28,.22,'#ffb45e',1.05),glowMat('#122229',.22,.3,'#66e2ff',.95),glowMat('#26141f',.26,.24,'#ff6fae',1)];
  const shopCores=[glowMat('#4a3218',.18,.18,'#ffe0ad',1.55),glowMat('#1d3c48',.16,.24,'#b8f4ff',1.4),glowMat('#421c31',.18,.2,'#ffc2df',1.45)];
  const shopAwning=mat('#161d23',.92,.02),shopTrim=mat('#2a343c',.5,.55);
  // Dark interior silhouettes sit a few millimetres in front of the glowing
  // glass. Opaque emissive panes read as blank cyan slabs up close otherwise;
  // shelves, server racks and mannequins instantly sell a lived-in shopfront.
  const shopSil=mat('#050b10',.94,.01);
  const addShopInterior=(axis,dir,tangent,out,bayW,tone)=>{
    const off=out+dir*.034,depth=.014;
    const put=(along,y,wAlong,h,matRef)=>{if(axis==='z')box(wAlong,h,depth,matRef,tangent+along,y,off,group);else box(depth,h,wAlong,matRef,off,y,tangent+along,group);};
    put(0,.66,bayW*.56,.24,shopSil);put(0,.86,bayW*.56,.05,shopSil);
    if(tone===2){
      for(const s of [-1,1]){
        const a=s*bayW*.19;
        put(a,1.72,.11,.11,shopSil);put(a,1.38,.17,.55,shopSil);
        put(a,.93,.13,.32,shopSil);put(a,1.62,.24,.03,shopSil);
      }
    }else if(tone===1){
      for(const s of [-1,1]){
        const a=s*bayW*.2;
        put(a,1.5,.22,1.04,shopSil);
        for(let row=0;row<3;row++)put(a+s*.045,1.16+row*.28,.034,.034,shopCores[tone]);
      }
    }else{
      for(let row=0;row<3;row++){
        const y=.98+row*.34;
        put(0,y,bayW*.52,.028,shopSil);
        for(let k=-1;k<=1;k++)put(k*bayW*.14,y+.09,.09,.1,shopCores[tone]);
      }
    }
    put(0,2.24,bayW*.34,.025,shopCores[tone]);
  };
  const addStorefront=(axis,dir)=>{
    const span=axis==='z'?w:d,bays=Math.max(2,Math.floor(span/2.3)),usable=span-.9,bayW=usable/bays;
    const faceZ=z+dir*(d/2),faceX=x+dir*(w/2);
    const tone=seed%shopPanes.length;
    for(let bay=0;bay<bays;bay++){
      const along=-usable/2+(bay+.5)*bayW;
      if(axis==='z'){
        const px=x+along,out=faceZ+dir*.06;
        box(bayW-.13,1.95,.05,shopPanes[tone],px,1.44,out,group);
        box(bayW-.46,1.02,.025,shopCores[tone],px,1.25,out+dir*.012,group);
        box(.06,2.02,.08,shopTrim,px-bayW/2+.035,1.44,out+dir*.01,group);
        box(bayW-.06,.07,.08,shopTrim,px,2.43,out+dir*.01,group);
        box(bayW-.06,.12,.08,shopTrim,px,.42,out+dir*.01,group);
        addShopInterior('z',dir,px,out,bayW,tone);
        if(bay===bays-1){box(.07,1.78,.03,shopTrim,px+.22,1.34,out+dir*.015,group);box(.05,.3,.035,shopCores[tone],px+.15,1.26,out+dir*.02,group);}
      }else{
        const pz=z+along,out=faceX+dir*.06;
        box(.05,1.95,bayW-.13,shopPanes[tone],out,1.44,pz,group);
        box(.025,1.02,bayW-.46,shopCores[tone],out+dir*.012,1.25,pz,group);
        box(.08,2.02,.06,shopTrim,out+dir*.01,1.44,pz-bayW/2+.035,group);
        box(.08,.07,bayW-.06,shopTrim,out+dir*.01,2.43,pz,group);
        box(.08,.12,bayW-.06,shopTrim,out+dir*.01,.42,pz,group);
        addShopInterior('x',dir,pz,out,bayW,tone);
        if(bay===bays-1){box(.03,1.78,.07,shopTrim,out+dir*.015,1.34,pz+.22,group);box(.035,.3,.05,shopCores[tone],out+dir*.02,1.26,pz+.15,group);}
      }
    }
    // Projecting awning with an under-lit edge, then a horizontal sign band.
    if(axis==='z'){
      box(span*.93,.1,.9,shopAwning,x,2.62,faceZ+dir*.44,group);
      box(span*.88,.025,.05,shopCores[tone],x,2.55,faceZ+dir*.86,group);
      box(span*.62,.3,.07,shopTrim,x,2.95,faceZ+dir*.05,group);
      box(span*.56,.2,.02,shopCores[tone],x,2.95,faceZ+dir*.09,group);
    }else{
      box(.9,.1,span*.93,shopAwning,faceX+dir*.44,2.62,z,group);
      box(.05,.025,span*.88,shopCores[tone],faceX+dir*.86,2.55,z,group);
      box(.07,.3,span*.62,shopTrim,faceX+dir*.05,2.95,z,group);
      box(.02,.2,span*.56,shopCores[tone],faceX+dir*.09,2.95,z,group);
    }
  };
  addStorefront('z',z>0?-1:1);
  addStorefront('x',x>0?-1:1);
  for(let floor=0;floor<floors;floor++){
    const y=1.05+floor*2.25;if(y>h-.6)continue;
    box(w+.08,.075,d+.08,trim,x,y+.68,z,group);
  }
  for(const side of [-1,1])box(.16,h*.82,.22,trim,x+side*(w/2-.12),h*.43,z+d/2+.12,group);
  box(w*.74,.52,.16,dark,x,h*.7,z+d/2+.16,group);
  box(w*.64,.29,.19,glowMat('#182b3b',.25,.5,neon,1.35),x,h*.7,z+d/2+.27,group);
  for(let k=0;k<3;k++)box(.38,.55,.42,trim,x-w*.25+k*w*.25,h+.28,z,group);
  box(w+.18,.055,.14,glowMat('#182d3d',.25,.7,neon,.9),x,h+.13,z+d/2,group);
  // Roof clutter breaks the perfect box silhouette against the sky: water
  // tanks, vent stacks and antennas read as a lived-in megacity skyline.
  const tankMat=detailedSurface('#4a5a61','metal',seed+41,.48,.62), tankCap=mat('#252f34',.52,.42);
  const tankX=x+(seed%2?w*.27:-w*.27), tankZ=z+(seed%3===0?-d*.25:d*.25), tankY=h+.96;
  const tank=new THREE.Mesh(new THREE.CylinderGeometry(.52,.58,1.15,16),tankMat);
  tank.position.set(tankX,tankY,tankZ);tank.castShadow=true;tank.receiveShadow=true;group.add(tank);
  const tankTop=new THREE.Mesh(new THREE.ConeGeometry(.58,.28,16),tankCap);
  tankTop.position.set(tankX,tankY+.71,tankZ);tankTop.castShadow=true;group.add(tankTop);
  for(const lx of [-.34,.34])for(const lz of [-.34,.34])box(.055,.52,.055,tankCap,tankX+lx,h+.26,tankZ+lz,group);
  for(let v=0;v<2;v++){
    const vy=h+.35+v*.28,vx=x+(seed%3?-1:1)*(w*.36)+v*.55,vz=z-(seed%2?1:-1)*d*.33;
    box(.42,.28,.3,trim,vx,vy,vz,group);box(.5,.05,.36,tankCap,vx,vy+.16,vz,group);
  }
  if(seed%2===0){
    const mast=new THREE.Mesh(new THREE.CylinderGeometry(.028,.045,2.4,8),tankCap);
    mast.position.set(x-w*.36,h+1.2,z-d*.36);mast.castShadow=true;group.add(mast);
    const beacon=new THREE.Mesh(new THREE.SphereGeometry(.065,8,6),glowMat('#3a0b12',.4,.2,'#ff2038',2.4));
    beacon.position.set(x-w*.36,h+2.44,z-d*.36);group.add(beacon);
  }
}
let lampGlowTexture=null;
function getLampGlowTexture(){
  if(lampGlowTexture)return lampGlowTexture;
  const canvas=document.createElement('canvas');canvas.width=canvas.height=128;
  const ctx=canvas.getContext('2d'),gradient=ctx.createRadialGradient(64,64,2,64,64,64);
  gradient.addColorStop(0,'rgba(255,255,255,.85)');gradient.addColorStop(.16,'rgba(255,255,255,.42)');gradient.addColorStop(.46,'rgba(255,255,255,.14)');gradient.addColorStop(1,'rgba(255,255,255,0)');
  ctx.fillStyle=gradient;ctx.fillRect(0,0,128,128);
  lampGlowTexture=new THREE.CanvasTexture(canvas);lampGlowTexture.colorSpace=THREE.SRGBColorSpace;
  return lampGlowTexture;
}
let distantFacadeTexture=null;
function getDistantFacadeTexture(){
  if(distantFacadeTexture)return distantFacadeTexture;
  const canvas=document.createElement('canvas');canvas.width=128;canvas.height=256;
  const ctx=canvas.getContext('2d');
  ctx.fillStyle='#080d15';ctx.fillRect(0,0,128,256);
  let state=7919;const rand=()=>{state=(state*1664525+1013904223)>>>0;return state/4294967296;};
  ctx.fillStyle='#111b24';
  for(let y=0;y<256;y+=13)ctx.fillRect(0,y,128,2);
  for(let x=0;x<128;x+=17)ctx.fillRect(x,0,2,256);
  const palette=['#ffd39a','#9fe6ff','#ff89bf','#b69cff','#ffe98a'];
  for(let row=0;row<18;row++)for(let col=0;col<7;col++){
    const x=7+col*17,y=7+row*13;
    ctx.fillStyle='#05090e';ctx.fillRect(x,y,10,7);
    if(rand()<.62){ctx.fillStyle=palette[(rand()*palette.length)|0];ctx.globalAlpha=.5+rand()*.5;ctx.fillRect(x+1,y+1,8,5);ctx.globalAlpha=1;}
    else{ctx.fillStyle='#16212a';ctx.fillRect(x+1,y+1,8,5);}
  }
  for(let i=0;i<5;i++){
    const x=6+((rand()*7)|0)*17;
    ctx.fillStyle=palette[(rand()*palette.length)|0];ctx.globalAlpha=.5+rand()*.45;ctx.fillRect(x,2,3,252);ctx.globalAlpha=1;
  }
  distantFacadeTexture=new THREE.CanvasTexture(canvas);distantFacadeTexture.wrapS=distantFacadeTexture.wrapT=THREE.RepeatWrapping;distantFacadeTexture.colorSpace=THREE.SRGBColorSpace;distantFacadeTexture.anisotropy=4;
  return distantFacadeTexture;
}
const distantFacadeMaterials=[];
function getDistantFacadeMaterial(index){
  if(!distantFacadeMaterials[index])distantFacadeMaterials[index]=new THREE.MeshBasicMaterial({map:getDistantFacadeTexture(),color:['#a9b7c6','#c0a8ba','#a9c6bf'][index%3],fog:true});
  return distantFacadeMaterials[index];
}
function makeVendingMachine(group,x,z,rotY,accent,seed=1){
  const g=new THREE.Group();g.position.set(x,0,z);g.rotation.y=rotY;group.add(g);
  const body=detailedSurface('#202a31','metal',720+seed,.38,.68),frame=mat('#0c1116',.6,.35);
  const panel=glowMat('#0b1a24',.22,.25,'#9fe8ff',.7),accentMat=glowMat('#2a1020',.24,.25,accent,1.35);
  const goods=[glowMat('#3a2412',.18,.2,'#ffd08a',1.1),glowMat('#122a2f',.18,.2,'#7fe9ff',1.15),glowMat('#301224',.18,.2,'#ff86c4',1.1)];
  const add=(geo,material,pos)=>{const m=new THREE.Mesh(geo,material);m.position.set(...pos);m.castShadow=true;m.receiveShadow=true;g.add(m);return m;};
  add(new THREE.BoxGeometry(1.02,1.88,.72),body,[0,.98,0]);
  add(new THREE.BoxGeometry(1.08,.08,.78),frame,[0,.04,0]);
  add(new THREE.BoxGeometry(.92,1.36,.045),panel,[0,1.3,.365]);
  for(let row=0;row<3;row++)for(let col=0;col<4;col++)add(new THREE.BoxGeometry(.15,.2,.035),goods[(row+col+seed)%3],[-.33+col*.22,1.1+row*.36,.4]);
  add(new THREE.BoxGeometry(.98,.26,.06),frame,[0,1.94,.37]);
  add(new THREE.BoxGeometry(.86,.16,.02),accentMat,[0,1.94,.405]);
  add(new THREE.BoxGeometry(.04,1.55,.045),accentMat,[.5,1.05,.365]);
  add(new THREE.BoxGeometry(.18,.28,.03),frame,[.35,.72,.395]);
  add(new THREE.BoxGeometry(.05,.05,.02),accentMat,[.35,.78,.412]);
  // The product panels are emissive and the wet ground gets an additive glow
  // decal; a real point light here bought almost nothing but doubled the number
  // of per-fragment light loops across the whole street.
  const decal=new THREE.Mesh(new THREE.PlaneGeometry(2.2,3),new THREE.MeshBasicMaterial({map:wetGlowTexture(accent),transparent:true,opacity:.3,blending:THREE.AdditiveBlending,depthWrite:false,toneMapped:false}));
  decal.rotation.x=-Math.PI/2;decal.position.set(0,.1,1.35);decal.renderOrder=2;g.add(decal);
  return g;
}
function makeParkedCar(group,x,z,rotY,color,seed=1){
  const car=new THREE.Group();car.position.set(x,0,z);car.rotation.y=rotY;group.add(car);
  const body=detailedSurface(color,'metal',700+seed,.34,.62);
  const glass=new THREE.MeshStandardMaterial({color:'#09131c',metalness:.82,roughness:.08,transparent:true,opacity:.86});
  const tire=mat('#080a0c',.92,.02),rim=mat('#8d9ca4',.3,.92),plate=mat('#c9c4b2',.5,.1);
  const head=glowMat('#fff4cf',.26,.25,'#ffe7b0',1.7),tail=glowMat('#ff2b35',.3,.2,'#ff1a25',1.5);
  const add=(geo,material,pos,rot)=>{const m=new THREE.Mesh(geo,material);m.position.set(...pos);if(rot)m.rotation.set(...rot);m.castShadow=true;m.receiveShadow=true;car.add(m);return m;};
  add(new THREE.BoxGeometry(1.78,.5,3.95),body,[0,.62,0]);
  add(new THREE.BoxGeometry(1.62,.3,1.28),body,[0,.96,-1.28]);
  add(new THREE.BoxGeometry(1.62,.3,1.0),body,[0,.94,1.4]);
  add(new THREE.BoxGeometry(1.56,.52,1.72),glass,[0,1.11,.1]);
  add(new THREE.BoxGeometry(1.62,.08,1.8),body,[0,1.4,.1]);
  for(const side of [-1,1]){
    add(new THREE.BoxGeometry(.055,.55,.06),body,[side*.76,1.1,-.55]);
    add(new THREE.BoxGeometry(.055,.55,.06),body,[side*.76,1.1,.7]);
    add(new THREE.BoxGeometry(.16,.08,.26),body,[side*.94,1.02,-.7]);
    add(new THREE.BoxGeometry(.055,.22,.055),body,[side*.86,.78,-.7]);
    for(const wz of [-1.28,1.3]){
      add(new THREE.CylinderGeometry(.35,.35,.24,18),tire,[side*.86,.37,wz],[0,0,Math.PI/2]);
      add(new THREE.CylinderGeometry(.2,.2,.25,12),rim,[side*.87,.37,wz],[0,0,Math.PI/2]);
    }
    add(new THREE.BoxGeometry(.34,.11,.035),head,[side*.58,.7,-1.99]);
    add(new THREE.BoxGeometry(.3,.09,.035),tail,[side*.58,.74,1.99]);
  }
  add(new THREE.BoxGeometry(.3,.1,.02),plate,[0,.48,-1.995]);
  add(new THREE.BoxGeometry(1.5,.035,.05),body,[0,1.445,-.82]);
  return car;
}
function makeStreetLamp(group,x,z){
  const metal=detailedSurface('#263b46','metal',801,.38,.7),glow=new THREE.MeshStandardMaterial({color:'#b9f7ff',emissive:'#27dfff',emissiveIntensity:3.2});
  const pole=new THREE.Mesh(new THREE.CylinderGeometry(.075,.105,4.6,10),metal);
  pole.position.set(x,2.3,z);pole.castShadow=true;group.add(pole);
  box(.95,.09,.1,metal,x+.38,4.42,z,group);box(.42,.14,.3,glow,x+.76,4.3,z,group);
  // A lit service strip makes the pole legible at night, so the halo no
  // longer looks like an orphaned white dot floating in the sky.
  box(.022,1.35,.022,glowMat('#12262c',.4,.4,'#37e6ff',.9),x-Math.sign(x)*.082,3.35,z,group);
  // Keep the atmospheric halo tight around the luminaire; a large billboard
  // turned each distant lamp into a floating white orb against the sky.
  const halo=new THREE.Sprite(new THREE.SpriteMaterial({map:getLampGlowTexture(),color:'#6fe4ff',transparent:true,opacity:.15,blending:THREE.AdditiveBlending,depthWrite:false}));
  halo.position.set(x+.76,4.3,z);halo.scale.set(.62,.62,1);halo.userData.nightGlow=.15;group.add(halo);
  const light=new THREE.PointLight('#42dfff',15,12,2);light.position.set(x+.76,4.05,z);group.add(light);
}
// A lit bus shelter turns the east sidewalk into a believable waiting place
// and adds a human-scale glass/metal silhouette against the neon storefronts.
function addBusShelter(group,x,z){
  const frame=detailedSurface('#1d2830','metal',851,.4,.72),seatMat=detailedSurface('#3c4b4f','metal',852,.6,.45);
  const glass=new THREE.MeshStandardMaterial({color:'#9bc6d2',transparent:true,opacity:.16,roughness:.15,metalness:.4,depthWrite:false,side:THREE.DoubleSide});
  const warm=glowMat('#2a2b22',.4,.3,'#ffe0a8',1.8),cool=glowMat('#12262c',.4,.4,'#3fe8ff',1.4);
  for(const dz of [-1.9,1.9]){
    box(.09,2.55,.09,frame,x-1.35,1.28,z+dz,group);
    box(.09,2.55,.09,frame,x+1.2,1.28,z+dz,group);
  }
  box(2.72,.09,4.1,frame,x-.075,2.6,z,group);
  const roof=new THREE.Mesh(new THREE.PlaneGeometry(2.52,3.9),glass);roof.rotation.x=-Math.PI/2;roof.position.set(x-.075,2.655,z);roof.renderOrder=2;group.add(roof);
  const back=new THREE.Mesh(new THREE.PlaneGeometry(3.95,2.25),glass);back.rotation.y=Math.PI/2;back.position.set(x+1.2,1.28,z);back.renderOrder=2;group.add(back);
  for(const dz of [-1.95,0,1.95])box(.05,2.32,.06,frame,x+1.19,1.3,z+dz,group);
  box(2.2,.09,.46,seatMat,x+.58,.56,z,group);box(2.2,.08,.1,frame,x+.58,.98,z+.28,group);
  for(const dz of [-.8,.8]){box(.08,.5,.08,frame,x+.58,.3,z+dz,group);box(.08,.5,.08,frame,x+.02,.3,z+dz,group);}
  // Warm strip light under the roof and a cool route beacon.
  box(1.9,.035,.06,warm,x-.05,2.52,z,group);
  box(.05,1.5,.16,cool,x-1.4,1.55,z-1.85,group);
  // Backlit route poster on the rear glass.
  const poster=new THREE.Mesh(new THREE.PlaneGeometry(1.08,1.68),new THREE.MeshBasicMaterial({map:neonSignTexture('夜行','#ff4f9e'),transparent:true,opacity:.92,toneMapped:false,side:THREE.DoubleSide}));
  poster.rotation.y=-Math.PI/2;poster.position.set(x+1.1,1.32,z-.95);poster.renderOrder=3;group.add(poster);
  // The warm strip and poster are emissive; the old extra point light only
  // washed the shelter interior and pushed the forward-renderer light count up.
  box(1.2,1.82,.06,frame,x+1.16,1.32,z-.95,group);
  return {type:'box',minX:x-1.45,maxX:x+1.3,minZ:z-2.1,maxZ:z+2.1};
}
// Concrete planter boxes with low shrubs: cheap, but they add a green, living
// note to the neon and make the sidewalk edge read at a glance.
function addPlanter(group,x,z,seed=1){
  const stone=detailedSurface('#4b4e48','stone',861+seed,.84,.05),soil=mat('#151310',.96,.02);
  const shrub=detailedSurface('#2b4236','foliage',864+seed,.95,.02);
  box(.92,.46,1.78,stone,x,.32,z,group);
  box(1.02,.09,1.88,stone,x,.585,z,group);
  box(.76,.055,1.6,soil,x,.625,z,group);
  for(let i=0;i<6;i++){
    const bush=new THREE.Mesh(new THREE.IcosahedronGeometry(.26,1),shrub);
    bush.position.set(x+((i%2)-.5)*.42,.76+((i*13)%3)*.06,z-.66+i*.26);
    bush.scale.set(1.05,1+(i%3)*.11,1.05);bush.castShadow=true;bush.receiveShadow=true;group.add(bush);
  }
  return {type:'box',minX:x-.55,maxX:x+.55,minZ:z-.95,maxZ:z+.95};
}
// Weathered red hydrant with a silver bonnet; small enough to be street
// dressing, bright enough to become a landmark on the dark pavement.
function addHydrant(group,x,z,seed=1){
  const paint=detailedSurface('#7d2b23','metal',871+seed,.6,.32),capMat=detailedSurface('#9aa09a','metal',874+seed,.38,.74);
  const add=(geo,material,py)=>{const mesh=new THREE.Mesh(geo,material);mesh.position.set(x,py,z);mesh.castShadow=true;mesh.receiveShadow=true;group.add(mesh);return mesh;};
  add(new THREE.CylinderGeometry(.17,.2,.14,12),paint,.1);
  add(new THREE.CylinderGeometry(.13,.155,.55,12),paint,.42);
  add(new THREE.SphereGeometry(.15,12,10),paint,.71);
  add(new THREE.CylinderGeometry(.05,.06,.1,6),capMat,.82);
  for(const side of [-1,1]){
    const nozzle=new THREE.Mesh(new THREE.CylinderGeometry(.075,.09,.14,10),paint);
    nozzle.rotation.z=Math.PI/2;nozzle.position.set(x+side*.17,.52,z);nozzle.castShadow=true;group.add(nozzle);
    const cap=new THREE.Mesh(new THREE.CylinderGeometry(.1,.1,.05,10),capMat);
    cap.rotation.z=Math.PI/2;cap.position.set(x+side*.245,.52,z);group.add(cap);
  }
  const nut=new THREE.Mesh(new THREE.CylinderGeometry(.035,.035,.09,6),capMat);nut.position.set(x+0,.88,z);group.add(nut);
  return {type:'circle',x,z,r:.28};
}
// A dented utility cabinet with vent slats and a hazard plate.
function addUtilityCabinet(group,x,z,side=1){
  const shell=detailedSurface('#46564f','metal',881,.5,.6),trim=detailedSurface('#26312f','metal',882,.42,.7);
  box(.56,1.36,.95,shell,x,.78,z,group);
  box(.62,.07,1.03,trim,x,1.48,z,group);
  box(.6,.06,1.0,trim,x,.06,z,group);
  // Recessed doors, vent slats, hazard plates and a cool top seam on both
  // long faces keep the cabinet from reading as an unlit black slab.
  for(const s of [-1,1]){
    box(.014,.5,.74,trim,x+s*.282,1.02,z,group);
    for(let i=0;i<5;i++)box(.016,.022,.64,trim,x+s*.29,1.13-i*.062,z,group);
    box(.016,.14,.26,glowMat('#3a2a12',.5,.2,'#ffb64a',s===side?.95:.6),x+s*.292,1.36,z,group);
    box(.018,.03,.8,glowMat('#12262c',.35,.4,'#49d8ff',.6),x+s*.293,1.46,z,group);
  }
  return {type:'box',minX:x-.34,maxX:x+.34,minZ:z-.55,maxZ:z+.55};
}
// Trash bags, a flattened crate and cardboard stacked beside the bins.
function addTrashPile(group,x,z,seed=1){
  const bagMat=mat('#232a2c',.5,.05),cardMat=detailedSurface('#6f5a3c','concrete',891+seed,.92,.02);
  for(let i=0;i<4;i++){
    const bag=new THREE.Mesh(new THREE.IcosahedronGeometry(.3,1),bagMat);
    bag.position.set(x+((i%2)-.5)*.5,.3+((i*7)%3)*.02,z-.3+i*.25);
    bag.scale.set(1.05,.86+(i%2)*.16,.95);bag.rotation.y=i*1.7;bag.castShadow=true;bag.receiveShadow=true;group.add(bag);
  }
  const crate=new THREE.Mesh(new THREE.BoxGeometry(.62,.1,.44),cardMat);
  crate.position.set(x+.35,.06,z+.4);crate.rotation.y=.3;crate.castShadow=true;crate.receiveShadow=true;group.add(crate);
  const boxc=new THREE.Mesh(new THREE.BoxGeometry(.44,.34,.36),cardMat);
  boxc.position.set(x-.44,.18,z+.34);boxc.rotation.y=-.22;boxc.castShadow=true;boxc.receiveShadow=true;group.add(boxc);
}
// Wall-mounted AC units and downpipes break up the flat lower facades.
function addFacadeUtilities(group,buildings){
  const acMat=detailedSurface('#4a5357','metal',901,.6,.45),ductMat=detailedSurface('#2b3438','metal',902,.5,.7);
  let count=0;
  buildings.forEach(b=>{
    if(count>=10||Math.abs(b.x)<12.6||Math.abs(b.x)>31||Math.abs(b.z)>42)return;
    const side=Math.sign(b.x),faceX=b.x-side*b.w/2;
    const az=b.z+((count%3)-1)*b.d*.28;
    const ac=new THREE.Mesh(new THREE.BoxGeometry(.52,.46,.78),acMat);
    ac.position.set(faceX-side*.15,4.35+(count%2)*.3,az);ac.castShadow=true;ac.receiveShadow=true;group.add(ac);
    for(let i=0;i<4;i++)box(.02,.34,.014,ductMat,faceX-side*.42,4.31+(count%2)*.3,az-.27+i*.18,group);
    const pipe=new THREE.Mesh(new THREE.CylinderGeometry(.052,.052,3.9,8),ductMat);
    pipe.position.set(faceX-side*.05,1.98,az+.62);pipe.castShadow=true;group.add(pipe);
    for(const py of [.5,2.4,3.7])box(.16,.05,.05,ductMat,faceX-side*.11,py,az+.62,group);
    count++;
  });
}
// --- Street life: hover traffic, a rooftop surveillance hologram and curb furniture ---
// Rooftops are visible from street level, so a little HVAC/antenna clutter
// breaks the flat-box skyline without touching gameplay space.
function addRooftopDetails(group,buildings){
  const acMat=detailedSurface('#59636a','metal',841,.58,.5),rustMat=detailedSurface('#5d493b','metal',842,.84,.32),ductMat=detailedSurface('#354046','metal',843,.5,.72);
  const beaconMat=glowMat('#2a0a0c',.4,.3,'#ff2848',2.4),neonCyan=glowMat('#12262c',.4,.4,'#3fe8ff',1.5),neonPink=glowMat('#2a1020',.4,.4,'#ff3f9b',1.5);
  const acSizes=[[.9,.55,.8],[1.15,.7,.9],[.7,.45,.65]];
  const antennaMat=detailedSurface('#202a2f','metal',844,.46,.78);
  buildings.filter(b=>b.h>7&&Math.hypot(b.x,b.z)<44).forEach((b,idx)=>{
    if(idx%3===2)return;
    const count=1+(idx%2);
    for(let k=0;k<count;k++){
      const [w,h,d]=acSizes[(idx+k)%acSizes.length];
      const ox=((((idx*29+k*47)%100)/100)-.5)*b.w*.44;
      const oz=((((idx*53+k*31)%100)/100)-.5)*b.d*.44;
      box(w,h,d,idx%4===0?rustMat:acMat,b.x+ox,b.h+h/2,b.z+oz,group);
      box(w*.7,.04,d*.7,ductMat,b.x+ox,b.h+h+.025,b.z+oz,group);
    }
    if(idx%4===0){
      const ox=((idx*37)%40/40-.5)*b.w*.5,oz=((idx*23)%40/40-.5)*b.d*.5;
      const mast=new THREE.Mesh(new THREE.CylinderGeometry(.035,.055,3.1+(idx%3)*.6,8),antennaMat);
      mast.position.set(b.x+ox,b.h+1.55+(idx%3)*.3,b.z+oz);mast.castShadow=true;group.add(mast);
      for(const height of [1.1,1.9])box(.7,.035,.035,antennaMat,b.x+ox,b.h+height,b.z+oz,group);
      const beacon=new THREE.Mesh(new THREE.SphereGeometry(.07,10,8),beaconMat);beacon.position.set(b.x+ox,b.h+3.1+(idx%3)*.6,b.z+oz);group.add(beacon);
    }
    if(idx%5===0){
      const ox=((idx*41)%30/30-.5)*b.w*.4,oz=((idx*19)%30/30-.5)*b.d*.4;
      const tank=new THREE.Mesh(new THREE.CylinderGeometry(.62,.62,1.25,14),rustMat);
      tank.position.set(b.x+ox,b.h+1.35,b.z+oz);tank.castShadow=true;group.add(tank);
      const cap=new THREE.Mesh(new THREE.ConeGeometry(.7,.3,14),ductMat);cap.position.set(b.x+ox,b.h+2.12,b.z+oz);group.add(cap);
      for(const [lx,lz] of [[-.4,-.4],[.4,-.4],[-.4,.4],[.4,.4]])box(.07,.7,.07,antennaMat,b.x+ox+lx,b.h+.35,b.z+oz+lz,group);
    }
    if(idx%4===1){
      const tone=idx%8===1?neonCyan:neonPink;
      const strip=new THREE.Mesh(new THREE.BoxGeometry(b.w*.86,.035,.04),tone);
      strip.position.set(b.x,b.h+.03,b.z+(b.z>0?-b.d/2-.06:b.d/2+.06));group.add(strip);
    }
  });
}
function makeHoverCar(color,accent,seed=1){
  const group=new THREE.Group();
  const shell=new THREE.MeshStandardMaterial({color,roughness:.34,metalness:.58,emissive:color,emissiveIntensity:.3});
  const glass=new THREE.MeshStandardMaterial({color:'#10202a',roughness:.16,metalness:.55,emissive:'#155a70',emissiveIntensity:.8});
  const dark=new THREE.MeshStandardMaterial({color:'#1b242b',roughness:.48,metalness:.5});
  const headMat=new THREE.MeshBasicMaterial({color:'#eafcff',toneMapped:false});
  const tailMat=new THREE.MeshBasicMaterial({color:'#ff3355',toneMapped:false});
  const stripMat=new THREE.MeshBasicMaterial({color:accent,toneMapped:false});
  const body=new THREE.Mesh(new THREE.BoxGeometry(.92,.3,1.86),shell);group.add(body);
  const belly=new THREE.Mesh(new THREE.BoxGeometry(.66,.16,1.28),dark);belly.position.y=-.2;group.add(belly);
  const canopy=new THREE.Mesh(new THREE.BoxGeometry(.66,.26,.78),glass);canopy.position.set(0,.24,.12);group.add(canopy);
  const nose=new THREE.Mesh(new THREE.BoxGeometry(.7,.14,.36),shell);nose.position.set(0,.02,-1.06);nose.rotation.x=.12;group.add(nose);
  for(const side of [-1,1]){
    const pod=new THREE.Mesh(new THREE.BoxGeometry(.22,.16,1.15),shell);pod.position.set(side*.58,-.1,.08);group.add(pod);
    const fin=new THREE.Mesh(new THREE.BoxGeometry(.06,.28,.44),shell);fin.position.set(side*.5,.06,.78);fin.rotation.z=side*.18;group.add(fin);
    const tail=new THREE.Mesh(new THREE.BoxGeometry(.16,.06,.05),tailMat);tail.position.set(side*.3,.02,1.02);group.add(tail);
    // Bright side rails and pod lights keep the dark chassis legible against
    // the sky; without them the car read as a floating black lump at distance.
    const rail=new THREE.Mesh(new THREE.BoxGeometry(.016,.016,1.5),stripMat);rail.position.set(side*.468,.03,.08);group.add(rail);
    const podLight=new THREE.Mesh(new THREE.BoxGeometry(.02,.035,.72),stripMat);podLight.position.set(side*.695,-.12,.05);group.add(podLight);
  }
  const headBar=new THREE.Mesh(new THREE.BoxGeometry(.56,.05,.06),headMat);headBar.position.set(0,.03,-1.245);group.add(headBar);
  // Fixed forward-facing glow cards instead of billboard sprites: they stay a
  // wide light bar from any angle and cannot become round orbs in the sky.
  const glowCard=(w,h,color,opacity,z)=>{
    const card=new THREE.Mesh(new THREE.PlaneGeometry(w,h),new THREE.MeshBasicMaterial({map:getLampGlowTexture(),color,transparent:true,opacity,blending:THREE.AdditiveBlending,depthWrite:false,toneMapped:false,side:THREE.DoubleSide}));
    card.position.set(0,.04,z);group.add(card);return card;
  };
  glowCard(1.05,.44,'#c8fbff',.18,-1.3);
  const rearBar=new THREE.Mesh(new THREE.BoxGeometry(.62,.045,.05),tailMat);rearBar.position.set(0,.02,1.04);group.add(rearBar);
  glowCard(.88,.38,'#ff3355',.22,1.1);
  // Lit canopy rim ties the glass house into the body silhouette at distance.
  box(.5,.02,.56,stripMat,0,.39,.12,group);
  // Hover pads glow underneath, which is the main visual cue that these are
  // vehicles rather than debris when seen from street level.
  const under=new THREE.Mesh(new THREE.PlaneGeometry(1.15,2.2),new THREE.MeshBasicMaterial({map:getLampGlowTexture(),color:accent,transparent:true,opacity:.26,blending:THREE.AdditiveBlending,depthWrite:false,side:THREE.DoubleSide,toneMapped:false}));
  under.rotation.x=-Math.PI/2;under.position.y=-.295;group.add(under);
  group.scale.setScalar(.92);
  group.userData.seed=seed;
  return group;
}
let holoTexture=null;
function getHoloTexture(){
  if(holoTexture)return holoTexture;
  const c=document.createElement('canvas');c.width=512;c.height=640;const x=c.getContext('2d');
  x.clearRect(0,0,512,640);
  x.strokeStyle='rgba(80,240,255,.85)';x.lineWidth=4;x.strokeRect(16,16,480,608);
  x.strokeStyle='rgba(255,60,180,.45)';x.lineWidth=1.4;x.strokeRect(26,26,460,588);
  x.lineWidth=5;x.strokeStyle='rgba(255,255,255,.9)';
  for(const [cx,cy,sx,sy] of [[16,16,1,1],[496,16,-1,1],[16,624,1,-1],[496,624,-1,-1]]){x.beginPath();x.moveTo(cx+sx*34,cy);x.lineTo(cx,cy);x.lineTo(cx,cy+sy*34);x.stroke();}
  x.save();x.shadowColor='#45e9ff';x.shadowBlur=26;
  x.strokeStyle='rgba(110,244,255,.95)';x.lineWidth=3;
  x.beginPath();x.moveTo(56,330);x.quadraticCurveTo(256,170,456,330);x.quadraticCurveTo(256,490,56,330);x.closePath();x.stroke();
  x.restore();
  const g=x.createRadialGradient(256,330,6,256,330,100);
  g.addColorStop(0,'rgba(255,255,255,1)');g.addColorStop(.25,'rgba(255,90,190,.9)');g.addColorStop(.62,'rgba(120,50,220,.35)');g.addColorStop(1,'rgba(40,10,80,0)');
  x.fillStyle=g;x.beginPath();x.arc(256,330,96,0,Math.PI*2);x.fill();
  x.fillStyle='#08040f';x.beginPath();x.ellipse(256,330,18,74,0,0,Math.PI*2);x.fill();
  x.strokeStyle='rgba(255,255,255,.85)';x.lineWidth=2;x.beginPath();x.arc(256,330,104,0,Math.PI*2);x.stroke();
  x.strokeStyle='rgba(120,245,255,.5)';x.lineWidth=1;
  for(let i=0;i<16;i++){const a=i/16*Math.PI*2;x.beginPath();x.moveTo(256+Math.cos(a)*112,330+Math.sin(a)*112);x.lineTo(256+Math.cos(a)*(122+(i%3)*5),330+Math.sin(a)*(122+(i%3)*5));x.stroke();}
  x.globalAlpha=.14;x.fillStyle='#8df7ff';for(let y=24;y<632;y+=5)x.fillRect(24,y,464,1);x.globalAlpha=1;
  x.textAlign='center';x.shadowBlur=18;
  x.font='700 54px "Barlow Condensed", Arial';x.fillStyle='rgba(255,255,255,.95)';x.shadowColor='#ff2f9a';x.fillText('夜 城 監 視',256,92);
  x.font='600 24px "Barlow Condensed", Arial';x.fillStyle='rgba(120,245,255,.9)';x.shadowColor='#24e6ff';x.fillText('NEON SURVEILLANCE GRID // 07',256,572);
  const tex=new THREE.CanvasTexture(c);tex.colorSpace=THREE.SRGBColorSpace;tex.anisotropy=4;holoTexture=tex;return tex;
}
function addHoloBillboard(group,x,y,z,rotY,w,h){
  const frameMat=mat('#0a1016',.45,.65);
  const frame=new THREE.Mesh(new THREE.BoxGeometry(w+.34,h+.34,.16),frameMat);
  frame.position.set(x,y,z);frame.rotation.y=rotY;frame.castShadow=true;group.add(frame);
  const nx=Math.sin(rotY),nz=Math.cos(rotY);
  const screen=new THREE.Mesh(new THREE.PlaneGeometry(w,h),new THREE.MeshBasicMaterial({map:getHoloTexture(),transparent:true,opacity:.9,blending:THREE.AdditiveBlending,depthWrite:false,side:THREE.DoubleSide,toneMapped:false}));
  screen.position.set(x+nx*.12,y,z+nz*.12);screen.rotation.y=rotY;screen.renderOrder=3;group.add(screen);
  return screen;
}
function addTrafficSignal(group,x,z,rotY=0){
  const poleMat=detailedSurface('#1b262d','metal',831,.38,.78),lampMat=mat('#0b1115',.3,.4);
  const pole=new THREE.Mesh(new THREE.CylinderGeometry(.06,.085,5.4,10),poleMat);pole.position.set(x,2.7,z);pole.castShadow=true;group.add(pole);
  const arm=new THREE.Mesh(new THREE.BoxGeometry(4.4,.09,.09),poleMat);arm.position.set(x-2.2,5.32,z);arm.rotation.z=-.02;group.add(arm);
  const head=new THREE.Mesh(new THREE.BoxGeometry(.34,.92,.3),lampMat);head.position.set(x-4.25,4.84,z);head.castShadow=true;group.add(head);
  const red=new THREE.Mesh(new THREE.SphereGeometry(.09,12,10),new THREE.MeshBasicMaterial({color:'#ff2848',toneMapped:false}));red.position.set(x-4.25,5.12,z+.16);group.add(red);
  const halo=new THREE.Sprite(new THREE.SpriteMaterial({map:getLampGlowTexture(),color:'#ff2848',transparent:true,opacity:.5,blending:THREE.AdditiveBlending,depthWrite:false}));halo.position.set(x-4.25,5.12,z+.2);halo.scale.set(.9,.9,1);group.add(halo);
  for(const [oy,tone] of [[-.29,'#ffb43c'],[.07,'#39ff8a']]){const dark=new THREE.Mesh(new THREE.SphereGeometry(.075,10,8),mat(tone,.4,.2));dark.position.set(x-4.25,4.84+oy,z+.15);group.add(dark);}
}

export async function createWorld(onProgress = () => {}) {
  const started=performance.now();
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#07111f');
  scene.fog = new THREE.FogExp2('#101d31', .009);
  const camera = new THREE.PerspectiveCamera(72, innerWidth / innerHeight, .1, 240);
  camera.position.set(0, 5, 9);
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  const glContext = renderer.getContext();
  const debugInfo = glContext.getExtension('WEBGL_debug_renderer_info');
  const gpuName = debugInfo ? String(glContext.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL)) : '';
  const softwareRenderer = /swiftshader|llvmpipe|software/i.test(gpuName);
  renderer.softwareRenderer = softwareRenderer;
  renderer.info.autoReset=false;
  await loadPbrTextureSets(renderer,onProgress);
  const textureMs=Math.round(performance.now()-started);
  // Render into a fixed pixel budget instead of blindly multiplying by the
  // display pixel ratio. A 1440p/4K laptop panel with DPR 1.5 used to ask a
  // mid-range GPU for a 4K+ HDR frame plus bloom and shadows, which is the main
  // reason the game stuttered on cards that run Cyberpunk smoothly at 1080p.
  const qualityPixelBudget = quality => quality === 'performance' ? 1.3e6 : quality === 'balanced' ? 2.1e6 : 3e6;
  const qualityPixelCap = quality => quality === 'performance' ? 1 : quality === 'balanced' ? 1.08 : 1.25;
  let qualityName = 'high';
  let resolutionMode = ['auto','1080p','1440p','2160p'].includes(localStorage.getItem('ns_resolution')) ? localStorage.getItem('ns_resolution') : 'auto';
  let performanceScale = 1;
  const resolvePixelRatio = quality => {
    if (softwareRenderer) return Math.min(devicePixelRatio, .8);
    if (resolutionMode !== 'auto') {
      const targetHeight = resolutionMode === '2160p' ? 2160 : resolutionMode === '1440p' ? 1440 : 1080;
      return THREE.MathUtils.clamp((targetHeight / Math.max(1, innerHeight)) * performanceScale, .55, 4.5);
    }
    const budget = qualityPixelBudget(quality) * performanceScale * performanceScale;
    const budgetRatio = Math.sqrt(budget / Math.max(1, innerWidth * innerHeight));
    return Math.max(.55, Math.min(devicePixelRatio, budgetRatio, qualityPixelCap(quality)));
  };
  renderer.setPixelRatio(resolvePixelRatio(qualityName));
  renderer.outputColorSpace=THREE.SRGBColorSpace;
  renderer.toneMapping=THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure=1.18;
  renderer.setSize(innerWidth, innerHeight);
  renderer.shadowMap.enabled = !softwareRenderer;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  // A tiny neon "studio" is prefiltered into an environment map. It gives the
  // wet road, the scanned character and the katana believable specular
  // reflections instead of the flat look of unlit PBR materials.
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color('#02050a');
  const addEnvPanel = (color, intensity, width, height, position, rotation) => {
    const material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, toneMapped: false });
    material.color.set(color).multiplyScalar(intensity);
    const panel = new THREE.Mesh(new THREE.PlaneGeometry(width, height), material);
    panel.position.set(...position);
    if (rotation) panel.rotation.set(...rotation);
    envScene.add(panel);
  };
  addEnvPanel('#14304f', .7, 80, 80, [0, 36, 0], [Math.PI / 2, 0, 0]);
  addEnvPanel('#18d5ff', 2.4, 26, 12, [-18, 7, -10], [0, Math.PI / 2.6, 0]);
  addEnvPanel('#ff2e94', 2.2, 22, 10, [18, 8, 8], [0, -Math.PI / 2.8, 0]);
  addEnvPanel('#ff9d3c', 1.1, 14, 6, [0, 5, 24], [0, Math.PI, 0]);
  addEnvPanel('#5b74c8', .5, 40, 8, [0, 4, -26], [0, 0, 0]);
  const environmentTarget = pmrem.fromScene(envScene, .04);
  scene.environment = environmentTarget.texture;
  scene.environmentIntensity = .68;
  for (const child of envScene.children) { child.geometry.dispose(); child.material.dispose(); }
  pmrem.dispose();
  const hemisphere = new THREE.HemisphereLight('#8cb8d8','#101522',.72);scene.add(hemisphere);
  scene.add(new THREE.AmbientLight('#243a60',.38));
  const moon = new THREE.DirectionalLight('#5d84c8', .3);
  moon.position.set(18, 30, -22);
  scene.add(moon);
  // Soft front fill keeps scanned characters readable against the dark city
  // without flattening the neon key light or casting a second shadow.
  const fill = new THREE.DirectionalLight('#7fa6d8', .44);
  fill.position.set(-9, 11, 16);
  scene.add(fill);
  const sun = new THREE.DirectionalLight('#8dbdff',1.65);
  sun.position.set(-24, 38, 18); sun.castShadow = true;
  // 2048 over an 84 m play volume keeps crisp contact shadows for the fighter
  // while halving the shadow fill cost compared with the old 3072² map.
  sun.shadow.mapSize.set(2048,2048);
  const sc=sun.shadow.camera;
  Object.assign(sc,{near:.5,far:88,left:-32,right:32,top:32,bottom:-32});sc.updateProjectionMatrix();
  sun.shadow.normalBias=.021;sun.shadow.bias=-.00014;scene.add(sun,sun.target);
  const city = new THREE.Group(); scene.add(city);
  const cyanLight=new THREE.PointLight('#12cfff',38,42,2);cyanLight.position.set(-7,5,-9);city.add(cyanLight);
  const pinkLight=new THREE.PointLight('#ff319c',34,38,2);pinkLight.position.set(8,5,8);city.add(pinkLight);
  const violetLight=new THREE.PointLight('#9a58ff',30,34,2);violetLight.position.set(-10,4,12);city.add(violetLight);
  const asphaltBase = detailedSurface('#2c3338','asphalt',11,.42,.16);asphaltBase.envMapIntensity=1.7;
  // Large slabs need a much denser texture repeat than a 7 m facade; without
  // this the scanned asphalt normal map stretches into obvious soft blobs.
  const asphalt = tiledClone(asphaltBase, 20, 20);
  asphalt.envMapIntensity = 1.7;
  const sidewalk = detailedSurface('#6e716d','concrete',12,.7,.06);const lane = detailedSurface('#c2bda8','concrete',13,.82,.02);
  box(120, .35, 120, asphalt, 0, -.2, 0, city);
  // Keep road underlay below the displaced surface so pits remain visible.
  box(18,.16,110,asphalt,0,-.089,0,city);box(110,.16,18,asphalt,0,-.089,0,city);
  // The asphalt top is a real, gently displaced mesh: shallow irregular bowls,
  // worn crowns and soft edges break the perfectly planar road without affecting
  // the collision plane or creating noticeable bumps underfoot.
  city.add(
    makeUnevenRoadSurface(18, 110, 56, 320, asphalt, 37),
    makeUnevenRoadSurface(110, 18, 320, 56, asphalt, 83)
  );
  box(4, .17, 110, sidewalk, -11, -.026, 0, city); box(4, .17, 110, sidewalk, 11, -.026, 0, city);
  box(110, .17, 4, sidewalk, 0, -.026, -11, city); box(110, .17, 4, sidewalk, 0, -.026, 11, city);
  // Sidewalks receive a much softer displacement than the road: barely visible
  // slab settlement and worn patches, with no sharp lips that could catch feet.
  const sidewalkSurface = (width, depth, sx, sz, seed, x, z) => {
    const surface = makeUnevenRoadSurface(width, depth, sx, sz, sidewalk, seed, .24);
    surface.position.set(x, .081, z);
    return surface;
  };
  city.add(
    sidewalkSurface(4, 110, 18, 220, 121, -11, 0),
    sidewalkSurface(4, 110, 18, 220, 127, 11, 0),
    sidewalkSurface(110, 4, 220, 18, 133, 0, -11),
    sidewalkSurface(110, 4, 220, 18, 139, 0, 11)
  );
  // Raised curb stones separate the road from the pavement and catch the neon
  // highlights, which reads much more like a real street than a flat slab edge.
  const curbMat = detailedSurface('#8a8b83','concrete',15,.7,.04);
  for (const s of [-1,1]) {
    box(.24,.16,46,curbMat,s*9.05,.09,s*32,city);
    box(46,.16,.24,curbMat,s*32,.09,s*9.05,city);
    box(.26,.16,.26,curbMat,s*9.05,.09,s*9.05,city);
  }
  for (let z = -48; z <= 48; z += 5) box(.12, .025, 2.1, lane, 0, .09, z, city);
  for (let x = -48; x <= 48; x += 5) box(2.1, .025, .12, lane, x, .09, 0, city);
  // Puddles are simple meshes with clear-coat reflections: cheap, but they
  // read as genuine wet asphalt under the neon instead of a flat dark plane.
  const puddleMaterial = new THREE.MeshPhysicalMaterial({
    color:'#0a1b27',roughness:.055,metalness:.24,clearcoat:1,
    clearcoatRoughness:.048,envMapIntensity:2.05,
    transparent: true, opacity: .78, depthWrite: false
  });
  const puddles = [[-3.4,-6.2,1.7,1.05,.4],[4.2,-3.1,1.25,.8,-.7],[-5.6,2.8,2.1,1.2,.2],[2.9,5.4,1.45,.9,1.1],[-1.8,8.2,1.8,.7,-.3],[7.9,-7.4,1.5,1.1,.9],[-8,7,1.3,.85,-.9],[.8,1.6,1.1,.6,.3]];
  const puddleMeshes = [];
  let mirrorWaterMesh = null;
  for (const [px, pz, sx, sz, rot] of puddles) {
    if (px === -3.4 && pz === -6.2) {
      // The primary puddle is the only live reflector, even across cloned blocks.
      const mirrorWater = new Reflector(new THREE.CircleGeometry(1,48), {
        multisample:0,
        clipBias: .003,
        textureWidth: 768,
        textureHeight: 768,
        color:new THREE.Color('#9bc9ed')
      });
      mirrorWater.rotation.x = -Math.PI / 2;
      mirrorWater.rotation.z = rot;
      mirrorWater.position.set(px, .084, pz);
      mirrorWater.scale.set(sx, sz, 1);
      mirrorWater.renderOrder = 1;
      mirrorWater.userData.mirrorWater = true;
      const original=mirrorWater.onBeforeRender;
      let last=-Infinity;
      mirrorWater.onBeforeRender=function(r,s,c,...rest){
        if(s.overrideMaterial||c!==camera)return;
        const now=performance.now();
        if(now-last<(qualityName==='high'?32:65))return;
        last=now;original.call(this,r,s,c,...rest);
      };
      scene.add(mirrorWater);
      // The original district and its clones also have a lightweight fallback.
      const base=new THREE.Mesh(new THREE.CircleGeometry(1,48),puddleMaterial);
      base.rotation.copy(mirrorWater.rotation);base.scale.copy(mirrorWater.scale);base.position.set(px,.082,pz);
      city.add(base);puddleMeshes.push(base);
      mirrorWaterMesh = mirrorWater;
      continue;
    }
    const puddle = new THREE.Mesh(new THREE.CircleGeometry(1, 28), puddleMaterial);
    puddle.rotation.x = -Math.PI / 2;
    puddle.rotation.z = rot;
    puddle.position.set(px, .082, pz);
    puddle.scale.set(sx, sz, 1);
    puddle.renderOrder = 1;
    city.add(puddle);
    puddleMeshes.push(puddle);
  }
  // The mirror lives outside the cloned city, tracking the nearest district.
  const crosswalk = detailedSurface('#c9c7bc','concrete',14,.78,.02);
  for (let i = -4; i <= 4; i++) {
    box(1.05, .035, 5, crosswalk, i * 1.55, .1, -8, city);
    box(5, .035, 1.05, crosswalk, 8, .1, i * 1.55, city);
  }
  const colors = ['#77746c', '#625f59', '#777d7b', '#665f59', '#8a8174', '#58676a'];
  let seed = 1;
  const totalBuildings = 36;
  let builtBuildings = 0;
  let sliceStart=performance.now();
  const buildingColliders = [];
  const buildings = [];
  // A few parked cars break up the empty wet road, give the street a believable
  // scale and add headlight/taillight reflections. Kept parallel to the curb so
  // the centre lane stays clear for combat.
  for (const [cx, cz, ry, tone, id] of [[-8.15,-16.5,0,'#3b444b',1],[8.2,17.5,Math.PI,'#56262b',2],[8.3,-28,Math.PI,'#293b47',3]]) {
    makeParkedCar(city, cx, cz, ry, tone, id);
    buildingColliders.push({ type: 'box', minX: cx - 1.12, maxX: cx + 1.12, minZ: cz - 2.15, maxZ: cz + 2.15 });
  }
  // Lit vending machines along the plaza edges act as street-level neon
  // sources: their product panels and spill light break up the empty road and
  // read instantly as a lived-in city.
  for (const [vx, vz, ry, tone, id] of [[-10.4,-6.5,Math.PI/2,'#ff3f9b',1],[10.3,-9,-Math.PI/2,'#3fe6ff',2],[-10.2,8,Math.PI/2,'#ffb14a',3],[10.4,10.5,-Math.PI/2,'#a06bff',4]]) {
    makeVendingMachine(city, vx, vz, ry, tone, id);
    buildingColliders.push({ type: 'box', minX: vx - .64, maxX: vx + .64, minZ: vz - .64, maxZ: vz + .64 });
  }
  buildingColliders.push(addBusShelter(city,11.5,-16.5));
  onProgress(12, '正在生成街区建筑与楼层立面…');
  await yieldToUI();
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
      const x = sx * (17 + i * 9.5), z = sz * (17 + j * 9.5);
      const w = 7.2 + (i % 2) * 1.4, d = 7.2 + (j % 2) * 1.2, h = 8 + (i * 3 + j * 2 + (seed % 3) * 2);
      makeBuilding(city, x, z, w, d, h, colors[seed % colors.length], seed++);
      buildings.push({ x, z, w, d, h });
      // Solid footprint for the complete building: floors and facade details share one wall collider.
      buildingColliders.push({ type: 'box', minX: x - w / 2, maxX: x + w / 2, minZ: z - d / 2, maxZ: z + d / 2 });
      builtBuildings++;
      onProgress(12 + builtBuildings / totalBuildings * 62, `正在构建建筑模型 ${builtBuildings}/${totalBuildings}…`);
      if(performance.now()-sliceStart>=6){await yieldToUI();sliceStart=performance.now();}
    }
  }
  // Street-facing vertical signage gives the city a readable night silhouette
  // and a strong neon reflection source for the wet asphalt.
  const signTexts = [['拉面','#ff4f9e'],['義体','#37e8ff'],['電脳','#b06bff'],['酒場','#ffb343'],['改造','#39f5c0'],['夜城','#ff5470'],['霓虹','#5ec8ff'],['自販機','#ffd45c']];
  const signBuildings = buildings.slice().sort((a, b) => Math.hypot(a.x, a.z) - Math.hypot(b.x, b.z)).slice(0, 12);
  for (let i = 0; i < signBuildings.length; i++) {
    const b = signBuildings[i], [text, color] = signTexts[i % signTexts.length];
    const faceX = Math.abs(b.x) > Math.abs(b.z);
    let signX, signZ, rotationY;
    if (faceX) {
      signX = b.x > 0 ? b.x - b.w / 2 - .1 : b.x + b.w / 2 + .1;
      signZ = b.z + (i % 2 ? -.22 : .22) * b.d;
      rotationY = b.x > 0 ? -Math.PI / 2 : Math.PI / 2;
    } else {
      signX = b.x + (i % 2 ? -.22 : .22) * b.w;
      signZ = b.z > 0 ? b.z - b.d / 2 - .1 : b.z + b.d / 2 + .1;
      rotationY = b.z > 0 ? Math.PI : 0;
    }
    addNeonSign(city, signX, Math.min(b.h * .56, 3.1 + (i % 3) * 1.35), signZ, rotationY, text, color, 1.3, 2.6);
    addWetGlow(city, signX, signZ, color, faceX ? -Math.sign(signX) : 0, faceX ? 0 : -Math.sign(signZ));
  }
  addRooftopDetails(city,buildings);
  const trunk = detailedSurface('#59483a','bark',21,.96), leaves = detailedSurface('#435d4c','foliage',22,.94), bench = detailedSurface('#564b3e','wood',23,.88), bin = detailedSurface('#3c5257','metal',24,.44,.5);
  for (const [x, z] of [[-13, -13], [13, -13], [-13, 13], [13, 13], [-29, 0], [29, 0], [0, 29], [0, -29]]) {
    const t = new THREE.Mesh(new THREE.CylinderGeometry(.13,.29,2.35,16,5), trunk);
    t.position.set(x, 1.16, z); t.castShadow = true; t.receiveShadow=true; city.add(t);
    // Buttress roots and asymmetric branches break the single-cylinder silhouette.
    for(let rootSide=0;rootSide<5;rootSide++){
      const a=rootSide/5*Math.PI*2,rootCurve=new THREE.CatmullRomCurve3([
       new THREE.Vector3(x+Math.cos(a)*.08,.28,z+Math.sin(a)*.08),
       new THREE.Vector3(x+Math.cos(a)*.24,.16,z+Math.sin(a)*.24),
       new THREE.Vector3(x+Math.cos(a)*.43,.08,z+Math.sin(a)*.43)
      ]);
      const rootMesh=new THREE.Mesh(new THREE.TubeGeometry(rootCurve,8,.055,6,false),trunk);
      rootMesh.castShadow=true;city.add(rootMesh);
    }
    for(const [side,lean,height] of [[-1,-.62,1.05],[1,.58,1.18],[-1,.34,.82],[1,-.28,.9]]){
      const branch=new THREE.Mesh(new THREE.CylinderGeometry(.035,.105,height,10,3),trunk);
      branch.position.set(x+lean*.5,1.72+(height-1)*.25,z+side*.18);
      branch.rotation.z=-lean*.72;branch.rotation.x=side*.2;branch.castShadow=true;city.add(branch);
      const twig=new THREE.Mesh(new THREE.CylinderGeometry(.018,.045,.48,7),trunk);
      twig.position.set(x+lean*.92,2.12+(height-1)*.25,z+side*.32);
      twig.rotation.z=-lean*.95;twig.rotation.x=side*.3;city.add(twig);
    }
    // Three overlapping, non-uniform canopy tiers read as foliage masses rather
    // than a row of identical low-poly balls.
    for(const [ox,oy,oz,sx,sy,sz,rot] of [
      [0,2.72,0,1.02,1.02,.94,.12],[-.62,2.48,.18,.72,.78,.76,-.3],
      [.58,2.52,-.12,.78,.82,.72,.42],[-.12,3.18,.12,.78,.76,.78,.18],
      [.12,2.91,.62,.62,.68,.58,-.22],[.18,2.75,-.62,.65,.72,.62,.31]
    ]){
      const crown=new THREE.Mesh(new THREE.IcosahedronGeometry(1.12,2),leaves);
      crown.position.set(x+ox,oy,z+oz);crown.scale.set(sx,sy,sz);crown.rotation.y=rot;
      crown.castShadow=true;crown.receiveShadow=true;city.add(crown);
    }
    // Fine bark ridges catch grazing street light without adding heavy texture calls.
    for(let ridge=0;ridge<7;ridge++){
      const a=ridge/7*Math.PI*2,curve=new THREE.CatmullRomCurve3([
       new THREE.Vector3(x+Math.cos(a)*.145,.22,z+Math.sin(a)*.145),
       new THREE.Vector3(x+Math.cos(a+.08)*.13,1.02,z+Math.sin(a+.08)*.13),
       new THREE.Vector3(x+Math.cos(a+.16)*.085,2.05,z+Math.sin(a+.16)*.085)
      ]);
      city.add(new THREE.Mesh(new THREE.TubeGeometry(curve,10,.009,4,false),trunk));
    }
    // Treat the whole visible tree (trunk + low canopy) as a solid obstacle.
    buildingColliders.push({ type: 'circle', x, z, r: 1.12 });
  }
  for (const [x, z] of [[-9, -9], [9, -9], [-9, 9], [9, 9], [-20, 0], [20, 0], [-9, 20], [9, -20]]) { makeStreetLamp(city, x, z); buildingColliders.push({ type: 'circle', x: x + .38, z, r: .48 }); }
  // Sagging utility cables overhead complete the alley read and give the eye
  // something to follow into the fog.
  const cableMat=mat('#0a0d11',.58,.35);
  for(const [cz,cy,sag] of [[-15,6.4,.72],[-27,7.6,.9],[13,6.9,.66],[25,7.2,.84]]){
    const curve=new THREE.CatmullRomCurve3([
      new THREE.Vector3(-13.7,cy,cz),new THREE.Vector3(-6,cy-sag*.7,cz),
      new THREE.Vector3(0,cy-sag,cz),new THREE.Vector3(6,cy-sag*.7,cz),
      new THREE.Vector3(13.7,cy,cz)
    ]);
    city.add(new THREE.Mesh(new THREE.TubeGeometry(curve,28,.022,5,false),cableMat));
  }
  for(const [cx,cy,sag] of [[-15,6.1,.6],[15,6.6,.75]]){
    const curve=new THREE.CatmullRomCurve3([
      new THREE.Vector3(cx,cy,-13.7),new THREE.Vector3(cx,cy-sag*.7,-6),
      new THREE.Vector3(cx,cy-sag,0),new THREE.Vector3(cx,cy-sag*.7,6),
      new THREE.Vector3(cx,cy,13.7)
    ]);
    city.add(new THREE.Mesh(new THREE.TubeGeometry(curve,28,.02,5,false),cableMat));
  }
  // Weathered cast-iron manholes and storm drains add readable street-scale detail.
  const manholeMat=detailedSurface('#4b5558','metal',811,.68,.72),manholeEdge=detailedSurface('#202a2e','metal',812,.46,.82);
  for(const [x,z] of [[-4.8,-5.6],[4.8,5.6],[-5.4,4.2],[5.4,-4.2]]){
    const cover=new THREE.Mesh(new THREE.CylinderGeometry(.58,.58,.055,32),manholeMat);cover.position.set(x,.085,z);cover.castShadow=true;cover.receiveShadow=true;city.add(cover);
    const rim=new THREE.Mesh(new THREE.TorusGeometry(.59,.045,8,40),manholeEdge);rim.rotation.x=Math.PI/2;rim.position.set(x,.105,z);city.add(rim);
    for(let k=0;k<12;k++){const a=k/12*Math.PI*2,slot=new THREE.Mesh(new THREE.BoxGeometry(.24,.012,.025),manholeEdge);slot.position.set(x+Math.cos(a)*.3,.116,z+Math.sin(a)*.3);slot.rotation.y=-a;city.add(slot);}
  }
  const drainMat=detailedSurface('#263238','metal',813,.5,.8);
  for(const [x,z,rot] of [[-9,-2,0],[9,2,0],[-2,-9,Math.PI/2],[2,9,Math.PI/2]]){
    const grate=new THREE.Mesh(new THREE.BoxGeometry(1.35,.045,.34),drainMat);grate.position.set(x,.09,z);grate.rotation.y=rot;grate.castShadow=true;city.add(grate);
    for(let i=0;i<7;i++){const bar=new THREE.Mesh(new THREE.BoxGeometry(.035,.025,.3),manholeEdge);bar.position.set(x+(rot===0?(i-3)*.18:0),.12,z+(rot===Math.PI/2?(i-3)*.18:0));bar.rotation.y=rot;city.add(bar);}
  }
  for (const [x, z] of [[-8, -12], [8, 12], [-18, 8], [18, -8]]) {
    // Separate seat/backrest slats, steel braces and visible fasteners.
    box(2.2,.13,.16,bench,x,.66,z-.2,city);box(2.2,.13,.16,bench,x,.66,z,city);box(2.2,.13,.16,bench,x,.66,z+.2,city);
    box(.12,.68,.12,manholeEdge,x-.82,.34,z-.2,city);box(.12,.68,.12,manholeEdge,x+.82,.34,z-.2,city);
    for(const side of [-1,1])box(.12,.72,.12,manholeEdge,x+side*.82,.83,z+.22,city);
    for(let slat=0;slat<3;slat++)box(2.12,.12,.12,bench,x,.86+slat*.17,z+.22,city);
    for(const side of [-1,1])for(let bolt=0;bolt<3;bolt++){const bx=x+side*.82+(bolt-1)*.24;box(.045,.045,.018,manholeMat,bx,.74,z-.28,city);}
    buildingColliders.push({ type: 'box', minX: x - 1.12, maxX: x + 1.12, minZ: z - .38, maxZ: z + .38 });
  }
  for (const [x, z] of [[-10, 3], [10, -3], [-23, -13], [23, 13]]) {
    box(.75,1.05,.75,bin,x,.53,z,city);box(.84,.13,.84,manholeEdge,x,.12+1.05,z,city);
    box(.88,.08,.88,bin,x,1.14,z,city);box(.28,.12,.08,manholeEdge,x,1.23,z-.36,city);
    for(let rib=0;rib<5;rib++){const rx=x-.3+rib*.15;box(.035,.78,.025,manholeEdge,rx,.54,z-.39,city);}
    // A low cyan strip keeps the dark bin readable against the wet pavement.
    box(.8,.03,.8,glowMat('#12262c',.35,.35,'#2fd8ff',.55),x,1.03,z,city);
    buildingColliders.push({ type: 'box', minX: x - .48, maxX: x + .48, minZ: z - .48, maxZ: z + .48 });
  }
  // Curb bollards keep the pavement edge readable and give the wet street a
  // line of small cyan reflections. Instanced so the extra detail is cheap.
  const bollardPositions=[];
  for(let bz=-42;bz<=42;bz+=6){if(Math.abs(bz+8)<3||Math.abs(bz-8)<3)continue;bollardPositions.push([-9.55,bz],[9.55,bz]);}
  const postMat=detailedSurface('#202c34','metal',821,.42,.7),bandMat=glowMat('#2b4a52',.3,.4,'#3fe8ff',1.6);
  const postMesh=new THREE.InstancedMesh(new THREE.CylinderGeometry(.07,.1,.82,10),postMat,bollardPositions.length);
  const bandMesh=new THREE.InstancedMesh(new THREE.CylinderGeometry(.083,.083,.035,10),bandMat,bollardPositions.length);
  const dummy=new THREE.Object3D();
  bollardPositions.forEach(([bx,bz],i)=>{dummy.position.set(bx,.41,bz);dummy.updateMatrix();postMesh.setMatrixAt(i,dummy.matrix);dummy.position.set(bx,.62,bz);dummy.updateMatrix();bandMesh.setMatrixAt(i,dummy.matrix);});
  postMesh.instanceMatrix.needsUpdate=true;bandMesh.instanceMatrix.needsUpdate=true;postMesh.castShadow=true;postMesh.receiveShadow=true;city.add(postMesh,bandMesh);
  for(const [px,pz,s] of [[-10.7,1,1],[10.7,1.6,2],[-10.7,17.4,3],[10.7,21.2,4],[-10.7,-20.6,5]])buildingColliders.push(addPlanter(city,px,pz,s));
  for(const [hx,hz,s] of [[-10.2,-13.4,1],[10.1,14.3,2]])buildingColliders.push(addHydrant(city,hx,hz,s));
  buildingColliders.push(addUtilityCabinet(city,-12.2,-11.6,-1),addUtilityCabinet(city,12.2,16.4,1));
  addTrashPile(city,-9.55,3.95,1);addTrashPile(city,9.5,-3.9,2);
  addFacadeUtilities(city,buildings);
  // A rooftop surveillance hologram anchors the skyline and casts magenta
  // light onto the wet facades below.
  const holoBuilding=buildings.filter(b=>b.x<0&&b.z<0).sort((a,b)=>Math.hypot(a.x,a.z)-Math.hypot(b.x,b.z))[0]||buildings[0];
  const holoScreen=addHoloBillboard(city,holoBuilding.x,holoBuilding.h+3.3,holoBuilding.z+holoBuilding.d/2-.05,0,5.2,6.5);
  const holoLight=new THREE.PointLight('#ff3f9b',26,26,2);holoLight.position.set(holoBuilding.x,holoBuilding.h+2,holoBuilding.z+holoBuilding.d/2+1.2);city.add(holoLight);
  // Low-altitude traffic follows the open street canyon. Cars are deliberately
  // simple silhouettes; their light bars and engine glow carry the read at night.
  const traffic=[];
  for(const [tx,ty,tz,speed,dir,color,accent,offset] of [
    [-7.2,8.6,0,13,-1,'#5d6b78','#46e9ff',12],
    [7.4,10.8,0,9,1,'#5a4c63','#ff3f9b',58],
    [-7.6,12.2,0,17,1,'#4d5b60','#7fffe0',92],
    [6.9,7.7,0,8,-1,'#665b46','#ffc45e',124]
  ]){
    const car=makeHoverCar(color,accent,offset);car.position.set(tx,ty,tz);car.rotation.y=dir>0?Math.PI:0;city.add(car);
    traffic.push({car,x:tx,y:ty,dir,speed,offset,phase:offset*.37});
  }
  addTrafficSignal(city,8.7,-8.8);
  for (let i = 0; i < 26; i++) {
    const a = i / 26 * Math.PI * 2, r = 62 + (i % 4) * 6, h = 22 + (i * 7 % 30);
    box(7, h, 7, getDistantFacadeMaterial(i), Math.sin(a) * r, h / 2, Math.cos(a) * r, city);
    buildingColliders.push({ type: 'box', minX: Math.sin(a) * r - 3.5, maxX: Math.sin(a) * r + 3.5, minZ: Math.cos(a) * r - 3.5, maxZ: Math.cos(a) * r + 3.5 });
  }
  onProgress(78, '正在布置街灯、树木与街道设施…');
  await yieldToUI();
  onProgress(88, '正在配置阴影、霓虹光效与画面后处理…');
  await yieldToUI();
  const composer=new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene,camera));
  // Screen-space AO grounds feet, curb edges, props and facade recesses with
  // contact shading. It is reserved for the high preset to protect frame time.
  class StreetAO extends SSAOPass{
    setSize(w,h){const scale=Math.min(.6,Math.sqrt(1100000/Math.max(1,w*h)));super.setSize(Math.max(1,Math.round(w*scale)),Math.max(1,Math.round(h*scale)));}
    render(r,...args){
      const u=this.ssaoMaterial.uniforms;
      u.cameraProjectionMatrix.value.copy(camera.projectionMatrix);u.cameraInverseProjectionMatrix.value.copy(camera.projectionMatrixInverse);
      const visible=mirrorWaterMesh.visible,auto=r.shadowMap.autoUpdate;
      mirrorWaterMesh.visible=false;r.shadowMap.autoUpdate=false;
      try{super.render(r,...args);}finally{mirrorWaterMesh.visible=visible;r.shadowMap.autoUpdate=auto;}
    }
  }
  const ssaoPass=new StreetAO(scene,camera,1,1,16);
  ssaoPass.kernelRadius=5.5;ssaoPass.minDistance=.002;ssaoPass.maxDistance=.075;
  ssaoPass.enabled=false;
  composer.addPass(ssaoPass);
  const bloomPass=new UnrealBloomPass(new THREE.Vector2(innerWidth,innerHeight),.46,.6,.86);
  bloomPass.enabled=!softwareRenderer;
  composer.addPass(bloomPass);
  composer.addPass(new OutputPass());
  onProgress(94, '正在合并街区模型并优化绘制批次…');
  await yieldToUI();
  flushBoxBatches(city);
  // Collect every authored point light and lamp halo so the environment system
  // can fade neon spill and lamp glow down during daylight instead of leaving
  // noon lit like midnight.
  const nightLights=[],nightHalos=[];
  city.traverse(object=>{
    if(object.isPointLight)nightLights.push({light:object,base:object.intensity});
    if(object.isSprite&&object.userData.nightGlow)nightHalos.push({sprite:object,base:object.userData.nightGlow});
  });
  const environment = new EnvironmentSystem(scene,camera,hemisphere,sun,softwareRenderer,{nightLights,nightHalos,puddles:puddleMeshes,asphalt});
  const applyQuality = quality => {
    qualityName = quality === 'balanced' || quality === 'performance' ? quality : 'high';
    const ratio = resolvePixelRatio(qualityName);
    renderer.setPixelRatio(ratio);
    renderer.setSize(innerWidth, innerHeight);
    if (composer) {
      composer.setPixelRatio(ratio);
      composer.setSize(innerWidth, innerHeight);
    }
    const shadows = !softwareRenderer && qualityName !== 'performance';
    renderer.shadowMap.enabled = shadows;
    environment.allowShadows = shadows;
    environment.sun.shadow.autoUpdate = shadows && environment.daylight > .18;
    const shadowSize = qualityName === 'high' ? 2048 : 1024;
    if (environment.sun.shadow.mapSize.x !== shadowSize || environment.sun.shadow.mapSize.y !== shadowSize) {
      environment.sun.shadow.mapSize.set(shadowSize, shadowSize);
      if (environment.sun.shadow.map) { environment.sun.shadow.map.dispose(); environment.sun.shadow.map = null; }
    }
    environment.sun.shadow.needsUpdate = true;
    bloomPass.enabled = !softwareRenderer && qualityName !== 'performance';
    ssaoPass.enabled = !softwareRenderer && qualityName === 'high';
    mirrorWaterMesh.visible=!softwareRenderer&&qualityName!=='performance'&&environment.wetness>.09;
    renderer.shadowMap.needsUpdate = true;
    return { quality: qualityName, resolution: resolutionMode, pixelRatio: ratio, shadows, bloom: bloomPass.enabled, ambientOcclusion: ssaoPass.enabled };
  };
  const setResolution = mode => {
    resolutionMode = ['auto','1080p','1440p','2160p'].includes(mode) ? mode : 'auto';
    localStorage.setItem('ns_resolution', resolutionMode);
    applyQuality(qualityName);
    return { resolution: resolutionMode, pixelRatio: renderer.getPixelRatio(), width: renderer.domElement.width, height: renderer.domElement.height };
  };
  const setPerformanceScale = scale => {
    const next = THREE.MathUtils.clamp(Number(scale) || 1, .6, 1);
    if (Math.abs(next - performanceScale) < .005) return resolvePixelRatio(qualityName);
    performanceScale = next;
    applyQuality(qualityName);
    return renderer.getPixelRatio();
  };
  const getRenderStats = () => {
    const lights = { point: 0, directional: 0, spot: 0, hemisphere: 0, ambient: 0 };
    let meshes = 0, instancedMeshes = 0, skinnedMeshes = 0, objects = 0;
    scene.traverse(object => {
      objects++;
      if (object.isLight) {
        if (object.isPointLight) lights.point++;
        else if (object.isDirectionalLight) lights.directional++;
        else if (object.isSpotLight) lights.spot++;
        else if (object.isHemisphereLight) lights.hemisphere++;
        else if (object.isAmbientLight) lights.ambient++;
      }
      if (object.isMesh) { meshes++; if (object.isInstancedMesh) instancedMeshes++; if (object.isSkinnedMesh) skinnedMeshes++; }
    });
    return {
      quality: qualityName,
      resolution: resolutionMode,
      pixelRatio: renderer.getPixelRatio(),
      performanceScale,
      buffer: { width: renderer.domElement.width, height: renderer.domElement.height },
      calls: renderer.info.render.calls,
      triangles: renderer.info.render.triangles,
      lines: renderer.info.render.lines,
      geometries: renderer.info.memory.geometries,
      textures: renderer.info.memory.textures,
      programs: renderer.info.programs?.length ?? 0,
      bloom: bloomPass.enabled,
      ambientOcclusion: ssaoPass.enabled,
      textureMs,mirror:mirrorWaterMesh.visible,aoSize:[ssaoPass.width,ssaoPass.height],
      shadows: renderer.shadowMap.enabled,
      shadowAutoUpdate: environment.sun.shadow.autoUpdate,
      daylight: environment.daylight,
      shadowsQuality: environment.sun.shadow.mapSize.x,
      lights, objects, meshes, instancedMeshes, skinnedMeshes
    };
  };
  applyQuality(localStorage.getItem('ns_quality') || 'high');
  return {
    scene, camera, renderer, composer, city, buildingColliders, environment, pbrTextureKinds:Object.keys(pbrTextureSets),
    applyQuality, setResolution, setPerformanceScale, getRenderStats,
    update(dt) {
      mirrorWaterMesh.position.z=-6.2+Math.min(0,Math.round(camera.position.z/120))*120;
      mirrorWaterMesh.visible=!softwareRenderer&&qualityName!=='performance'&&environment.wetness>.09&&camera.position.distanceToSquared(mirrorWaterMesh.position)<900;
      const t=performance.now()*.001,span=150;
      for(const item of traffic){
        const p=((item.offset+t*item.speed)%span+span)%span;
        const z=item.dir>0?-span/2+p:span/2-p;
        item.car.position.set(item.x,item.y+Math.sin(t*.8+item.phase)*.22,z);
        item.car.rotation.z=Math.sin(t*.6+item.phase)*.035;
        item.car.rotation.x=Math.sin(t*.5+item.phase)*.02;
      }
      if(holoScreen)holoScreen.material.opacity=.78+Math.sin(t*7.5)*.04+Math.sin(t*1.9)*.05;
    },
    resize() {
      camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
      applyQuality(qualityName);
    },

  };
}