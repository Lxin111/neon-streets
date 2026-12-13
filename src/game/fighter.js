import * as THREE from 'three';
import {GameAudio} from './audio.js';
import {CombatFeel} from './feel.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkeleton } from 'three/addons/utils/SkeletonUtils.js';
const readSaved=(key,fallback)=>{try{const value=localStorage.getItem(key);if(value===null)return fallback;const parsed=JSON.parse(value);if(Array.isArray(fallback)&&!Array.isArray(parsed)){console.warn('存档格式异常，使用默认值：'+key);return fallback;}if(fallback&&typeof fallback==='object'&&!Array.isArray(fallback)&&(parsed===null||typeof parsed!=='object'||Array.isArray(parsed))){console.warn('存档格式异常，使用默认值：'+key);return fallback;}return parsed;}catch(error){console.warn('存档读取失败，使用默认值：'+key,error);return fallback;}};
const mat=(color,roughness=.55,metalness=0)=>new THREE.MeshStandardMaterial({color,roughness,metalness});
// A one-time inventory of every emissive material on a rig. Hit flashes and
// the death dissolve tint these in place, then restore their authored glow.
function collectEmissiveMaterials(root){
 const seen=new Set(),list=[];
 root?.traverse(o=>{
  if(!o.isMesh||!o.material)return;
  const materials=Array.isArray(o.material)?o.material:[o.material];
  for(const material of materials){
   if(!material||!material.emissive||seen.has(material))continue;
   seen.add(material);
   list.push({material,base:material.emissive.clone(),intensity:Number.isFinite(material.emissiveIntensity)?material.emissiveIntensity:1});
  }
 });
 return list;
}
function mesh(g,geo,material,pos,rot){const m=new THREE.Mesh(geo,material);m.position.set(...pos);if(rot)m.rotation.set(...rot);m.castShadow=true;m.receiveShadow=true;g.add(m);return m;}
function capsule(g,r,len,material,pos){return mesh(g,new THREE.CapsuleGeometry(r,len,5,10),material,pos);}
const loftCache=new Map(), surfaceCache=new Map();
function organicGeometry(profile,segments=32){
 const key=segments+':'+JSON.stringify(profile);
 if(loftCache.has(key))return loftCache.get(key);
 const rows=[];
 for(let k=0;k<profile.length-1;k++){
  const p0=profile[Math.max(0,k-1)],p1=profile[k],p2=profile[k+1],p3=profile[Math.min(profile.length-1,k+2)];
  for(let step=0;step<4;step++){const t=step/4,t2=t*t,t3=t2*t;rows.push(p1.map((v,i)=>.5*((2*v)+(-p0[i]+p2[i])*t+(2*p0[i]-5*v+4*p2[i]-p3[i])*t2+(-p0[i]+3*v-3*p2[i]+p3[i])*t3)));}
 }
 rows.push(profile[profile.length-1]);const vertices=[],indices=[];
 const uv=[];for(const [row,[y,rx,rz,cx=0,cz=0]] of rows.entries())for(let i=0;i<=segments;i++){const a=i/segments*Math.PI*2;uv.push(i/segments,row/(rows.length-1));vertices.push(cx+Math.cos(a)*Math.max(.001,rx),y,cz+Math.sin(a)*Math.max(.001,rz));}
 const descending=rows[rows.length-1][0]<rows[0][0];for(let j=0;j<rows.length-1;j++)for(let i=0;i<segments;i++){const a=j*(segments+1)+i,b=a+segments+1;if(descending)indices.push(a,a+1,b,b,a+1,b+1);else indices.push(a,b,a+1,b,b+1,a+1);}
 const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));g.setIndex(indices);g.computeVertexNormals();if(loftCache.size<320)loftCache.set(key,g);return g;
}
function organicMesh(parent,profile,material,pos=[0,0,0],segments=32){const m=new THREE.Mesh(organicGeometry(profile,segments),material);m.position.set(...pos);m.castShadow=true;m.receiveShadow=true;parent.add(m);return m;}
const slashTextureCache=new Map();
function slashTexture(color){
 const key=String(color||'#39dfff');
 if(slashTextureCache.has(key))return slashTextureCache.get(key);
 const size=512,canvas=document.createElement('canvas');canvas.width=canvas.height=size;
 const ctx=canvas.getContext('2d');ctx.clearRect(0,0,size,size);
 const base=new THREE.Color(key);
 const rgba=a=>`rgba(${Math.round(base.r*255)},${Math.round(base.g*255)},${Math.round(base.b*255)},${a})`;
 const cx=141,cy=256,radius=156;
 const drawCrescent=(width,alpha,blur,color,core)=>{
  ctx.save();ctx.strokeStyle=color;ctx.shadowColor=color;ctx.shadowBlur=blur;ctx.lineCap='round';
  const steps=72;
  for(let i=0;i<steps;i++){
   const t0=i/steps,t1=(i+1)/steps,t=(t0+t1)*.5;
   const taper=Math.pow(Math.sin(Math.PI*t),.55);
   const a0=-1.08+t0*2.16,a1=-1.08+t1*2.16;
   ctx.globalAlpha=alpha*Math.pow(Math.sin(Math.PI*t),1.15);
   ctx.lineWidth=Math.max(.35,width*taper);
   ctx.beginPath();ctx.arc(cx,cy,radius,a0,a1+(core?.006:0));ctx.stroke();
  }
  ctx.restore();
 };
 ctx.globalCompositeOperation='lighter';
 drawCrescent(34,.16,34,rgba(.75));
 drawCrescent(15,.4,16,rgba(.9));
 drawCrescent(5.2,.9,4,'rgba(235,252,255,.95)');
 drawCrescent(1.6,1,0,'rgba(255,255,255,1)',true);
 // subtle inner echo so the crescent has depth instead of reading as a flat sticker
 ctx.globalAlpha=.22;ctx.strokeStyle=rgba(.9);ctx.lineWidth=2.2;ctx.shadowColor=rgba(.9);ctx.shadowBlur=10;
 ctx.beginPath();ctx.arc(cx,cy,radius-23,-.86,.86);ctx.stroke();
 ctx.globalAlpha=1;
 const texture=new THREE.CanvasTexture(canvas);texture.colorSpace=THREE.SRGBColorSpace;texture.anisotropy=4;
 slashTextureCache.set(key,texture);return texture;
}
function slashWaveMaterial(color,opacity=.92){
 return new THREE.MeshBasicMaterial({map:slashTexture(color),color:'#ffffff',transparent:true,opacity,blending:THREE.AdditiveBlending,depthWrite:false,side:THREE.DoubleSide,toneMapped:false});
}
function makeHealthText(root,width,y){const canvas=document.createElement('canvas');canvas.width=256;canvas.height=64;const ctx=canvas.getContext('2d');ctx.font='bold 42px Arial';ctx.textAlign='center';ctx.textBaseline='middle';ctx.lineWidth=7;ctx.strokeStyle='#071018';ctx.strokeText('0/0',128,33);ctx.fillStyle='#ffffff';ctx.fillText('0/0',128,33);const texture=new THREE.CanvasTexture(canvas);texture.colorSpace=THREE.SRGBColorSpace;const sprite=new THREE.Sprite(new THREE.SpriteMaterial({map:texture,transparent:true,depthTest:false,depthWrite:false}));sprite.position.set(0,y+.005,.045);sprite.scale.set(width*.92,.17,1);sprite.renderOrder=20;root.add(sprite);return {sprite,canvas,ctx,texture};}
function setHealthDisplay(model,hp,maxHp,width=.94){const ratio=THREE.MathUtils.clamp((Number(hp)||0)/Math.max(1,Number(maxHp)||1),0,1);const show=model.alwaysShowHealth||ratio<.999;if(model.hpBack)model.hpBack.visible=show;if(model.hpFill){model.hpFill.visible=show;model.hpFill.scale.x=width*ratio;model.hpFill.position.x=-width/2+(width*ratio)/2;model.hpFill.material.color.set(ratio>.6?'#39e66b':ratio>.3?'#ff9b2f':'#ff3548');}if(model.hpText){model.hpText.sprite.visible=show;const {ctx,canvas,texture}=model.hpText;ctx.clearRect(0,0,canvas.width,canvas.height);const label=Math.max(0,Math.ceil(Number(hp)||0))+'/'+Math.max(1,Math.ceil(Number(maxHp)||1));ctx.font='bold 42px Arial';ctx.textAlign='center';ctx.textBaseline='middle';ctx.lineWidth=7;ctx.strokeStyle='#071018';ctx.strokeText(label,128,33);ctx.fillStyle='#ffffff';ctx.fillText(label,128,33);texture.needsUpdate=true;}}
const SWORDS=[{id:'red',name:'赤焰',color:'#ff354f'},{id:'orange',name:'烈阳',color:'#ff8a28'},{id:'yellow',name:'黄金',color:'#ffe45c'},{id:'green',name:'翠岚',color:'#4dff9a'},{id:'cyan',name:'青霆',color:'#39e9ff'},{id:'purple',name:'紫电',color:'#bd70ff'}];
function makeKatana(g,color){const sword=new THREE.Group();g.add(sword);sword.position.set(.48,1.05,.02);sword.rotation.set(0,0,-.25);
 mesh(sword,new THREE.CylinderGeometry(.022,.027,.36,8),mat('#17191d',.5),[0,-.05,0],[0,0,Math.PI/2]);
 mesh(sword,new THREE.BoxGeometry(.105,.03,.03),mat('#c5a45c',.35,.75),[0,.14,0]);
 const blade=mesh(sword,new THREE.BoxGeometry(.035,.78,.018),mat('#e4edf1',.2,.9),[0,.59,0],[0,0,-.06]);blade.material.emissive=new THREE.Color(color);blade.material.emissiveIntensity=.08;
 mesh(sword,new THREE.BoxGeometry(.043,.12,.025),mat('#22252a',.45),[0,.13,0]);return sword;}
function makeCloak(root){
 const geo=new THREE.PlaneGeometry(1.02,1.38,16,24),pos=geo.attributes.position;
 for(let i=0;i<pos.count;i++){const x=pos.getX(i),y=pos.getY(i),t=(1-y/1.38)/2;pos.setX(i,x*(.78+.22*t));}
 geo.attributes.position.needsUpdate=true;geo.computeVertexNormals();
 const material=new THREE.MeshStandardMaterial({color:'#7c1024',roughness:.82,metalness:.04,side:THREE.DoubleSide,transparent:true,opacity:.94});
 const cloak=new THREE.Mesh(geo,material);cloak.position.set(0,1.32,.39);cloak.rotation.x=.04;cloak.castShadow=true;root.add(cloak);
 const mantle=mesh(root,new THREE.BoxGeometry(1.02,.13,.38),mat('#a51e32',.62),[0,1.76,.12]);return {cloak,geo,mantle,base:Float32Array.from(pos.array)};
}
// The photogrammetry scan ships with a pale, cool-toned T-shirt texture.
// Instead of tinting the whole body (which turns skin into plastic), mask only
// bright, low-saturation, cool pixels in the fragment shader: scanned folds and
// shading stay intact while each gang member gets a different dark street outfit.
const GANG_LOOKS=[
 {id:'akuma',jacket:'#49525f',cloth:'#2c333c',accent:'#ff3b4f',rig:'rig',padSide:1,visor:false,beanie:true,pack:false,weapon:'pipe'},
 {id:'kage',jacket:'#38495e',cloth:'#293542',accent:'#3fe6ff',rig:'vest',padSide:-1,visor:true,beanie:false,pack:true,weapon:'pipe'},
 {id:'oni',jacket:'#5a523d',cloth:'#3a352a',accent:'#ffb14a',rig:'bandolier',padSide:1,visor:false,beanie:true,pack:false,weapon:'cleaver'},
 {id:'yurei',jacket:'#4b3a55',cloth:'#33283a',accent:'#a06bff',rig:'rig',padSide:-1,visor:true,beanie:false,pack:false,weapon:'pipe'}
];
let gearFabricBumpCache=null;
function gearFabricBump(){
 if(gearFabricBumpCache)return gearFabricBumpCache;
 const canvas=document.createElement('canvas');canvas.width=canvas.height=128;
 const ctx=canvas.getContext('2d');ctx.fillStyle='#808080';ctx.fillRect(0,0,128,128);
 let seed=1337;const rand=()=>{seed=(seed*1664525+1013904223)>>>0;return seed/4294967296;};
 for(let i=0;i<9000;i++){const v=96+Math.floor(rand()*64);ctx.fillStyle='rgb('+v+','+v+','+v+')';ctx.fillRect(rand()*128,rand()*128,1,1);}
 ctx.strokeStyle='#9a9a9a';ctx.globalAlpha=.3;for(let y=0;y<128;y+=3){ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(128,y);ctx.stroke();}ctx.globalAlpha=1;
 gearFabricBumpCache=new THREE.CanvasTexture(canvas);gearFabricBumpCache.wrapS=gearFabricBumpCache.wrapT=THREE.RepeatWrapping;gearFabricBumpCache.repeat.set(3,3);gearFabricBumpCache.colorSpace=THREE.NoColorSpace;
 return gearFabricBumpCache;
}
let gearMetalSurfaceCache=null;
function gearMetalSurface(){
 if(gearMetalSurfaceCache)return gearMetalSurfaceCache;
 const canvas=document.createElement('canvas');canvas.width=canvas.height=512;
 const ctx=canvas.getContext('2d');ctx.fillStyle='#808080';ctx.fillRect(0,0,512,512);
 let seed=90421;const rand=()=>{seed=(seed*1664525+1013904223)>>>0;return seed/4294967296;};
 ctx.globalAlpha=.24;
 for(let i=0;i<5200;i++){
  const y=rand()*512,len=8+rand()*150,v=105+Math.floor(rand()*65);
  ctx.strokeStyle='rgb('+v+','+v+','+v+')';ctx.lineWidth=.35+rand()*.9;
  ctx.beginPath();ctx.moveTo(rand()*512,y);ctx.lineTo(rand()*512+len,y+(rand()-.5)*1.3);ctx.stroke();
 }
 ctx.globalAlpha=.12;
 for(let i=0;i<420;i++){
  const x=rand()*512,y=rand()*512,len=2+rand()*14,v=90+Math.floor(rand()*95);
  ctx.strokeStyle='rgb('+v+','+v+','+v+')';ctx.lineWidth=.45+rand()*.65;
  ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x+(rand()-.5)*len,y+(rand()-.5)*len*.12);ctx.stroke();
 }
 ctx.globalAlpha=1;
 gearMetalSurfaceCache=new THREE.CanvasTexture(canvas);
 gearMetalSurfaceCache.colorSpace=THREE.NoColorSpace;
 gearMetalSurfaceCache.wrapS=gearMetalSurfaceCache.wrapT=THREE.RepeatWrapping;
 gearMetalSurfaceCache.repeat.set(2,2);gearMetalSurfaceCache.anisotropy=8;
 return gearMetalSurfaceCache;
}
function applyGangWardrobe(visual,look){
 visual.traverse(o=>{
  if(!o.isMesh)return;
  const material=o.material.clone();
  // Keep the base multiplier white: the mask below reads the decoded diffuse
  // texture, and a dimmed material color used to push shirt pixels under the
  // mask threshold so the wardrobe tint never applied.
  material.color.set('#ffffff');
  const jacket=new THREE.Color(look.jacket),rimColor=new THREE.Color(look.accent);
  material.onBeforeCompile=shader=>{
   shader.uniforms.uJacketColor={value:jacket};
   shader.uniforms.uRimColor={value:rimColor};
   shader.fragmentShader='uniform vec3 uJacketColor;uniform vec3 uRimColor;\n'+shader.fragmentShader;
   shader.fragmentShader=shader.fragmentShader
    .replace('#include <map_fragment>',`#include <map_fragment>
    float nsLum=dot(diffuseColor.rgb,vec3(.299,.587,.114));
    float nsMax=max(max(diffuseColor.r,diffuseColor.g),diffuseColor.b);
    float nsMin=min(min(diffuseColor.r,diffuseColor.g),diffuseColor.b);
    float nsSat=nsMax-nsMin;
    float nsWarm=diffuseColor.r-max(diffuseColor.g,diffuseColor.b);
    float nsShirt=smoothstep(.24,.36,nsLum)*(1.-smoothstep(.14,.22,nsSat))*(1.-smoothstep(.025,.07,nsWarm));
    vec2 stitch=vec2(0.);
    #ifdef USE_MAP
    stitch=vMapUv*vec2(530.,380.);
    #endif
    float weave=sin(stitch.x+stitch.y)*cos(stitch.x-stitch.y);
    float detail=1.-smoothstep(.35,1.8,length(fwidth(stitch)));
    vec3 nsFabric=uJacketColor*(.78+nsLum*.95)*(1.+.085*detail*weave);
    diffuseColor.rgb=mix(diffuseColor.rgb,nsFabric,nsShirt*.96);
   `)
    .replace('#include <emissivemap_fragment>',`#include <emissivemap_fragment>
    // Cheap fresnel rim keeps each gang silhouette readable against the
    // near-black street while the accent colour still identifies the crew.
    float nsRim=pow(1.-clamp(dot(normalize(vViewPosition),normal),0.,1.),2.3);
    // A whisper of bounce light lifts scanned skin and fabric out of the
    // crushed night shadows without turning the character into a glowing prop.
    totalEmissiveRadiance+=diffuseColor.rgb*.045;
    totalEmissiveRadiance+=uRimColor*(nsRim*.34+.01)*(.4+nsShirt*.6);
   `);
  };
  material.customProgramCacheKey=()=> 'ns-gang-woven-v2';
  material.needsUpdate=true;
  o.material=material;
  o.castShadow=true;o.receiveShadow=true;
 });
}
let contactShadowTextureCache=null;
function contactShadowTexture(){
 if(contactShadowTextureCache)return contactShadowTextureCache;
 const canvas=document.createElement('canvas');canvas.width=canvas.height=128;
 const ctx=canvas.getContext('2d');
 const gradient=ctx.createRadialGradient(64,64,4,64,64,62);
 gradient.addColorStop(0,'rgba(0,0,0,.68)');
 gradient.addColorStop(.42,'rgba(0,0,0,.38)');
 gradient.addColorStop(1,'rgba(0,0,0,0)');
 ctx.fillStyle=gradient;ctx.fillRect(0,0,128,128);
 contactShadowTextureCache=new THREE.CanvasTexture(canvas);
 contactShadowTextureCache.colorSpace=THREE.SRGBColorSpace;
 return contactShadowTextureCache;
}
function makeFighter(scene,isEnemy=false,index=0){
 const root=new THREE.Group();scene.add(root);const skin=mat(isEnemy?'#b88769':'#bd9278'),dark=mat('#171a20'),suit=mat(['#242b32','#30343b','#24242a','#343b40'][index%4]),shirt=mat('#d8d8d2'),red=mat('#8c1724',.58);
 // Soft contact shadow grounded every fighter, including at night when the
 // expensive sun shadow map is frozen. Without it the scanned body appears to
 // hover above the wet asphalt in the default 21:24 rain scene.
 const blob=new THREE.Mesh(new THREE.PlaneGeometry(isEnemy?1.3:1.05,isEnemy?1.3:1.05),new THREE.MeshBasicMaterial({map:contactShadowTexture(),transparent:true,opacity:isEnemy?.52:.34,depthWrite:false,toneMapped:false}));
 blob.rotation.x=-Math.PI/2;blob.position.y=.108;blob.renderOrder=1;blob.userData.contactShadow=true;blob.name='contact-shadow';root.add(blob);
 organicMesh(root,[[.94,.22,.2],[1.08,.34,.25],[1.3,.4,.28],[1.52,.43,.27],[1.7,.3,.22],[1.82,.18,.16]],isEnemy?suit:dark);organicMesh(root,[[1.12,.28,.12],[1.2,.34,.15],[1.38,.36,.17],[1.56,.34,.16],[1.68,.25,.13],[1.72,.16,.1]],isEnemy?suit:red,[0,0,-.24],36);
 let cloak=null,sword=null,gun=null;
 if(!isEnemy){
  organicMesh(root,[[1.86,.13,.13],[1.94,.21,.18],[2.08,.23,.19],[2.2,.19,.17],[2.27,.11,.12]],skin);
  mesh(root,new THREE.SphereGeometry(.29,16,10,0,Math.PI*2,0,Math.PI*.52),dark,[0,2.2,-.02]);
  mesh(root,new THREE.ConeGeometry(.34,.48,12),dark,[0,2.28,-.16],[Math.PI,0,0]);
  cloak=makeCloak(root);sword=makeKatana(root,'#ff354f');
 }else{
  organicMesh(root,[[1.86,.13,.13],[1.94,.21,.18],[2.08,.23,.19],[2.2,.19,.17],[2.27,.11,.12]],skin);mesh(root,new THREE.SphereGeometry(.25,14,8,0,Math.PI*2,0,Math.PI*.45),dark,[0,2.12,-.02]);
  mesh(root,new THREE.BoxGeometry(.1,.42,.035),shirt,[0,1.43,-.34]);mesh(root,new THREE.ConeGeometry(.07,.28,4),mat('#6d1821'),[0,1.37,-.37],[Math.PI,0,0]);
 }
 const armL=organicMesh(root,[[-.34,.075,.09],[-.22,.12,.12],[-.04,.14,.13],[.16,.13,.12],[.32,.09,.085]],isEnemy?suit:dark,[-.46,1.42,0]),armR=organicMesh(root,[[-.34,.075,.09],[-.22,.12,.12],[-.04,.14,.13],[.16,.13,.12],[.32,.09,.085]],isEnemy?suit:dark,[.46,1.42,0]);
 organicMesh(root,[[-.06,.07,.075],[.02,.11,.09],[.13,.1,.08],[.2,.055,.06]],skin,[-.48,1.12,0]);organicMesh(root,[[-.06,.07,.075],[.02,.11,.09],[.13,.1,.08],[.2,.055,.06]],skin,[.48,1.12,0]);
 const armor=mat(isEnemy?'#263747':'#202c3b',.28,.78),edge=mat('#718da0',.24,.82),glowMat=new THREE.MeshStandardMaterial({color:'#6ff4ff',metalness:.35,roughness:.2,emissive:'#10cfff',emissiveIntensity:1.35});
  organicMesh(root,[[1.37,.24,.055],[1.43,.3,.085],[1.55,.31,.09],[1.67,.28,.08],[1.72,.19,.055]],armor,[0,0,-.34],32);
  organicMesh(root,[[1.72,.17,.055],[1.76,.24,.065],[1.81,.21,.06],[1.84,.12,.04]],edge,[0,0,-.34],28);
  const reactor=mesh(root,new THREE.OctahedronGeometry(.105,1),glowMat,[0,1.53,-.47]);reactor.rotation.z=Math.PI/4;
  mesh(root,new THREE.CapsuleGeometry(.055,.36,5,10),edge,[-.34,1.42,-.23],[0,0,-.08]);
  mesh(root,new THREE.CapsuleGeometry(.055,.36,5,10),edge,[.34,1.42,-.23],[0,0,.08]);
  mesh(root,new THREE.BoxGeometry(.42,.09,.12),glowMat,[0,1.17,-.29]);
  const legL=organicMesh(root,[[-.28,.105,.12],[-.14,.14,.14],[.06,.16,.15],[.27,.14,.13],[.48,.1,.1]],mat('#111b28',.3,.72),[-.2,.48,0]),legR=organicMesh(root,[[-.28,.105,.12],[-.14,.14,.14],[.06,.16,.15],[.27,.14,.13],[.48,.1,.1]],mat('#111b28',.3,.72),[.2,.48,0]);
  for(const x of [-.2,.2]){
    mesh(root,new THREE.BoxGeometry(.31,.2,.5),armor,[x,.14,-.08]);
    mesh(root,new THREE.BoxGeometry(.28,.055,.47),edge,[x,.22,-.08]);
    mesh(root,new THREE.BoxGeometry(.31,.06,.08),glowMat,[x,.28,-.29]);
    mesh(root,new THREE.BoxGeometry(.32,.075,.18),armor,[x,.55,-.11]);
  }
  for(const x of [-.48,.48])mesh(root,new THREE.BoxGeometry(.23,.16,.2),armor,[x,1.05,-.03]);
  mesh(root,new THREE.BoxGeometry(.34,.105,.045),mat('#101c29',.18,.8),[0,2.04,-.225]);
  mesh(root,new THREE.BoxGeometry(.105,.025,.025),glowMat,[-.075,2.045,-.255]);
  mesh(root,new THREE.BoxGeometry(.105,.025,.025),glowMat,[.075,2.045,-.255]);
 mesh(root,new THREE.BoxGeometry(.29,.14,.44),dark,[-.2,.12,-.03]);mesh(root,new THREE.BoxGeometry(.29,.14,.44),dark,[.2,.12,-.03]);
 const hpBack=new THREE.Sprite(new THREE.SpriteMaterial({color:'#101820',depthTest:false}));hpBack.position.set(0,2.16,0);hpBack.scale.set(1.0,.12,1);hpBack.renderOrder=18;root.add(hpBack);const hpFill=new THREE.Sprite(new THREE.SpriteMaterial({color:'#39e66b',depthTest:false}));hpFill.position.set(0,2.16,.012);hpFill.scale.set(.94,.075,1);hpFill.renderOrder=19;root.add(hpFill);const hpText=makeHealthText(root,.94,2.16);
 if(isEnemy){gun=new THREE.Group();root.add(gun);gun.position.set(.48,1.08,-.18);mesh(gun,new THREE.BoxGeometry(.12,.14,.48),mat('#24282c',.35,.7),[0,0,-.18]);mesh(gun,new THREE.BoxGeometry(.07,.18,.12),mat('#16191d'),[0,-.12,-.08]);}
 return {root,armL,armR,legL,legR,sword,gun,cloak,hpBack,hpFill,hpText,anim:0,isEnemy};
}

function proceduralTexture(base,kind='fabric',seed=1){
 const key=[base,kind,seed].join(':');if(surfaceCache.has(key))return surfaceCache.get(key);
 const size=kind==='skin'?1024:512,canvas=document.createElement('canvas');canvas.width=canvas.height=size;const ctx=canvas.getContext('2d');ctx.fillStyle=base;ctx.fillRect(0,0,size,size);
 let n=(seed>>>0)||1;const rand=()=>{n=(n*1664525+1013904223)>>>0;return n/4294967296;};
 const image=ctx.getImageData(0,0,size,size),d=image.data;for(let i=0;i<d.length;i+=4){const v=(rand()-.5)*(kind==='skin'?22:kind==='stone'?38:18);d[i]=THREE.MathUtils.clamp(d[i]+v,0,255);d[i+1]=THREE.MathUtils.clamp(d[i+1]+v,0,255);d[i+2]=THREE.MathUtils.clamp(d[i+2]+v,0,255);}ctx.putImageData(image,0,0);
 if(kind==='fabric'){ctx.globalAlpha=.13;ctx.strokeStyle='#fff';for(let y=0;y<256;y+=4){ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(256,y);ctx.stroke();}ctx.globalAlpha=1;}
 if(kind==='skin'){
  // Warm, low-contrast pores replace the green speckling that read like stone.
  ctx.globalAlpha=.055;
  for(let i=0;i<Math.floor(size*size/95);i++){
   const x=rand()*size,y=rand()*size,r=.25+rand()*.85;
   ctx.fillStyle=rand()>.52?'#e9b49a':'#704b3e';
   ctx.beginPath();ctx.ellipse(x,y,r,r*(.7+rand()*.8),rand()*Math.PI,0,Math.PI*2);ctx.fill();
  }
  ctx.globalAlpha=.035;
  for(let i=0;i<190;i++){
   const x=rand()*size,y=rand()*size;
   ctx.strokeStyle=rand()>.5?'#e6ad91':'#795044';ctx.lineWidth=.35+rand()*.55;
   ctx.beginPath();ctx.moveTo(x,y);ctx.bezierCurveTo(x+rand()*8,y+rand()*4,x-rand()*8,y+rand()*8,x+(rand()-.5)*14,y+(rand()-.5)*10);ctx.stroke();
  }
  ctx.globalAlpha=1;
 }
 if(kind==='stone'){ctx.globalAlpha=.35;ctx.strokeStyle='#15191c';for(let i=0;i<48;i++){const x=rand()*256,y=rand()*256;ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x+(rand()-.5)*38,y+(rand()-.5)*48);ctx.stroke();}ctx.globalAlpha=1;}
 const tex=new THREE.CanvasTexture(canvas);tex.colorSpace=THREE.SRGBColorSpace;tex.wrapS=tex.wrapT=THREE.RepeatWrapping;tex.anisotropy=8;if(surfaceCache.size<48)surfaceCache.set(key,tex);return tex;
}
const skinBumpCache=new Map();
function proceduralSkinBump(seed=1){
 const key=seed>>>0;if(skinBumpCache.has(key))return skinBumpCache.get(key);
 const size=512,canvas=document.createElement('canvas');canvas.width=canvas.height=size;
 const ctx=canvas.getContext('2d');const image=ctx.createImageData(size,size);let n=(key||1);
 const rand=()=>{n=(n*1664525+1013904223)>>>0;return n/4294967296;};
 for(let i=0;i<image.data.length;i+=4){const v=124+Math.floor(rand()*9);image.data[i]=image.data[i+1]=image.data[i+2]=v;image.data[i+3]=255;}
 ctx.putImageData(image,0,0);ctx.globalAlpha=.12;
 for(let i=0;i<4200;i++){const r=.35+rand()*.85;ctx.fillStyle=rand()>.5?'#555555':'#aaaaaa';ctx.beginPath();ctx.arc(rand()*size,rand()*size,r,0,Math.PI*2);ctx.fill();}
 ctx.globalAlpha=1;const texture=new THREE.CanvasTexture(canvas);texture.colorSpace=THREE.NoColorSpace;texture.wrapS=texture.wrapT=THREE.RepeatWrapping;texture.repeat.set(2,2);texture.anisotropy=8;skinBumpCache.set(key,texture);return texture;
}
function texturedMat(color,kind,seed,roughness=.72,metalness=0){const map=proceduralTexture(color,kind,seed),bump=kind==='skin'?proceduralSkinBump(seed):null;return new THREE.MeshStandardMaterial({color,map,bumpMap:bump,bumpScale:kind==='skin'?.009:.025,roughness,metalness});}
function makeEliteSuit(scene,seed=0){
 const root=new THREE.Group();scene.add(root);const skin=texturedMat('#bd8e70','skin',seed+1,.82),suit=texturedMat(seed%2?'#252b35':'#171d27','fabric',seed+2,.88),pants=texturedMat('#171d27','fabric',seed+3,.9),shirt=texturedMat('#e4e5df','fabric',seed+4,.78),tie=mat(seed%2?'#6d1e2c':'#263f66',.72),shoe=mat('#111318',.3,.12),gold=mat('#b89a5b',.3,.72);
 const part=(geo,material,pos,scale,rot)=>{const m=new THREE.Mesh(geo,material);m.position.set(...pos);if(scale)m.scale.set(...scale);if(rot)m.rotation.set(...rot);m.castShadow=true;m.receiveShadow=true;root.add(m);return m;};
 part(organicGeometry([[-.48,.18,.15],[-.33,.32,.23],[-.08,.42,.29],[.17,.46,.3],[.38,.32,.23],[.52,.18,.15]],32),suit,[0,1.38,0],[1,.95,.72]);part(new THREE.BoxGeometry(.54,.62,.12),shirt,[0,1.43,-.28]);part(new THREE.BoxGeometry(.12,.58,.045),tie,[0,1.4,-.36]);
 for(const side of [-1,1])part(new THREE.BoxGeometry(.18,.62,.055),suit,[side*.17,1.45,-.35],[1,1,1],[0,0,side*.22]);
 part(organicGeometry([[1.9,.13,.13],[2.0,.2,.17],[2.15,.23,.19],[2.3,.18,.15],[2.38,.1,.1]],32),skin,[0,0,-.01],[.9,1.05,.9]);part(new THREE.SphereGeometry(.25,24,16,0,Math.PI*2,0,Math.PI*.45),mat('#25201d',.9),[0,2.18,.015],[1,1,.9]);part(new THREE.BoxGeometry(.32,.065,.075),skin,[0,1.99,-.22]);
 const armL=new THREE.Group(),armR=new THREE.Group();armL.position.set(-.43,1.62,0);armR.position.set(.43,1.62,0);root.add(armL,armR);
 for(const [g,side] of [[armL,-1],[armR,1]]){const upper=new THREE.Mesh(organicGeometry([[-.48,.07,.075],[-.36,.12,.11],[-.18,.14,.12],[0,.12,.1],[.12,.08,.075]],24),suit);upper.position.y=-.23;g.add(upper);const cuff=new THREE.Mesh(new THREE.CylinderGeometry(.12,.12,.09,12),shirt);cuff.position.y=-.46;g.add(cuff);const hand=new THREE.Mesh(new THREE.SphereGeometry(.105,16,12),skin);hand.position.y=-.57;g.add(hand);part(new THREE.SphereGeometry(.035,12,10),mat('#1c1715'),[side*.09,2.08,-.225]);}
 const legL=new THREE.Group(),legR=new THREE.Group();legL.position.set(-.2,.58,0);legR.position.set(.2,.58,0);root.add(legL,legR);
 for(const g of [legL,legR]){const thigh=new THREE.Mesh(organicGeometry([[-.58,.09,.1],[-.44,.14,.14],[-.22,.17,.16],[0,.15,.14],[.12,.1,.1]],24),pants);thigh.position.y=-.25;g.add(thigh);const boot=new THREE.Mesh(new THREE.BoxGeometry(.3,.16,.48),shoe);boot.position.set(0,-.55,-.08);g.add(boot);}
 const lens=new THREE.MeshStandardMaterial({color:'#101e29',metalness:.72,roughness:.19});
 const stripe=new THREE.MeshStandardMaterial({emissive:seed%2?'#69dfff':'#ff9955',emissiveIntensity:1.45,color:'#303740'});
 part(new THREE.CylinderGeometry(.258,.235,.115,36,1,true,Math.PI-1.35,2.7),lens,[0,2.11,-.04]);
 part(new THREE.CylinderGeometry(.26,.26,.012,36,1,true,Math.PI-1.15,2.3),stripe,[0,2.118,-.045]);
 for(const side of [-1,1])part(new THREE.SphereGeometry(.16,20,12),lens,[side*.425,1.71,0],[1.14,.7,1.35]);
 addFootShade(root,1.38);
 const hpBack=new THREE.Sprite(new THREE.SpriteMaterial({color:'#101820',depthTest:false}));hpBack.position.set(0,3.05,0);hpBack.scale.set(1.35,.15,1);hpBack.renderOrder=18;root.add(hpBack);const hpFill=new THREE.Sprite(new THREE.SpriteMaterial({color:'#39e66b',depthTest:false}));hpFill.position.set(0,3.05,.012);hpFill.scale.set(1.28,.09,1);hpFill.renderOrder=19;root.add(hpFill);const hpText=makeHealthText(root,1.28,3.05);
 return {root,armL,armR,legL,legR,hpFill,hpText,anim:0,isEnemy:true,eliteVisual:true};
}
// Hulk diagnostic collection and copy UI have been removed.
function hulkDiagnosticCode(){}
function hulkSnapshot(){return null;}
function addFootShade(root,size){
 const shade=new THREE.Mesh(new THREE.PlaneGeometry(size,size*.83),new THREE.MeshBasicMaterial({map:contactShadowTexture(),depthWrite:false,transparent:true,opacity:.64,toneMapped:false}));
 shade.rotation.x=-Math.PI/2;shade.position.y=.117;shade.userData.contactShadow=true;shade.renderOrder=2;root.add(shade);
}
function makeHulkBoss(scene){
 let root;
 try{root=new THREE.Group();scene.add(root);
 const skin=texturedMat('#8d8377','skin',91,.68),light=texturedMat('#a2988b','skin',92,.62),shadow=mat('#3c332c',.86),shorts=texturedMat('#3d3748','fabric',93,.9),hair=mat('#191817',.95),eye=new THREE.MeshStandardMaterial({color:'#2a0b0d',emissive:'#ff2638',emissiveIntensity:1.25,metalness:.2,roughness:.28}),crease=mat('#5c5147',.9),armor=texturedMat('#7f8b96','metal',94,.52,.24),armorLight=texturedMat('#b6c0c9','metal',95,.44,.3),armorDark=mat('#242b32',.7,.36),armorEdge=mat('#c9d4dc',.24,.9),cable=mat('#141313',.68,.2);
 for(const material of [skin,light,shadow,shorts,hair,eye,crease,armor,armorLight,armorDark,armorEdge,cable]){material.side=THREE.DoubleSide;material.needsUpdate=true;}
 // Sculpted loft meshes: continuous changing cross-sections replace the old stack of primitive balls.
 const loft=(profile,material,segments=40)=>{const g=organicGeometry(profile,segments);g.computeBoundingBox();g.computeBoundingSphere();const m=new THREE.Mesh(g,material);m.castShadow=true;m.receiveShadow=true;m.frustumCulled=false;m.visible=true;return m;};
 const add=(mesh,parent=root,pos=[0,0,0],rot=null)=>{mesh.position.set(...pos);if(rot)mesh.rotation.set(...rot);parent.add(mesh);return mesh;};
 const shape=(profile,material,parent,pos,rot)=>add(loft(profile,material),parent,pos,rot);
 // Wide trapezius, deep chest, narrow waist and powerful pelvis form one connected torso.
 shape([[.86,.34,.25],[1.02,.48,.31],[1.2,.51,.32],[1.38,.62,.36],[1.58,.78,.39],[1.78,.84,.4],[1.94,.72,.34],[2.08,.43,.27],[2.16,.27,.22]],skin,root);
 // Defined pectoral planes and abdominal plates are shallow sculpted surfaces, not spherical chunks.
 for(const side of [-1,1]){
  shape([[1.58,.025,.035,side*.04,-.30],[1.65,.18,.065,side*.24,-.29],[1.78,.22,.075,side*.25,-.285],[1.88,.13,.05,side*.2,-.27],[1.91,.02,.02,side*.12,-.26]],light,root);
  for(let row=0;row<3;row++)shape([[1.16-row*.14,.015,.018,side*.025,-.323],[1.2-row*.14,.105,.035,side*.14,-.315],[1.23-row*.14,.015,.018,side*.26,-.3]],skin,root);
  shape([[1.83,.02,.04,side*.57,-.02],[1.92,.18,.12,side*.67,-.01],[2.02,.24,.17,side*.68,0],[2.1,.1,.1,side*.57,0]],skin,root);
 }
 // Neck and head with a square jaw, heavy brow, cheek planes and visible ears.
 shape([[1.98,.2,.2],[2.12,.23,.22],[2.27,.22,.2]],skin,root);
 shape([[2.18,.17,.16],[2.23,.25,.21],[2.38,.29,.24],[2.57,.27,.23],[2.7,.18,.17],[2.74,.08,.1]],light,root);
 shape([[2.2,.16,.07,0,-.17],[2.27,.24,.055,0,-.19],[2.34,.21,.045,0,-.2]],skin,root);
 for(const side of [-1,1]){
  shape([[2.42,.035,.045,side*.115,-.205],[2.47,.13,.075,side*.125,-.205],[2.52,.17,.075,side*.12,-.18]],hair,root);
  const eyeSocket=new THREE.Mesh(new THREE.SphereGeometry(.075,20,14),shadow);eyeSocket.scale.set(1.25,.62,.42);add(eyeSocket,root,[side*.12,2.445,-.229]);
  const eyeMesh=new THREE.Mesh(new THREE.SphereGeometry(.047,20,14),eye);eyeMesh.scale.set(1.25,.72,.45);add(eyeMesh,root,[side*.12,2.445,-.254]);
  const iris=new THREE.Mesh(new THREE.SphereGeometry(.021,16,12),mat('#6c8a48',.32));add(iris,root,[side*.12,2.444,-.273]);
  const pupil=new THREE.Mesh(new THREE.SphereGeometry(.011,12,10),mat('#10140e',.2));add(pupil,root,[side*.12,2.444,-.284]);
  shape([[2.34,.018,.025,side*.25,-.01],[2.43,.07,.07,side*.29,0],[2.51,.025,.035,side*.26,0]],skin,root);
  shape([[2.27,.025,.035,side*.23,-.17],[2.32,.065,.055,side*.27,-.13],[2.37,.035,.035,side*.25,-.1]],skin,root);
  const ear=new THREE.Mesh(new THREE.SphereGeometry(.085,18,14),skin);ear.scale.set(.65,1.15,.55);add(ear,root,[side*.285,2.37,-.005]);
  const nostril=new THREE.Mesh(new THREE.SphereGeometry(.018,10,8),shadow);nostril.scale.set(1,.55,.6);add(nostril,root,[side*.045,2.31,-.264]);
 }
 shape([[2.49,.02,.025,0,-.22],[2.4,.045,.045,0,-.245],[2.35,.07,.055,0,-.23]],light,root);
 shape([[2.2,.03,.025],[2.22,.11,.045],[2.24,.13,.04]],shadow,root);
 shape([[2.285,.018,.018],[2.295,.095,.028],[2.305,.12,.025]],shadow,root);
 shape([[2.26,.018,.018],[2.27,.075,.025],[2.28,.09,.02]],light,root);
 // Short dark messy hair cap and side locks.
 shape([[2.58,.25,.21],[2.67,.29,.24],[2.75,.24,.2],[2.79,.12,.13]],hair,root);
 for(const side of [-1,1]){shape([[2.48,.035,.05,side*.25,0],[2.58,.07,.08,side*.26,0],[2.66,.035,.05,side*.23,0]],hair,root);const lock=new THREE.Mesh(new THREE.ConeGeometry(.075,.22,7),hair);add(lock,root,[side*.19,2.7,-.12],[0,0,side*.45]);}
 // Purple torn shorts with a shaped waistband and separate leg openings.
 shape([[.43,.34,.27],[.5,.48,.32],[.72,.5,.32],[.88,.43,.29],[.94,.36,.26]],shorts,root);
 shape([[.87,.38,.275],[.9,.4,.29],[.94,.36,.27]],shadow,root);
 // Cybernetic brute rig: matte chest armor, shoulder caps, reactor and exposed
 // cabling replace the bare "green monster" read with a street cyberpsycho.
 for(const side of [-1,1]){
  // Low-profile articulated shoulder shell. A beveled, angular plate follows
  // the deltoid line; its silhouette stays close to the arm instead of forming
  // the oversized saucer dome used by the previous version.
  const shoulder=new THREE.Group();
  shoulder.position.set(side*.76,1.96,-.015);
  shoulder.rotation.z=-side*.2;
  root.add(shoulder);
  const under=new THREE.Mesh(new THREE.SphereGeometry(.235,20,14),armorDark);
  under.scale.set(1.05,.72,.82);under.castShadow=true;shoulder.add(under);
  const plateShape=new THREE.Shape();
  plateShape.moveTo(-.30,.015);plateShape.quadraticCurveTo(-.27,.18,-.12,.215);
  plateShape.lineTo(.17,.19);plateShape.quadraticCurveTo(.31,.15,.34,.035);
  plateShape.lineTo(.25,-.115);plateShape.quadraticCurveTo(.04,-.19,-.19,-.13);
  plateShape.quadraticCurveTo(-.29,-.09,-.30,.015);
  const plateGeo=new THREE.ExtrudeGeometry(plateShape,{depth:.105,bevelEnabled:true,bevelSegments:3,steps:1,bevelSize:.025,bevelThickness:.025,curveSegments:8});
  plateGeo.translate(0,0,-.15);
  const shellPlate=new THREE.Mesh(plateGeo,armor);shellPlate.castShadow=true;shellPlate.receiveShadow=true;shoulder.add(shellPlate);
  const insetShape=new THREE.Shape();
  insetShape.moveTo(-.205,.025);insetShape.lineTo(-.12,.135);insetShape.lineTo(.13,.135);
  insetShape.lineTo(.245,.035);insetShape.lineTo(.16,-.075);insetShape.lineTo(-.13,-.075);insetShape.closePath();
  const insetGeo=new THREE.ExtrudeGeometry(insetShape,{depth:.018,bevelEnabled:true,bevelSegments:2,bevelSize:.009,bevelThickness:.008});
  insetGeo.translate(0,0,-.184);
  const inset=new THREE.Mesh(insetGeo,armorLight);inset.castShadow=true;shoulder.add(inset);
  const ridgeCurve=new THREE.CatmullRomCurve3([
   new THREE.Vector3(-.22,.11,-.205),new THREE.Vector3(-.11,.19,-.205),
   new THREE.Vector3(.10,.18,-.205),new THREE.Vector3(.25,.08,-.205)
  ]);
  shoulder.add(new THREE.Mesh(new THREE.TubeGeometry(ridgeCurve,20,.012,7,false),armorEdge));
  const lowerSeam=new THREE.CatmullRomCurve3([
   new THREE.Vector3(-.2,-.09,-.194),new THREE.Vector3(0,-.14,-.194),
   new THREE.Vector3(.2,-.08,-.194)
  ]);
  shoulder.add(new THREE.Mesh(new THREE.TubeGeometry(lowerSeam,16,.009,6,false),armorDark));
  for(const [bx,by] of [[-.22,.035],[.22,.035],[-.12,-.105],[.12,-.105]]){
   const bolt=new THREE.Mesh(new THREE.CylinderGeometry(.018,.018,.012,10),armorEdge);
   bolt.rotation.x=Math.PI/2;bolt.position.set(bx,by,-.205);shoulder.add(bolt);
  }
  const ventFrame=new THREE.Mesh(new THREE.BoxGeometry(.16,.042,.018),armorDark);
  ventFrame.position.set(0,-.025,-.205);shoulder.add(ventFrame);
  for(let v=-1;v<=1;v++){
   const slit=new THREE.Mesh(new THREE.BoxGeometry(.032,.009,.012),eye);
   slit.position.set(v*.045,-.025,-.22);shoulder.add(slit);
  }
  const joint=new THREE.Mesh(new THREE.CylinderGeometry(.105,.12,.16,14),armorDark);
  joint.rotation.z=Math.PI/2;joint.position.set(side*.27,-.17,.005);shoulder.add(joint);
  const fin=new THREE.Mesh(new THREE.BoxGeometry(.12,.045,.22),armorEdge);
  fin.position.set(0,.205,.035);fin.rotation.z=-side*.12;shoulder.add(fin);
  const armGuard=new THREE.Mesh(new THREE.BoxGeometry(.075,.26,.29),armor);armGuard.rotation.z=-side*.16;add(armGuard,root,[side*1.02,1.69,0]);
  const tubeCurve=new THREE.CatmullRomCurve3([new THREE.Vector3(side*.24,2.06,-.14),new THREE.Vector3(side*.38,1.93,-.24),new THREE.Vector3(side*.34,1.68,-.33)]);
  add(new THREE.Mesh(new THREE.TubeGeometry(tubeCurve,12,.032,6,false),cable),root,[0,0,0]);
 }
 // Tapered carapace over the upper torso: wide at the pecs, narrow at the
 // waist. A wrapped shell replaces the flat box that read as a bib.
 shape([[1.48,.72,.38],[1.56,.78,.40],[1.66,.83,.405],[1.78,.88,.42],[1.9,.81,.40],[2.02,.67,.34],[2.1,.49,.29],[2.16,.32,.25]],armor,root);
 const cuirassRim=new THREE.Mesh(new THREE.TorusGeometry(.7,.028,8,32),armorEdge);cuirassRim.rotation.x=Math.PI/2;cuirassRim.scale.z=.53;add(cuirassRim,root,[0,1.49,0]);
 const cuirassCollar=new THREE.Mesh(new THREE.TorusGeometry(.33,.026,8,28),armorEdge);cuirassCollar.rotation.x=Math.PI/2;cuirassCollar.scale.z=.78;add(cuirassCollar,root,[0,2.15,0]);
 const neckSeal=new THREE.Mesh(new THREE.RingGeometry(.22,.335,28),armorDark);neckSeal.rotation.x=-Math.PI/2;add(neckSeal,root,[0,2.155,0]);
 for(const side of [-1,1]){
  const pec=new THREE.Mesh(new THREE.SphereGeometry(.18,18,12),armor);pec.scale.set(1.15,.42,.18);pec.position.set(side*.27,1.92,-.4);pec.rotation.z=side*.08;pec.castShadow=true;root.add(pec);
  const strap=new THREE.Mesh(new THREE.BoxGeometry(.07,.34,.03),armorDark);strap.rotation.z=side*.3;add(strap,root,[side*.24,2.0,-.36]);
  const buckle=new THREE.Mesh(new THREE.BoxGeometry(.09,.055,.022),armorEdge);add(buckle,root,[side*.31,1.9,-.39]);
 }
 add(new THREE.Mesh(new THREE.BoxGeometry(.72,.035,.06),armorEdge),root,[0,2.045,-.33]);
 for(const side of [-1,1]){
  const seamCurve=new THREE.CatmullRomCurve3([new THREE.Vector3(side*.4,2.04,-.235),new THREE.Vector3(side*.55,1.94,-.255),new THREE.Vector3(side*.63,1.74,-.288),new THREE.Vector3(side*.56,1.54,-.268)]);
  add(new THREE.Mesh(new THREE.TubeGeometry(seamCurve,12,.014,6,false),armorDark),root);
 }
 const reactorMount=new THREE.Mesh(new THREE.CylinderGeometry(.17,.17,.055,20),armorDark);reactorMount.rotation.x=Math.PI/2;add(reactorMount,root,[0,1.76,-.415]);
 const reactor=new THREE.Mesh(new THREE.CylinderGeometry(.09,.09,.06,20),eye);reactor.rotation.x=Math.PI/2;add(reactor,root,[0,1.76,-.447]);
 const reactorRing=new THREE.Mesh(new THREE.TorusGeometry(.12,.02,8,24),armorEdge);add(reactorRing,root,[0,1.76,-.478]);
 const collar=new THREE.Mesh(new THREE.TorusGeometry(.25,.035,8,28),armorEdge);collar.rotation.x=Math.PI/2;collar.scale.z=.7;add(collar,root,[0,2.14,-.05]);
 const belt=new THREE.Mesh(new THREE.TorusGeometry(.64,.055,8,30),armorDark);belt.rotation.x=Math.PI/2;belt.scale.z=.58;add(belt,root,[0,1.37,0]);
 const beltBuckle=new THREE.Mesh(new THREE.BoxGeometry(.17,.13,.045),armorEdge);add(beltBuckle,root,[0,1.37,-.438]);
 // Layered tassets extend the armored silhouette down over the hip gap. The
 // exposed shorts used to read as a black speedo between chest and thighs.
 const tasset=(x,y,z,w,h,d,rx,ry,rz,tone=armor)=>{const plate=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),tone);plate.position.set(x,y,z);plate.rotation.set(rx,ry,rz);plate.castShadow=true;plate.receiveShadow=true;root.add(plate);const lame=new THREE.Mesh(new THREE.BoxGeometry(w*1.03,.062,d*1.12),armorLight);lame.position.set(0,h/2-.026,0);lame.castShadow=true;plate.add(lame);const edge=new THREE.Mesh(new THREE.BoxGeometry(w*.82,.018,d*.6),armorEdge);edge.position.set(0,-h/2+.018,-d*.22);plate.add(edge);return plate;};
 tasset(0,1.16,-.365,.34,.39,.075,.07,0,0);
 tasset(-.31,1.17,-.3,.3,.36,.07,.05,.24,.14);
 tasset(.31,1.17,-.3,.3,.36,.07,.05,-.24,-.14);
 tasset(-.565,1.2,-.02,.075,.35,.38,0,0,.12);
 tasset(.565,1.2,-.02,.075,.35,.38,0,0,-.12);
 tasset(0,1.17,.335,.36,.35,.075,-.06,Math.PI,0);
 // A lower belly lame closes the last dark gap above the thighs.
 tasset(0,.94,-.315,.3,.24,.06,-.05,0,0,armorDark);
 for(const [x,y,z] of [[0,1.15,-.408],[-.305,1.16,-.34],[.305,1.16,-.34]]){
  const vent=new THREE.Mesh(new THREE.BoxGeometry(.048,.15,.014),eye);vent.position.set(x,y,z);vent.rotation.x=.05;root.add(vent);
 }
 // Thick arms: broad deltoids taper into forearms and oversized fists; pivots remain animation-compatible.
 const armL=new THREE.Group(),armR=new THREE.Group();armL.position.set(-.79,1.82,0);armR.position.set(.79,1.82,0);root.add(armL,armR);
 for(const [g,side] of [[armL,-1],[armR,1]]){
  shape([[ -.04,.19,.2,0,0],[-.2,.25,.22,side*.03,0],[-.43,.22,.2,side*.06,0],[-.62,.17,.16,side*.1,0],[-.78,.19,.17,side*.13,0],[-.98,.16,.15,side*.16,0],[-1.1,.13,.13,side*.17,0]],skin,g);
  shape([[-1.04,.13,.14,side*.17,0],[-1.17,.19,.16,side*.18,-.01],[-1.34,.17,.14,side*.19,-.02],[-1.43,.1,.1,side*.19,-.02]],light,g);
  shape([[-1.35,.13,.13,side*.19,-.05],[-1.48,.19,.15,side*.2,-.07],[-1.62,.16,.13,side*.2,-.08]],skin,g);
  for(let finger=0;finger<4;finger++){const knuckle=new THREE.Mesh(new THREE.BoxGeometry(.065,.12,.09),light);add(knuckle,g,[side*(.1+finger*.065),-1.59,-.19]);}
  const guard=new THREE.Mesh(new THREE.CylinderGeometry(.21,.18,.44,12),armor);add(guard,g,[side*.2,-1.12,-.01]);
  add(new THREE.Mesh(new THREE.BoxGeometry(.045,.3,.02),eye),g,[side*.2,-1.12,-.18]);
 }
 // Heavy thighs, knees, calves and broad feet with planted proportions.
 const legL=new THREE.Group(),legR=new THREE.Group();legL.position.set(-.29,.56,0);legR.position.set(.29,.56,0);root.add(legL,legR);
 for(const g of [legL,legR]){
  shape([[.02,.2,.22],[ -.16,.25,.24],[ -.38,.23,.22],[ -.56,.17,.18],[ -.68,.17,.17],[ -.83,.19,.18],[ -.98,.15,.15]],skin,g);
  shape([[-.94,.15,.15],[-1.08,.17,.16],[-1.23,.14,.14],[-1.31,.12,.12]],light,g);
  shape([[-1.27,.12,.12],[-1.36,.16,.14],[-1.43,.2,.17]],skin,g);
  const foot=new THREE.Mesh(new THREE.BoxGeometry(.38,.2,.58),skin);add(foot,g,[0,-1.48,-.13]);
  const shin=new THREE.Mesh(new THREE.CylinderGeometry(.22,.19,.52,12),armor);add(shin,g,[0,-.78,-.02]);
  const thighPlate=new THREE.Mesh(new THREE.BoxGeometry(.3,.4,.08),armor);thighPlate.position.set(0,-.2,-.18);thighPlate.rotation.x=.05;thighPlate.castShadow=true;g.add(thighPlate);
  add(new THREE.Mesh(new THREE.BoxGeometry(.32,.07,.09),armorLight),thighPlate,[0,.17,0]);
  add(new THREE.Mesh(new THREE.BoxGeometry(.032,.16,.014),eye),thighPlate,[0,-.02,-.045]);
  const knee=new THREE.Mesh(new THREE.SphereGeometry(.2,16,12),armor);knee.scale.set(1,.8,.9);add(knee,g,[0,-.56,-.06]);
  add(new THREE.Mesh(new THREE.BoxGeometry(.045,.26,.02),eye),g,[0,-.8,-.2]);
 }
 root.traverse(o=>{if(o.isMesh){o.visible=true;o.frustumCulled=false;o.material.side=THREE.DoubleSide;o.material.needsUpdate=true;if(!o.geometry.boundingSphere)o.geometry.computeBoundingSphere();}});root.visible=true;const result={root,armL,armR,legL,legR,anim:0,isEnemy:true,bossVisual:'hulk'};hulkSnapshot(result,'model-created');return result;
 }catch(error){hulkDiagnosticCode('HULK_MODEL_CREATION_FAILED',{message:error?.message||String(error),stack:error?.stack||''});throw error;}
}
function makeOtherBoss(scene,type){
 const root=new THREE.Group();scene.add(root);
 const palettes={
  1:{base:'#22212a',trim:'#9e4654',glow:'#ef3853',dark:'#08090e'}, // Ghost Queen
  2:{base:'#98918c',trim:'#51464b',glow:'#ff405b',dark:'#171519'}, // Mutant Beast
  3:{base:'#25313c',trim:'#a6bac9',glow:'#ff9a3d',dark:'#101a24'}, // Mech Commander
  4:{base:'#26152f',trim:'#c15bff',glow:'#ff3c76',dark:'#100b1c'}, // Abyss Demon
  5:{base:'#303b45',trim:'#b9c4d0',glow:'#8ce9ff',dark:'#111821'}  // Death Knight
 };
 const p=palettes[type]||palettes[2], organic=type===2||type===4;
 const base=type===2?mat(p.base,.88,.02):texturedMat(p.base,organic?'stone':'metal',420+type,.72,organic?.78:.36);
 const dark=mat(p.dark,.34,.72),trim=mat(p.trim,.24,.82);
 // Boss trim receives a shared directional machining finish: fine anisotropic
 // grain in the normal/roughness response, with restrained scale to avoid noise.
 const bossGrain=gearMetalSurface();
 trim.map=bossGrain;trim.bumpMap=bossGrain;trim.roughnessMap=bossGrain;
 trim.bumpScale=.014;trim.roughness=.3;trim.metalness=.86;trim.needsUpdate=true;
 dark.roughness=.58;dark.metalness=.62;
 const glow=new THREE.MeshStandardMaterial({color:p.glow,emissive:p.glow,emissiveIntensity:2.2,metalness:.28,roughness:.2});
 const armorEdge=new THREE.MeshStandardMaterial({color:p.trim,metalness:.9,roughness:.24,emissive:p.glow,emissiveIntensity:.18});
 const part=(geo,material,pos,scale,rot,parent=root)=>{if(!geo)throw new Error('Boss detail received empty geometry at '+JSON.stringify(pos));geo.morphAttributes??={};const m=new THREE.Mesh(geo,material);m.position.set(...pos);if(scale)m.scale.set(...scale);if(rot)m.rotation.set(...rot);m.castShadow=true;m.receiveShadow=true;parent.add(m);return m;};
 const bossMesh=(geometry,material)=>{if(!geometry)throw new Error('Boss component received empty geometry');geometry.morphAttributes??={};return new THREE.Mesh(geometry,material);};
 const orb=(r,material,pos,scale,parent=root)=>part(new THREE.SphereGeometry(r,24,18),material,pos,scale,null,parent);
 const plate=(w,h,d,material,pos,rot)=>{
  const shape=new THREE.Shape(),cut=Math.min(w*.18,h*.16);
  shape.moveTo(-w/2+cut,-h/2);shape.lineTo(w/2-cut,-h/2);shape.lineTo(w/2,-h/2+cut);
  shape.lineTo(w/2,h/2-cut);shape.lineTo(w/2-cut,h/2);shape.lineTo(-w/2+cut,h/2);
  shape.lineTo(-w/2,h/2-cut);shape.lineTo(-w/2,-h/2+cut);shape.closePath();
  const bevel=Math.max(.002,Math.min(w*.055,h*.055,d*.22,.035));
  const geo=new THREE.ExtrudeGeometry(shape,{depth:d,steps:1,bevelEnabled:true,bevelSegments:2,bevelSize:bevel,bevelThickness:Math.min(d*.2,.025),curveSegments:2});
  geo.translate(0,0,-d/2);
  return part(geo,material,pos,null,rot);
 };
 const capePanel=(points,material,pos,rot,parent=root)=>{
  const shape=new THREE.Shape();shape.moveTo(points[0][0],points[0][1]);for(let i=1;i<points.length;i++)shape.lineTo(points[i][0],points[i][1]);shape.closePath();
  const geo=new THREE.ExtrudeGeometry(shape,{depth:.035,bevelEnabled:true,bevelSegments:2,bevelSize:.012,bevelThickness:.01,steps:1});geo.translate(0,0,-.0175);
  const m=part(geo,material,pos,null,rot,parent);m.material.side=THREE.DoubleSide;m.userData.restRotationZ=rot?.[2]??0;return m;
 };
 const bodyProfiles={
  1:[[.58,.34,.29],[.78,.42,.34],[1.05,.39,.31],[1.28,.46,.34],[1.5,.61,.39],[1.72,.68,.39],[1.9,.48,.31],[2.08,.31,.25],[2.2,.22,.2]],
  3:[[.55,.42,.34],[.78,.5,.4],[1.02,.48,.36],[1.28,.58,.42],[1.52,.72,.48],[1.76,.82,.48],[1.98,.66,.4],[2.13,.42,.31],[2.2,.3,.25]],
  4:[[.52,.42,.34],[.7,.55,.4],[.94,.58,.42],[1.2,.51,.38],[1.48,.55,.4],[1.72,.66,.44],[1.94,.58,.4],[2.12,.38,.3],[2.2,.26,.22]],
  5:[[.55,.4,.34],[.76,.48,.38],[1.02,.48,.37],[1.3,.55,.42],[1.56,.72,.48],[1.78,.78,.48],[1.98,.62,.4],[2.14,.42,.32],[2.22,.3,.24]]
 };
 const body=part(organicGeometry(type===2?[[.56,.38,.32],[.72,.54,.42],[1.0,.78,.52],[1.28,.82,.58],[1.56,.7,.52],[1.82,.94,.66],[2.05,.72,.5],[2.18,.42,.34]]:bodyProfiles[type]||bodyProfiles[5],40),base,[0,0,0]);
 const chest=plate(type===1?.78:type===2?1.42:type===3?1.5:type===4?1.12:1.28,.72,.26,trim,[0,1.68,-.66],[.04,0,0]);
 const core=orb(type===1?.12:type===4?.31:.2,glow,[0,1.62,-.82],[1,1.15,.42]);
 // Precision reactor housing: concentric machined rims, locking tabs and
 // short radial conduits make the chest core feel mounted into the armor.
 const coreRadius=type===1?.12:type===4?.31:.2;
 const housingRadius=coreRadius*1.48;
 const housingMat=type===2?trim:dark;
 part(new THREE.TorusGeometry(housingRadius,.027,8,36),housingMat,[0,1.62,-.846]);
 part(new THREE.TorusGeometry(housingRadius*.78,.012,6,32),glow,[0,1.62,-.858]);
 for(let i=0;i<4;i++){
  const a=i*Math.PI/2+Math.PI/4,x=Math.cos(a)*housingRadius*1.12,y=1.62+Math.sin(a)*housingRadius*1.12;
  const lock=part(new THREE.BoxGeometry(.075,.035,.035),trim,[x,y,-.842],[1,1,1],[0,0,a]);
  lock.castShadow=false;
 }
 for(const side of [-1,1]){
  const conduit=new THREE.CatmullRomCurve3([
   new THREE.Vector3(side*housingRadius*.8,1.62,-.85),
   new THREE.Vector3(side*(housingRadius+.09),1.68,-.79),
   new THREE.Vector3(side*(housingRadius+.17),1.76,-.72)
  ]);
  part(new THREE.TubeGeometry(conduit,12,.012,6,false),glow,[0,0,0]);
 }
 // Neck-to-torso transition: layered gorget, clavicle guards and rear spine plates.
 // These overlap the chest edge to hide the floating-head look in close views.
 const neckDark=type===2?dark:base;
 part(new THREE.CylinderGeometry(.235,.29,.2,20,1,true),neckDark,[0,2.19,-.015],[1,1,1],[0,0,0]);
 part(new THREE.TorusGeometry(.245,.035,8,28),trim,[0,2.25,-.015],[1,1,.92],[Math.PI/2,0,0]);
 for(const side of [-1,1]){
  const clavicle=plate(.48,.16,.095,type===2?dark:trim,[side*.28,2.08,-.37],[0,0,-side*.16]);
  clavicle.castShadow=true;
  plate(.28,.2,.075,dark,[side*.42,2.0,-.28],[0,0,-side*.24]);
  const collarStud=part(new THREE.SphereGeometry(.026,10,8),glow,[side*.36,2.12,-.435],[1,1,.5]);
  collarStud.castShadow=false;
 }
 plate(.36,.24,.09,dark,[0,2.12,-.39],[0,0,0]);
 // A segmented dorsal ridge gives rear camera angles a designed silhouette.
 for(let i=0;i<5;i++){
  const y=1.98-i*.22;
  const spinePlate=plate(.2-i*.018,.17,.075,i%2?base:trim,[0,y,.39+i*.012],[0,0,0]);
  spinePlate.castShadow=true;
  if(i<4)part(new THREE.SphereGeometry(.028,9,7),glow,[0,y-.105,.435+i*.012],[1,1,.55]);
 }

 // Head, crown/helmet and silhouette-defining facial structures.
 const headProfile=type===1?[[-.34,.22,.2],[-.24,.3,.25],[-.08,.34,.28],[.12,.32,.27],[.29,.25,.22],[.38,.12,.13]]:type===2?[[-.36,.28,.24],[-.22,.4,.34],[0,.49,.39],[.2,.43,.35],[.34,.3,.26],[.4,.16,.15]]:type===4?[[-.34,.24,.22],[-.2,.34,.28],[0,.39,.31],[.18,.36,.29],[.32,.27,.23],[.39,.14,.14]]:[[-.34,.25,.22],[-.2,.34,.29],[0,.4,.33],[.18,.37,.3],[.32,.28,.24],[.4,.15,.15]];
 const head=part(organicGeometry(headProfile,36),base,[0,2.48,-.05]);
 // Facial materials are initialized before the Mech Commander visor branch
 // consumes them. Their former declaration below the branch triggered a
 // temporal-dead-zone ReferenceError during Boss D construction.
 const eyeSocket=mat('#090d14',.42,.38);
 const eyeMats={
  1:new THREE.MeshStandardMaterial({color:'#ffd5db',emissive:'#ff264c',emissiveIntensity:1.7,metalness:.28,roughness:.18}),
  2:new THREE.MeshStandardMaterial({color:'#ffc0c6',emissive:'#ff304f',emissiveIntensity:1.8,metalness:.1,roughness:.3}),
  3:new THREE.MeshStandardMaterial({color:'#ffca7a',emissive:'#ff8731',emissiveIntensity:1.65,metalness:.45,roughness:.2}),
  4:new THREE.MeshStandardMaterial({color:'#ffb0c9',emissive:'#ff1d64',emissiveIntensity:2,metalness:.25,roughness:.18}),
  5:new THREE.MeshStandardMaterial({color:'#c6f4ff',emissive:'#65d9ff',emissiveIntensity:1.35,metalness:.65,roughness:.2})
 };
 const eyes=eyeMats[type]||glow;
 if(type===1){
  for(const side of [-1,1]){part(new THREE.ConeGeometry(.14,.9,8),trim,[side*.35,3.03,.02],[1,1,1],[0,0,-side*.32]);part(new THREE.TorusGeometry(.48,.045,8,32),glow,[0,2.8,-.02],[1,.72,1],[Math.PI/2,0,0]);}
  part(new THREE.ConeGeometry(.08,.8,8),glow,[0,3.35,-.02],[1,1,1],[0,0,Math.PI]);
  // Layered spectral mantle and trailing cloth panels.
  for(let i=0;i<5;i++){const a=(i/5)*Math.PI*2;part(new THREE.ConeGeometry(.24,1.45,7,1),dark,[Math.sin(a)*.66,.92,Math.cos(a)*.48],[1,1,.42],[.15,0,Math.sin(a)*.2]);}
  for(const side of [-1,1]){
   part(new THREE.CapsuleGeometry(.055,.72,4,8),glow,[side*.54,1.1,.1],[1,1.25,1],[0,0,-side*.48]);
   part(new THREE.ConeGeometry(.055,.78,9),glow,[side*.62,.48,-.26],[1,1,1],[Math.PI/2,0,-side*.18]);
  }
  for(let i=0;i<6;i++){const a=i/6*Math.PI*2;part(new THREE.SphereGeometry(.055,10,8),glow,[Math.cos(a)*.92,1.36+Math.sin(a)*.34,.16]);}
 }else if(type===2){
  // Crooked horns, jaw tusks, dorsal spines and asymmetrical growths.
  for(const side of [-1,1]){part(new THREE.ConeGeometry(.22,.92,7),trim,[side*.37,2.95,.06],[1,1,1],[0,0,-side*.58]);part(new THREE.ConeGeometry(.13,.55,7),dark,[side*.48,1.95,-.55],[1,1,1],[0,0,side*.38]);}
  for(let i=0;i<5;i++)part(new THREE.ConeGeometry(.13,.62,7),trim,[(i-2)*.27,2.05,.58],[1,1,1],[.42,0,0]);
  part(new THREE.ConeGeometry(.18,.5,7),trim,[0,2.27,-.54],[1,1,1],[Math.PI/2,0,0]);
  // Exposed toxin sac, layered cysts and hooked foreclaws give the beast a less human outline.
  orb(.38,base,[0,1.52,.72],[1.28,.88,.82]);
  orb(.19,glow,[0,1.54,1.02],[1,1,.58]);
  for(let i=0;i<5;i++){const x=(i-2)*.22;part(new THREE.ConeGeometry(.12,.48,7),trim,[x,2.12,.62],[1,1,1],[.32,0,x*.24]);}
  for(const side of [-1,1])for(let i=0;i<3;i++)part(new THREE.ConeGeometry(.065,.4,7),trim,[side*(.55+i*.09),.56-i*.02,-.34],[1,1,1],[Math.PI/2,0,-side*.18]);
 }else if(type===3){
  // Mech Commander helmet: layered command cowl and recessed panoramic visor.
  plate(1.04,.2,.62,dark,[0,2.73,-.04]);
  plate(.92,.17,.22,trim,[0,2.83,-.31],[.04,0,0]);
  plate(.78,.14,.16,glow,[0,2.55,-.48]);
  plate(.66,.105,.045,eyeSocket,[0,2.53,-.515]);
  plate(.48,.035,.018,eyes,[0,2.56,-.544]);
  plate(.2,.27,.16,armorEdge,[0,2.34,-.49],[.12,0,0]);
  for(const side of [-1,1]){
   plate(.28,.34,.17,trim,[side*.43,2.43,-.34],[0,0,-side*.22]);
   plate(.22,.25,.09,dark,[side*.49,2.31,-.43],[0,0,-side*.28]);
   plate(.16,.1,.045,glow,[side*.47,2.47,-.49],[0,0,-side*.2]);
   const ear=bossMesh(new THREE.CylinderGeometry(.105,.13,.11,12),dark);
   ear.rotation.x=Math.PI/2;ear.position.set(side*.58,2.57,-.24);root.add(ear);
   const earCap=bossMesh(new THREE.CylinderGeometry(.065,.065,.12,12),trim);
   earCap.rotation.x=Math.PI/2;earCap.position.set(side*.58,2.57,-.305);root.add(earCap);
   const antenna=bossMesh(new THREE.CylinderGeometry(.018,.028,.46,8),trim);
   antenna.position.set(side*.48,3.08,.02);root.add(antenna);
   const antennaTip=bossMesh(new THREE.SphereGeometry(.065,12,8),glow);
   antennaTip.position.set(side*.48,3.32,.02);root.add(antennaTip);
   plate(.22,.17,.12,armorEdge,[side*.27,2.22,-.35],[0,0,side*.16]);
  }
  plate(.38,.12,.11,dark,[0,2.18,-.39]);
  for(let i=0;i<4;i++){
   const vent=bossMesh(new THREE.BoxGeometry(.13,.018,.018),trim);
   vent.position.set((i-1.5)*.075,2.22,-.463);root.add(vent);
  }
  plate(.32,.36,.24,armorEdge,[0,2.98,-.015],[.12,0,0]);
  plate(.72,.1,.12,trim,[0,2.68,-.39]);
  for(let i=0;i<3;i++)plate(1.48-i*.12,.12,.7,trim,[0,2.13+i*.13,.02],[0,0,0]);
 }else if(type===4){
  for(const side of [-1,1]){part(new THREE.ConeGeometry(.22,1.2,8),trim,[side*.34,3.1,.05],[1,1,1],[0,0,-side*.46]);part(new THREE.ConeGeometry(.12,.7,8),dark,[side*.7,1.9,.02],[1,1,1],[0,0,side*.5]);}
  part(new THREE.TorusGeometry(.62,.07,10,36),glow,[0,1.45,-.5],[1,1,.55],[Math.PI/2,0,0]);
  for(let i=0;i<6;i++){const a=i/6*Math.PI*2;part(new THREE.ConeGeometry(.12,.65,7),trim,[Math.cos(a)*.8,1.6,Math.sin(a)*.65],[1,1,1],[0,0,Math.cos(a)*.65]);}
  // Ritual staff with a suspended shard and orbiting rune rings.
  const staff=new THREE.Group();staff.position.set(1.02,1.34,.12);staff.rotation.z=-.1;root.add(staff);
  part(new THREE.CylinderGeometry(.045,.075,2.65,12),dark,[0,.35,0],null,null,staff);
  part(new THREE.ConeGeometry(.19,.48,8),trim,[0,1.9,0],[1,1,1],[Math.PI,0,0],staff);
  orb(.22,glow,[0,2.08,0],[1,1,1],staff);
  part(new THREE.TorusGeometry(.34,.035,8,28),glow,[0,2.08,0],[1,1,1],[Math.PI/2,0,0],staff);
 }else{
  // Knight helm, brow ridge, gorget and layered shoulder pauldrons.
  part(new THREE.ConeGeometry(.48,.65,6),trim,[0,3.02,.02],[1,1,1],[Math.PI,0,0]);
  plate(.86,.16,.22,glow,[0,2.55,-.43]);
  for(const side of [-1,1]){part(new THREE.SphereGeometry(.42,16,12),trim,[side*.82,2.0,0],[1.35,.7,1]);part(new THREE.ConeGeometry(.18,.7,7),trim,[side*1.02,2.25,-.03],[1,1,1],[0,0,-side*.75]);}
  plate(1.3,.22,.55,dark,[0,2.05,.42]);
  // Segmented waist actuators, hydraulic pistons and illuminated chest telemetry.
  for(const side of [-1,1]){
   part(new THREE.CylinderGeometry(.055,.075,.62,10),trim,[side*.48,1.22,.16],[1,1,1],[0,0,side*.12]);
   for(let i=0;i<4;i++)plate(.09,.065,.045,glow,[side*(.28+i*.14),1.72,-.82],[0,0,0]);
  }
 }
 if(type===1){
  plate(.54,.48,.105,dark,[0,2.43,-.392],[0,0,0]);
  orb(.31,dark,[0,2.72,.015],[1.12,.44,.92]);
  for(const side of [-1,1]){const hairLock=new THREE.CatmullRomCurve3([new THREE.Vector3(side*.22,2.74,.12),new THREE.Vector3(side*.34,2.54,.3),new THREE.Vector3(side*.42,2.24,.42),new THREE.Vector3(side*.58,1.88,.52)]);part(new THREE.TubeGeometry(hairLock,26,.052,9,false),dark,[0,0,0]);}
  for(const side of [-1,1]){
   part(new THREE.SphereGeometry(.083,20,14),eyeSocket,[side*.14,2.52,-.465],[1,.78,.48]);
   part(new THREE.SphereGeometry(.046,18,12),eyes,[side*.14,2.52,-.495],[1,.8,.42]);
   part(new THREE.BoxGeometry(.17,.045,.04),dark,[side*.14,2.63,-.46],[1,1,1],[0,0,-side*.1]);
  }
  part(new THREE.ConeGeometry(.055,.2,8),dark,[0,2.34,-.49],[1,1,1],[Math.PI,0,0]);
  part(new THREE.TorusGeometry(.085,.016,6,18),dark,[0,2.23,-.48],[1,.42,1],[0,0,0]);
 }else if(type===2){
  orb(.28,dark,[0,2.28,-.34],[1.15,.72,.8]);
  for(const side of [-1,1]){
   part(new THREE.SphereGeometry(.09,18,12),eyeSocket,[side*.17,2.55,-.425],[1.3,.7,.5]);
   part(new THREE.SphereGeometry(.055,18,12),eyes,[side*.17,2.55,-.46],[1.2,.72,.5]);
   part(new THREE.ConeGeometry(.105,.44,8),trim,[side*.22,2.12,-.52],[1,1,1],[Math.PI,0,side*.2]);
  }
  part(new THREE.ConeGeometry(.085,.28,7),dark,[0,2.34,-.57],[1,1,1],[Math.PI,0,0]);
 }else if(type===3){
  plate(.68,.27,.11,dark,[0,2.48,-.405]);
  part(new THREE.BoxGeometry(.52,.055,.035),eyes,[0,2.52,-.474]);
  for(const side of [-1,1]){
   part(new THREE.CylinderGeometry(.075,.075,.045,16),trim,[side*.34,2.49,-.45],[1,1,1],[Math.PI/2,0,0]);
   part(new THREE.SphereGeometry(.045,16,12),eyes,[side*.34,2.49,-.485]);
   plate(.13,.29,.09,trim,[side*.34,2.35,-.38],[0,0,side*.16]);
  }
  for(let i=0;i<4;i++)part(new THREE.BoxGeometry(.055,.018,.02),glow,[(i-1.5)*.13,2.2,-.466]);
 }else if(type===4){
  plate(.5,.5,.105,dark,[0,2.43,-.397]);
  for(const side of [-1,1]){
   part(new THREE.SphereGeometry(.115,18,12),eyeSocket,[side*.15,2.53,-.46],[1.2,.66,.5]);
   part(new THREE.SphereGeometry(.065,18,12),eyes,[side*.15,2.53,-.49],[1.05,.7,.5]);
   part(new THREE.ConeGeometry(.095,.44,8),trim,[side*.23,2.77,-.36],[1,1,1],[0,0,-side*.48]);
   part(new THREE.ConeGeometry(.075,.32,8),trim,[side*.2,2.17,-.49],[1,1,1],[Math.PI,0,side*.18]);
  }
  part(new THREE.ConeGeometry(.09,.32,8),trim,[0,2.38,-.52],[1,1,1],[Math.PI,0,0]);
  part(new THREE.BoxGeometry(.24,.045,.035),dark,[0,2.22,-.51]);
 }else if(type===5){
  plate(.62,.4,.12,dark,[0,2.43,-.405]);
  plate(.48,.075,.035,eyes,[0,2.51,-.48]);
  for(const side of [-1,1]){
   plate(.17,.34,.1,trim,[side*.32,2.38,-.405],[0,0,side*.18]);
   for(let i=0;i<3;i++)part(new THREE.CylinderGeometry(.014,.014,.07,8),dark,[side*(.13+i*.055),2.27,-.49],[1,1,1],[Math.PI/2,0,0]);
  }
  plate(.12,.19,.09,trim,[0,2.29,-.48]);
 }
 // Optical glass assemblies: layered lenses, machined bezels and internal iris details.
 // The transparent outer surfaces catch scene reflections while the emissive
 // apertures remain readable in low-key neon lighting.
 const opticGlass=new THREE.MeshPhysicalMaterial({color:type===3?'#5b301d':'#173b4b',metalness:.42,roughness:.12,transparent:true,opacity:.46,depthWrite:false,clearcoat:1,clearcoatRoughness:.08});
 const opticRim=new THREE.MeshStandardMaterial({color:type===3?'#9b7857':'#9bbbc8',metalness:.94,roughness:.2});
 const opticGlow=new THREE.MeshStandardMaterial({color:p.glow,emissive:p.glow,emissiveIntensity:1.35,metalness:.48,roughness:.16});
 const optics=[];
 if(type===3){
  const visorFrame=part(new THREE.BoxGeometry(.72,.19,.065),dark,[0,2.515,-.478]);
  const visorGlass=part(new THREE.BoxGeometry(.635,.105,.018),opticGlass,[0,2.52,-.522]);
  visorGlass.material=opticGlass;optics.push(visorGlass);
  for(const side of [-1,1]){
   const rim=part(new THREE.TorusGeometry(.061,.012,8,24),opticRim,[side*.235,2.52,-.54],[1,.72,.42],[Math.PI/2,0,0]);
   const iris=part(new THREE.SphereGeometry(.034,16,12),opticGlow,[side*.235,2.52,-.548],[1,.72,.38]);
   iris.userData.bossOpticGlow=true;iris.userData.baseX=iris.position.x;optics.push(iris);rim.castShadow=false;
  }
  part(new THREE.BoxGeometry(.38,.012,.012),opticRim,[0,2.445,-.526]);
 }else if(type===5){
  for(const side of [-1,1]){
   const rim=part(new THREE.TorusGeometry(.078,.014,8,28),opticRim,[side*.19,2.55,-.49],[1,.72,.42],[Math.PI/2,0,0]);
   const lens=part(new THREE.SphereGeometry(.064,20,14),opticGlass,[side*.19,2.55,-.49],[1,.72,.3]);
   const iris=part(new THREE.SphereGeometry(.031,16,12),opticGlow,[side*.19,2.55,-.514],[1,.72,.3]);
   optics.push(lens,iris);rim.castShadow=false;
  }
  part(new THREE.BoxGeometry(.22,.035,.025),dark,[0,2.55,-.46]);
 }else if(type===1){
  for(const side of [-1,1]){
   const rim=part(new THREE.TorusGeometry(.067,.012,8,24),opticRim,[side*.14,2.52,-.515],[1,.78,.38],[Math.PI/2,0,0]);
   const lens=part(new THREE.SphereGeometry(.052,18,12),opticGlass,[side*.14,2.52,-.505],[1,.78,.34]);
   optics.push(lens);rim.castShadow=false;
  }
 }
 root.userData.bossOptics=optics;
 // Helmet engineering pass: recessed vents, edge rails and service fasteners.
 // These small constructed details are placed on the front-facing helmet planes.
 if(type===1){
  // Ghost Queen: narrow crown diadem and paired temple sensor housings.
  plate(.42,.075,.045,trim,[0,2.82,-.285],[0,0,0]);
  plate(.22,.035,.025,glow,[0,2.82,-.316],[0,0,0]);
  for(const side of [-1,1]){
   const temple=part(new THREE.SphereGeometry(.105,16,12),dark,[side*.355,2.52,-.16],[1.15,.72,.55]);
   temple.castShadow=true;
   part(new THREE.TorusGeometry(.073,.012,6,18),glow,[side*.355,2.52,-.218],[1,.72,.5],[Math.PI/2,0,0]);
   for(let i=0;i<3;i++)part(new THREE.BoxGeometry(.035,.012,.012),trim,[side*(.31+i*.035),2.36,-.49]);
  }
 }else if(type===2){
  // Mutant Beast: armored brow, cheek guards and paired respiratory ports.
  plate(.72,.12,.085,dark,[0,2.69,-.285],[0,0,0]);
  for(const side of [-1,1]){
   plate(.2,.26,.08,trim,[side*.31,2.35,-.37],[0,0,-side*.24]);
   const port=part(new THREE.CylinderGeometry(.045,.045,.022,12),dark,[side*.105,2.2,-.535],[1,1,1],[Math.PI/2,0,0]);
   port.castShadow=false;
   part(new THREE.TorusGeometry(.047,.009,6,16),trim,[side*.105,2.2,-.55],[1,1,.45],[Math.PI/2,0,0]);
  }
  for(let i=0;i<5;i++){
   const x=(i-2)*.105;
   part(new THREE.BoxGeometry(.045,.014,.012),glow,[x,2.17,-.555],[1,1,1],[0,0,(i-2)*.08]);
  }
 }else if(type===3){
  // Mech Commander: machined forehead brow and modular temple data ports.
  plate(.76,.11,.075,trim,[0,2.72,-.34],[0,0,0]);
  for(const side of [-1,1]){
   plate(.16,.3,.08,dark,[side*.43,2.48,-.27],[0,0,-side*.12]);
   for(let i=0;i<3;i++){
    const diode=part(new THREE.BoxGeometry(.035,.025,.018),i===1?glow:trim,[side*(.43+i*.045),2.48-i*.055,-.323]);
    diode.castShadow=false;
   }
  }
 }else if(type===4){
  // Abyss Demon: layered brow horns sockets and segmented forehead runes.
  plate(.62,.12,.075,dark,[0,2.7,-.32],[0,0,0]);
  for(let i=0;i<5;i++){
   const x=(i-2)*.09;
   part(new THREE.BoxGeometry(.035,.075,.018),glow,[x,2.66,-.37],[1,1,1],[0,0,(i-2)*.12]);
  }
  for(const side of [-1,1]){
   const hornSocket=part(new THREE.TorusGeometry(.105,.022,7,20),trim,[side*.24,2.77,-.12],[1,.82,.7],[Math.PI/2,0,0]);
   hornSocket.castShadow=false;
  }
 }else if(type===5){
  // Death Knight: layered brow visor, cheek rivets and narrow breathing grille.
  plate(.72,.13,.085,trim,[0,2.69,-.34],[0,0,0]);
  plate(.48,.035,.025,glow,[0,2.65,-.392],[0,0,0]);
  for(let row=0;row<2;row++)for(let col=0;col<5;col++){
   const x=(col-2)*.065;
   const vent=part(new THREE.BoxGeometry(.028,.012,.012),dark,[x,2.24-row*.028,-.535]);
   vent.castShadow=false;
  }
  for(const side of [-1,1]){
   const cheekBolt=part(new THREE.SphereGeometry(.026,10,8),trim,[side*.34,2.37,-.43]);
   cheekBolt.castShadow=false;
  }
 }
 // Optical micro-detail: inset irises, dark pupils and tiny specular lenses
 // create readable eye depth without changing each boss's established silhouette.
 if(type===3){
  for(let i=0;i<5;i++){
   const x=(i-2)*.095;
   part(new THREE.SphereGeometry(.022,12,8),eyeSocket,[x,2.52,-.496],[1,.62,.42]);
   part(new THREE.SphereGeometry(.011,10,7),eyes,[x,2.52,-.507],[1,.7,.35]);
  }
 }else if(type===5){
  for(const side of [-1,1]){
   const lens=part(new THREE.SphereGeometry(.035,16,10),eyeSocket,[side*.105,2.51,-.493],[1.55,.34,.38]);
   lens.castShadow=false;
   part(new THREE.SphereGeometry(.018,12,8),eyes,[side*.105,2.51,-.508],[1.5,.42,.3]);
   part(new THREE.SphereGeometry(.007,8,6),new THREE.MeshBasicMaterial({color:'#ffffff'}),[side*.105-.012,2.518,-.516]);
  }
 }else{
  const eyeX=type===2?.17:.15,eyeY=type===1?2.52:type===4?2.53:2.55;
  const eyeZ=type===1?-.518:type===2?-.482:-.512;
  for(const side of [-1,1]){
   const iris=part(new THREE.SphereGeometry(type===2?.035:.029,16,12),eyeSocket,
    [side*eyeX,eyeY,eyeZ],[1,.9,.34]);
   iris.castShadow=false;
   part(new THREE.SphereGeometry(type===2?.019:.016,12,9),eyes,
    [side*eyeX,eyeY,eyeZ-.014],[1,.92,.3]);
   part(new THREE.SphereGeometry(.007,8,6),new THREE.MeshBasicMaterial({color:'#ffffff'}),
    [side*eyeX-.008,eyeY+.009,eyeZ-.022],[1,1,.35]);
   const lid=part(new THREE.TorusGeometry(type===2?.087:.07,.012,6,20,Math.PI),
    type===4?trim:dark,[side*eyeX,eyeY+.005,eyeZ+.008],[1,.72,.38],[0,0,Math.PI]);
   lid.castShadow=false;
  }
 }
 // Distinctive upper-head silhouettes for the remaining campaign bosses.
 // Commander: segmented sensor crown and temple housings.
 if(type===3){
  plate(.58,.16,.12,dark,[0,2.86,-.02],[0,0,0]);
  for(let i=0;i<5;i++){
   const x=(i-2)*.105;
   const fin=part(new THREE.BoxGeometry(.065,.28,.075),trim,[x,2.99,-.005],[1,1,1],[0,0,(2-i)*.075]);
   fin.castShadow=true;
   part(new THREE.BoxGeometry(.032,.19,.018),glow,[x,3.0,-.052],[1,1,1],[0,0,(2-i)*.075]);
  }
  for(const side of [-1,1]){
   part(new THREE.CylinderGeometry(.105,.13,.09,12),dark,[side*.37,2.55,-.01],[1,1,1],[0,0,Math.PI/2]);
   part(new THREE.SphereGeometry(.075,14,10),glow,[side*.425,2.55,-.01],[1,.8,.6]);
   plate(.12,.3,.07,trim,[side*.34,2.35,-.16],[0,0,-side*.12]);
  }
 }
 // Abyss Demon: swept crown horns, layered brow and a floating energy arc.
 if(type===4){
  for(const side of [-1,1]){
   const hornCurve=new THREE.CatmullRomCurve3([
    new THREE.Vector3(side*.22,2.72,.02),
    new THREE.Vector3(side*.34,2.98,.04),
    new THREE.Vector3(side*.52,3.2,.1),
    new THREE.Vector3(side*.63,3.48,.16)
   ]);
   part(new THREE.TubeGeometry(hornCurve,24,.075,9,false),trim,[0,0,0]);
   part(new THREE.SphereGeometry(.105,14,10),dark,[side*.22,2.75,.02],[1,.8,.9]);
   plate(.22,.09,.055,glow,[side*.18,2.61,-.33],[0,0,-side*.12]);
  }
  const arcCurve=new THREE.EllipseCurve(0,0,.49,.25,Math.PI*.08,Math.PI*.92,false,0);
  const arcPoints=arcCurve.getPoints(40).map(v=>new THREE.Vector3(v.x,2.91,v.y+.02));
  part(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(arcPoints),48,.018,7,false),glow,[0,0,0]);
 }
 // Death Knight: enclosed visor brow, cheek flanges and a raised central crest.
 if(type===5){
  plate(.66,.19,.105,dark,[0,2.68,-.35],[0,0,0]);
  plate(.5,.055,.035,glow,[0,2.66,-.414],[0,0,0]);
  for(const side of [-1,1]){
   plate(.19,.38,.1,trim,[side*.31,2.42,-.31],[0,0,side*.16]);
   part(new THREE.ConeGeometry(.075,.36,7),dark,[side*.32,2.72,-.02],[1,1,1],[0,0,-side*.24]);
  }
  const crest=part(new THREE.ConeGeometry(.105,.48,6),trim,[0,2.98,-.01],[1,1,1],[0,0,0]);
  crest.rotation.x=.12;
  part(new THREE.BoxGeometry(.055,.26,.025),glow,[0,2.99,-.12],[1,1,1]);
 }
 // Fine facial planes and recessed mouth details: small layered forms catch the key light
 // and stop the six silhouettes reading as smooth masks at close range.
 const jawTone=type===2?dark:base;
 for(const side of [-1,1]){
  plate(type===2?.2:.17,.14,.055,type===3?trim:jawTone,[side*.235,2.29,-.455],[0,0,side*.16]);
  const cheekRivet=part(new THREE.SphereGeometry(.022,10,8),type===5?glow:trim,[side*.285,2.34,-.51],[1,1,.48]);
  cheekRivet.castShadow=false;
 }
 if(type!==3){
  const bridge=part(new THREE.CapsuleGeometry(.035,.16,3,8),type===2?trim:dark,[0,2.37,-.505],[1,.85,.5],[0,0,0]);
  bridge.castShadow=false;
 }
 const mouthBase=plate(type===2?.34:.28,.075,.045,dark,[0,2.205,-.49]);
 for(let i=0;i<4;i++){
  const x=(i-1.5)*(type===2?.068:.055);
  const tooth=part(new THREE.BoxGeometry(.018,.035,.012),type===2?trim:(type===5?glow:trim),[x,2.205,-.522]);
  tooth.castShadow=false;
 }
 // A subtle lower-jaw rim gives the face a readable transition into the neck.
 const jawRim=part(new THREE.CapsuleGeometry(.018,.31,3,8),trim,[0,2.13,-.445],[1,.8,.7],[0,0,Math.PI/2]);
 jawRim.castShadow=false;
 // Layered shoulder assemblies: a contoured pauldron, overlapping rim and
 // inset fasteners make the shoulder-to-arm transition read as constructed armor.
 for(const side of [-1,1]){
  const shoulderX=side*(type===2? .76:.72);
  const shoulder=part(new THREE.SphereGeometry(1,24,16),type===2?dark:trim,
   [shoulderX,1.91,-.035],[type===2?.43:.39,type===2?.31:.34,.34]);
  shoulder.rotation.z=-side*.16;
  const shoulderCap=part(new THREE.SphereGeometry(1,20,14),type===2?base:dark,
   [shoulderX,2.02,-.235],[.31,.19,.105]);
  shoulderCap.rotation.z=-side*.13;
  const rimCurve=new THREE.CatmullRomCurve3([
   new THREE.Vector3(shoulderX-side*.29,1.98,-.255),
   new THREE.Vector3(shoulderX-side*.17,1.82,-.31),
   new THREE.Vector3(shoulderX+side*.08,1.78,-.31),
   new THREE.Vector3(shoulderX+side*.27,1.9,-.25)
  ]);
  part(new THREE.TubeGeometry(rimCurve,22,.018,7,false),type===2?trim:glow,[0,0,0]);
  for(let k=0;k<3;k++){
   const rivet=part(new THREE.SphereGeometry(.027,10,8),type===2?glow:trim,
    [shoulderX+side*(k-1)*.16,1.94+(k===1?.1:0),-.337],[1,1,.48]);
   rivet.castShadow=false;
  }
  // Elbow coupler and forearm vambrace are separate pieces, preserving a
  // visible joint gap instead of one uninterrupted tube-like limb.
  part(new THREE.SphereGeometry(.155,16,12),dark,[side*.56,1.22,-.025],[1,.92,.82]);
  const forearm=part(new THREE.CapsuleGeometry(.135,.43,5,12),type===2?base:trim,
   [side*.57,.91,-.045],[1,1,.82],[0,0,side*.08]);
  const vambrace=plate(.25,.39,.09,type===2?dark:base,
   [side*.57,.94,-.166],[0,0,side*.08]);
  for(let k=0;k<2;k++)part(new THREE.SphereGeometry(.022,8,6),glow,
   [side*(.57+(k-.5)*.13),.94,-.22],[1,1,.5]);
  forearm.castShadow=true;vambrace.castShadow=true;
 }
 // Anatomical waist transition and layered abdominal armor. Each segment is
 // individually beveled and slightly offset so the torso reads as constructed
 // anatomy rather than a single smooth primitive.
 const abdomenTone=type===2?dark:(type===4?base:dark);
 const abdomenZ=type===2?-.505:-.445;
 plate(type===2?1.02:.82,.18,.11,trim,[0,1.39,abdomenZ],[0,0,0]);
 for(let row=0;row<3;row++){
  const y=1.25-row*.19;
  const width=(type===2?1.08:.78)-row*.12;
  plate(width,.145,.075,row===1?base:abdomenTone,[0,y,abdomenZ-.055],[0,0,0]);
  const seam=part(new THREE.BoxGeometry(width*.76,.012,.012),trim,[0,y-.066,abdomenZ-.098]);
  seam.castShadow=false;
  for(const side of [-1,1]){
   const fastener=part(new THREE.SphereGeometry(.018,8,6),glow,
    [side*(width*.39),y,abdomenZ-.102],[1,1,.45]);
   fastener.castShadow=false;
  }
 }
 // Rib-side plates follow the torso taper and expose small dark separation gaps.
 for(const side of [-1,1]){
  for(let row=0;row<3;row++){
   const rib=plate(.19,.23,.065,row===1?trim:base,
    [side*(.48-row*.045),1.48-row*.2,-.27-row*.025],[0,0,side*.2]);
   rib.castShadow=true;
  }
  plate(.38,.2,.12,dark,[side*.43,.91,-.24],[0,0,side*.12]);
  plate(.31,.12,.08,trim,[side*.43,.9,-.315],[0,0,side*.12]);
 }
 // Small vent slots and edge fasteners give close-up shots readable scale.
 for(let row=0;row<2;row++)for(let col=0;col<4;col++){
  const x=(col-1.5)*.105;
  const vent=part(new THREE.BoxGeometry(.045,.012,.012),dark,[x,1.69-row*.055,-.815]);
  vent.castShadow=false;
 }
 // Long silhouette pieces from the concept sheet: cloth, crystal, and armor extensions.
 if(type===1){
  // Black-red split mantle with torn pointed ends.
  const clothPoints=[[-.26,.18],[.02,.24],[.19,-.34],[.24,-1.18],[.07,-1.04],[-.07,-.78],[-.22,-1.22],[-.25,-.48]];
  for(const side of [-1,1]){
   const mantle=capePanel(clothPoints.map(([x,y])=>[x*side,y]),dark,[side*.31,1.62,.53],[0,side*.12,side*.1]);
   const redTail=capePanel([[-.055,.08],[.055,.08],[.11,-.56],[.04,-.96],[-.04,-.72]].map(([x,y])=>[x*side,y]),trim,[side*.31,1.62,.50],[0,side*.12,side*.1]);
   root.userData.capePanels??=[];root.userData.capePanels.push(mantle,redTail);
   const hairCurve=new THREE.CatmullRomCurve3([new THREE.Vector3(side*.15,2.72,-.02),new THREE.Vector3(side*.27,2.54,.22),new THREE.Vector3(side*.35,2.22,.34),new THREE.Vector3(side*.48,1.94,.4)]);
   part(new THREE.TubeGeometry(hairCurve,28,.075,10,false),dark,[0,0,0],null,null,root);
  }
  const centralMantle=capePanel([[-.16,.2],[.16,.2],[.22,-.55],[.06,-1.28],[-.02,-1.02],[-.18,-1.36]],dark,[0,1.32,.62],[0,0,0]);root.userData.capePanels.push(centralMantle);
  const redEdge=new THREE.CatmullRomCurve3([new THREE.Vector3(-.42,1.55,.52),new THREE.Vector3(-.36,1.05,.58),new THREE.Vector3(-.25,.55,.6),new THREE.Vector3(-.22,.35,.61)]);
  part(new THREE.TubeGeometry(redEdge,22,.012,6,false),glow,[0,0,0],null,null,root);
 }
 if(type===2){
  // Layered dark carapace and branching hot-red fissures across the shoulders.
  const shell=part(new THREE.DodecahedronGeometry(.58,1),dark,[0,1.74,.61],[1.55,.92,.7]);
  shell.rotation.x=-.16;shell.rotation.z=.04;
  const crackMat=new THREE.MeshStandardMaterial({color:'#ff5269',emissive:'#e21b3b',emissiveIntensity:1.85,roughness:.3});
  const crackPaths=[
   [[-.82,1.85,-.23],[-.55,1.72,-.42],[-.36,1.49,-.51],[-.12,1.37,-.5]],
   [[.82,1.85,-.23],[.55,1.72,-.42],[.36,1.49,-.51],[.12,1.37,-.5]],
   [[-.44,2.1,-.25],[-.2,1.92,-.48],[0,1.81,-.53],[.24,1.62,-.51]],
   [[.48,2.06,-.24],[.26,1.9,-.48],[.06,1.71,-.53],[-.14,1.57,-.51]]
  ];
  for(const path of crackPaths){const curve=new THREE.CatmullRomCurve3(path.map(([x,y,z])=>new THREE.Vector3(x,y,z)));part(new THREE.TubeGeometry(curve,24,.017,6,false),crackMat,[0,0,0]);}
  for(const side of [-1,1]){
   part(new THREE.ConeGeometry(.22,.72,7),dark,[side*.94,1.82,.48],[1,1,1],[0,0,-side*.42]);
   part(new THREE.ConeGeometry(.12,.42,7),trim,[side*1.05,1.75,.3],[1,1,1],[0,0,-side*.5]);
  }
 }
 if(type===3){
  // Twin shoulder cannons with open muzzles, segmented heat collars and a power backpack.
  for(const side of [-1,1]){
   const barrel=new THREE.Group();barrel.position.set(side*.96,2.34,-.32);barrel.rotation.x=Math.PI/2;barrel.userData.restZ=barrel.position.z;root.add(barrel);root.userData.shoulderCannons??=[];root.userData.shoulderCannons.push(barrel);
   part(new THREE.CylinderGeometry(.145,.18,.86,16),dark,[0,0,-.18],null,null,barrel);
   part(new THREE.CylinderGeometry(.105,.105,.05,16),glow,[0,0,-.62],null,null,barrel);
   part(new THREE.CylinderGeometry(.072,.072,.055,16),dark,[0,0,-.65],null,null,barrel);
   part(new THREE.TorusGeometry(.16,.035,8,24),trim,[0,0,-.57],null,null,barrel);
   for(let i=0;i<4;i++)part(new THREE.BoxGeometry(.055,.07,.28),trim,[side*.0,(i-1.5)*.085,-.13],null,null,barrel);
   // Armored turbine pod: recessed rotor, concentric retaining rings and layered heat fins.
   const podX=side*.53;
   part(new THREE.BoxGeometry(.38,.88,.48),dark,[podX,1.57,.64],[1,1,1],[0,0,side*.08]);
   plate(.43,.7,.16,trim,[podX,1.58,.88],[0,0,side*.08]);
   part(new THREE.TorusGeometry(.205,.035,10,32),armorEdge,[podX,1.86,.99],[1,1,.62]);
   part(new THREE.TorusGeometry(.145,.018,8,28),glow,[podX,1.86,1.005],[1,1,.62]);
   part(new THREE.CylinderGeometry(.105,.14,.13,16),dark,[podX,1.86,.98],[1,1,1],[Math.PI/2,0,0]);
   part(new THREE.SphereGeometry(.07,14,10),glow,[podX,1.86,1.06],[1,1,.45]);
   for(let blade=0;blade<6;blade++){
    const a=blade*Math.PI/3;
    const fin=part(new THREE.BoxGeometry(.035,.19,.035),trim,[podX+Math.cos(a)*.105,1.86+Math.sin(a)*.105,1.045],[1,1,1],[0,0,a+.35]);
    fin.castShadow=false;
   }
   for(let j=0;j<5;j++){
    const y=1.27+j*.14;
    plate(.31,.065,.085,j%2?dark:trim,[podX,y,.78],[0,0,side*.08]);
   }
   const cable=new THREE.CatmullRomCurve3([
    new THREE.Vector3(podX,2.02,.76),
    new THREE.Vector3(side*.34,2.12,.62),
    new THREE.Vector3(side*.18,2.0,.48)
   ]);
   part(new THREE.TubeGeometry(cable,16,.025,8,false),glow,[0,0,0]);
   part(new THREE.BoxGeometry(.16,.12,.16),armorEdge,[podX,1.08,.62],[1,1,1],[0,0,side*.08]);
  }
  plate(1.06,.64,.18,trim,[0,1.58,-.82]);
  for(let i=0;i<5;i++)plate(.08,.36,.045,dark,[(i-2)*.18,1.58,-.925]);
 }
 if(type===4){
  // Shattered violet crystal wings fan out behind the robe, echoing the source silhouette.
  const crystal=new THREE.MeshStandardMaterial({color:'#8446df',emissive:'#581bb7',emissiveIntensity:1.1,metalness:.55,roughness:.18,transparent:true,opacity:.9});
  const crystalEdge=new THREE.MeshStandardMaterial({color:'#d28aff',emissive:'#9a38ff',emissiveIntensity:1.8,metalness:.5,roughness:.16});
  for(const side of [-1,1])for(let i=0;i<4;i++){
   const wing=new THREE.Group();wing.position.set(side*(.38+i*.14),1.68,.48+i*.035);wing.rotation.z=-side*(.34+i*.16);wing.rotation.x=side*.12;wing.userData.restZ=wing.rotation.z;root.add(wing);root.userData.crystalWings??=[];root.userData.crystalWings.push(wing);
   const length=1.15-i*.14,width=.32-i*.035;
   const points=[[-width*.5,-.08],[width*.42,-.12],[width*.2,length*.58],[0,length],[-width*.26,length*.62]];
   capePanel(points,crystal,[0,0,0],[0,0,0],wing);
   const vein=new THREE.CatmullRomCurve3([new THREE.Vector3(0,-.04,.03),new THREE.Vector3(0,length*.35,.035),new THREE.Vector3(0,length*.72,.035),new THREE.Vector3(0,length,.035)]);
   part(new THREE.TubeGeometry(vein,20,.018,6,false),crystalEdge,[0,0,0],null,null,wing);
  }
  capePanel([[-.35,.24],[.35,.24],[.25,-.75],[0,-1.44],[-.24,-.88]],dark,[0,1.16,.57],[0,0,0]);
 }
 if(type===5){
  // Broad layered pauldrons, black tattered tabard and heavy angular greaves.
  for(const side of [-1,1]){
   plate(.82,.36,.2,trim,[side*.87,2.04,-.08],[0,0,-side*.12]);
   plate(.68,.26,.16,dark,[side*.87,1.91,-.16],[0,0,-side*.12]);
   for(let i=0;i<3;i++)part(new THREE.ConeGeometry(.12,.5,7),trim,[side*(.66+i*.18),2.25-i*.06,-.05],[1,1,1],[0,0,-side*.75]);
   plate(.31,.62,.09,dark,[side*.31,.54,-.29],[0,0,side*.06]);
  }
  root.userData.capePanels??=[];root.userData.capePanels.push(capePanel([[-.32,.32],[.32,.32],[.3,-.45],[.18,-1.46],[.03,-1.18],[-.19,-1.48],[-.32,-.7]],dark,[0,1.03,.55],[0,0,0]));
  plate(.96,.42,.14,trim,[0,1.73,-.81]);
  plate(.74,.23,.09,dark,[0,1.72,-.91]);
  for(let i=0;i<6;i++)part(new THREE.CylinderGeometry(.018,.018,.11,8),glow,[(i-2.5)*.12,1.72,-.98],[1,1,1],[Math.PI/2,0,0]);
 }
 // Shoulder shells, articulated arms and oversized forearm guards.
 const armL=new THREE.Group(),armR=new THREE.Group();armL.position.set(-.66,1.94,0);armR.position.set(.66,1.94,0);root.add(armL,armR);
 for(const [g,side] of [[armL,-1],[armR,1]]){
  part(new THREE.CapsuleGeometry(type===2?.22:type===1?.105:.16,type===1?.84:type===2?.9:.72,5,10),base,[side*.12,-.48,0],[type===2?1.35:1,1,1],null,g);
  part(new THREE.SphereGeometry(type===1?.19:.29,18,12),trim,[side*.12,-.12,-.04],[type===1?1.12:1.35,.82,1],null,g);
  part(new THREE.BoxGeometry(type===1?.24:.34,type===1?.46:.55,type===1?.34:.48),dark,[side*.12,-.83,-.02],null,[0,0,side*.12],g);
  part(new THREE.ConeGeometry(type===1?.105:.16,type===1?.42:.62,8),trim,[side*.12,-1.18,-.05],[1,1,1],[0,0,Math.PI],g);
  part(new THREE.TorusGeometry(.2,.045,8,20),glow,[side*.12,-.7,-.25],[1,1,1],[Math.PI/2,0,0],g);
 }
 // Anatomical arm layering: biceps shells, triceps panels and forearm bracers.
 // Pieces are parented to the animated arm groups so they follow attack poses.
 for(const [g,side] of [[armL,-1],[armR,1]]){
  const upperWidth=type===2?.29:type===1?.17:.23;
  const upperPlate=part(new THREE.SphereGeometry(1,20,14),type===2?dark:trim,
   [side*.12,-.39,-.105],[upperWidth,.29,.105],null,g);
  upperPlate.rotation.z=side*.12;
  const bicepInset=part(new THREE.SphereGeometry(1,18,12),type===2?base:dark,
   [side*.12,-.4,-.19],[upperWidth*.68,.19,.045],null,g);
  bicepInset.rotation.z=side*.12;
  // Twin armor rails follow the forearm taper and frame the central plate.
  const forearmWidth=type===2?.205:type===1?.13:.17;
  part(new THREE.CapsuleGeometry(.027,.39,4,8),armorEdge,
   [side*.12-forearmWidth*.66,-.99,-.19],[1,1,1],[0,0,side*.04],g);
  part(new THREE.CapsuleGeometry(.027,.39,4,8),armorEdge,
   [side*.12+forearmWidth*.66,-.99,-.19],[1,1,1],[0,0,-side*.04],g);
  const bracer=part(new THREE.SphereGeometry(1,20,14),type===3?trim:dark,
   [side*.12,-1.01,-.13],[forearmWidth,.22,.075],[0,0,side*.06],g);
  bracer.castShadow=true;
  for(let rivet=0;rivet<3;rivet++){
   const y=-.91-rivet*.09;
   const stud=part(new THREE.SphereGeometry(.022,9,7),glow,
    [side*.12+(rivet-1)*.07,y,-.208],[1,1,.48],null,g);
   stud.castShadow=false;
  }
  // Wrist cuff and a second inset band define the transition into the palm.
  part(new THREE.TorusGeometry(type===1?.105:.145,.026,7,20),trim,
   [side*.12,-1.34,-.025],[1,1,.78],[Math.PI/2,0,0],g);
  part(new THREE.TorusGeometry(type===1?.09:.125,.012,6,18),glow,
   [side*.12,-1.39,-.025],[1,1,.78],[Math.PI/2,0,0],g);
 }
 // Articulated hands: palms, four separated fingers, thumb joints and fingertip armor.
 // These small forms break the mitten silhouette visible on the earlier boss renders.
 for(const [g,side] of [[armL,-1],[armR,1]]){
  const palm=part(new THREE.SphereGeometry(type===1?.105:type===2?.16:.135,20,14),base,[side*.12,-1.48,-.035],[type===1?.82:1.08,.78,.62],null,g);
  palm.castShadow=true;
  const wrist=part(new THREE.TorusGeometry(type===1?.105:.15,.018,7,18),trim,[side*.12,-1.365,-.025],[1,1,.72],[Math.PI/2,0,0],g);
  for(let finger=0;finger<4;finger++){
   const spread=(finger-1.5)*(type===1?.052:.072),length=(type===1?.14:type===2?.2:.17)+(finger===1||finger===2?.025:0);
   const digit=part(new THREE.CapsuleGeometry(type===1?.022:.032,length,4,8),base,[side*.12+spread,-1.61-length*.22,-.095],null,[0,0,(finger-1.5)*-.055],g);
   const knuckle=part(new THREE.SphereGeometry(type===1?.027:.039,12,8),trim,[side*.12+spread,-1.535,-.105],[1,.8,.72],null,g);
   // Two slim joint collars segment each finger and catch rim lighting.
   for(let joint=0;joint<2;joint++){
    const jointY=-1.61-length*.22-length*(.18+joint*.28);
    const collar=part(new THREE.TorusGeometry(type===1?.022:.032,.008,5,12),type===2?dark:trim,
     [side*.12+spread,jointY,-.105],[1,1,.72],[Math.PI/2,0,0],g);
    collar.castShadow=false;
   }
   if(type===2){const claw=part(new THREE.ConeGeometry(.025,.13,7),trim,[side*.12+spread,-1.77-length*.22,-.11],null,[Math.PI,0,(finger-1.5)*-.04],g);claw.castShadow=true;}
   else part(new THREE.SphereGeometry(.018,10,8),type===1?glow:armorEdge,[side*.12+spread,-1.69-length*.22,-.112],[1,.55,.5],null,g);
   digit.castShadow=true;knuckle.castShadow=true;
  }
  const thumb=part(new THREE.CapsuleGeometry(type===1?.026:.038,.13,4,8),base,[side*.12+side*.16,-1.53,-.045],null,[0,0,-side*.72],g);
  part(new THREE.SphereGeometry(.042,12,8),trim,[side*.12+side*.14,-1.49,-.08],[1,.9,.8],null,g);
  thumb.castShadow=true;
  // A slim articulated elbow bearing reads as a real joint between upper arm and forearm.
  const elbow=part(new THREE.SphereGeometry(type===1?.11:type===2?.18:.145,18,12),dark,[side*.12,-.88,.015],[1,.92,.9],null,g);
  part(new THREE.TorusGeometry(type===1?.105:.15,.018,7,20),armorEdge,[side*.12,-.88,-.105],[1,1,.72],[Math.PI/2,0,0],g);
  elbow.castShadow=true;
  // Shoulder-to-elbow armor bridge: overlapping plates follow the arm volume,
  // with inset grooves and paired fasteners rather than flat floating slabs.
  const upperGuardW=type===1?.19:type===2?.31:type===4?.27:.25;
  const upperGuard=part(new THREE.SphereGeometry(1,22,16),type===2?trim:base,
   [side*.12,-.36,-.205],[upperGuardW,.31,.09],[0,0,side*.1],g);
  upperGuard.castShadow=true;
  part(new THREE.SphereGeometry(1,18,12),dark,
   [side*.12,-.36,-.279],[upperGuardW*.72,.22,.025],[0,0,side*.1],g);
  for(let seam=0;seam<3;seam++){
   const sy=-.22-seam*.13;
   part(new THREE.CapsuleGeometry(.012,upperGuardW*1.12,3,7),armorEdge,
    [side*.12,sy,-.292],[1,1,1],[0,0,side*.08],g).castShadow=false;
  }
  // Elbow outer cap and radial bearing marks remain visible in close-up views.
  part(new THREE.SphereGeometry(.105,18,12),type===3?trim:dark,
   [side*.12,-.88,-.132],[1.12,.92,.48],null,g);
  for(let bolt=0;bolt<4;bolt++){
   const a=bolt*Math.PI/2;
   const stud=part(new THREE.SphereGeometry(.018,8,6),glow,
    [side*.12+Math.cos(a)*.082,-.88+Math.sin(a)*.075,-.181],[1,1,.5],null,g);
   stud.castShadow=false;
  }
  // Forearm side rails taper into the wrist cuff and expose a narrow dark seam.
  for(const railSide of [-1,1]){
   part(new THREE.CapsuleGeometry(.022,.34,4,8),type===2?trim:armorEdge,
    [side*.12+railSide*(type===1?.115:.16),-1.02,-.225],
    [1,1,1],[0,0,railSide*.035],g);
  }
 }
 if(type===1){
  // Paired crescent daggers are parented to the wrists, so they follow the queen's attacks.
  for(const [group,side] of [[armL,-1],[armR,1]]){
   const bladeRig=new THREE.Group();bladeRig.position.set(side*.18,-1.18,-.12);bladeRig.rotation.z=-side*.24;group.add(bladeRig);
   const bladeShape=new THREE.Shape();bladeShape.moveTo(-.055,-.08);bladeShape.lineTo(.055,-.08);bladeShape.lineTo(.075,.28);bladeShape.quadraticCurveTo(.22,.58,.13,.84);bladeShape.quadraticCurveTo(.03,.65,-.09,.46);bladeShape.closePath();
   const bladeGeo=new THREE.ExtrudeGeometry(bladeShape,{depth:.065,bevelEnabled:true,bevelSegments:3,bevelSize:.018,bevelThickness:.016,steps:1});bladeGeo.translate(0,0,-.0325);
   part(bladeGeo,glow,[0,0,0],null,null,bladeRig);
   part(new THREE.BoxGeometry(.29,.07,.12),trim,[0,-.02,0],null,null,bladeRig);
   part(new THREE.CylinderGeometry(.045,.05,.23,10),dark,[0,-.2,0],null,null,bladeRig);
   part(new THREE.TorusGeometry(.05,.012,6,14),glow,[0,-.26,0],null,null,bladeRig);
  }
 }
 if(type===2){
  // Asymmetric segmented tail and dorsal barbs extend the mutant silhouette.
  const tail=new THREE.Group();tail.position.set(0,1.02,.54);root.add(tail);
  const points=[new THREE.Vector3(0,0,0),new THREE.Vector3(.04,-.12,.42),new THREE.Vector3(.18,-.18,.92),new THREE.Vector3(.12,.02,1.38),new THREE.Vector3(-.16,.18,1.8)];
  const curve=new THREE.CatmullRomCurve3(points);
  const tailMesh=new THREE.Mesh(new THREE.TubeGeometry(curve,36,.16,12,false),base);tailMesh.castShadow=true;tail.add(tailMesh);
  for(let i=0;i<5;i++){const p=curve.getPoint(.2+i*.145),tangent=curve.getTangent(.2+i*.145);const spike=part(new THREE.ConeGeometry(.095,.42,7),trim,p.toArray(),null,null,tail);spike.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),tangent.clone().add(new THREE.Vector3(.1,.35,.1)).normalize());}
  const stinger=part(new THREE.ConeGeometry(.18,.58,8),glow,points[4].toArray(),null,null,tail);
  stinger.rotation.x=Math.PI/2;root.userData.mutantTail=tail;
 }
 // Waist, layered skirt/armor and segmented legs.
 plate(type===1?.78:1.04,.34,.72,dark,[0,.88,0]);
 for(const side of [-1,1]){
  part(new THREE.BoxGeometry(.42,.72,.18),type===1?dark:trim,[side*.34,.46,-.18],[1,1,1],[0,0,side*(type===1?.18:.06)]);
  const leg=new THREE.Group();leg.position.set(side*.28,.76,0);root.add(leg);
  part(new THREE.CapsuleGeometry(type===2?.2:type===1?.105:.14,type===1?.84:.62,4,8),base,[0,-.37,0],null,null,leg);
  part(new THREE.BoxGeometry(type===1?.28:.36,type===1?.18:.24,type===1?.46:.58),dark,[0,-.78,-.16],null,null,leg);
  part(new THREE.BoxGeometry(type===1?.3:.42,.1,type===1?.48:.62),trim,[0,-.9,-.12],null,null,leg);
  // Rounded toe shell and layered sole soften the boot silhouette; the front
  // toe sits forward of the shin instead of ending in a flat rectangular slab.
  part(new THREE.SphereGeometry(.19,18,12),type===1?dark:base,[0,-.79,-.36],[type===1?.78:1.12,.52,1.45],null,leg);
  part(new THREE.BoxGeometry(type===1?.2:.3,.045,type===1?.34:.43),armorEdge,[0,-.91,-.27],null,null,leg);
  part(new THREE.TorusGeometry(.135,.018,6,18),dark,[0,-.73,-.28],[1,1,.72],[Math.PI/2,0,0],leg);
  // Precision boot construction: ankle seal, layered toe cap, heel guard
  // and shallow tread blocks give the lower silhouette real footwear structure.
  part(new THREE.TorusGeometry(type===1?.12:.155,.022,7,20),dark,
   [0,-.57,-.035],[1,1,.78],[Math.PI/2,0,0],leg);
  part(new THREE.TorusGeometry(type===1?.105:.137,.012,6,18),armorEdge,
   [0,-.59,-.052],[1,1,.78],[Math.PI/2,0,0],leg);
  part(new THREE.SphereGeometry(.155,18,12),type===1?dark:trim,
   [0,-.765,-.49],[type===1?.82:1.05,.56,.48],null,leg);
  plate(type===1?.19:.27,.105,.045,type===3?glow:armorEdge,
   [0,-.765,-.51],[.08,0,0]);
  plate(.19,.16,.055,dark,[0,-.79,.16],[0,0,0]);
  for(let tread=0;tread<4;tread++){
   const z=-.34+tread*.13;
   const lug=part(new THREE.BoxGeometry(type===1?.16:.22,.022,.045),dark,
    [0,-.91,z],null,null,leg);
   lug.castShadow=false;
  }
  for(const sideX of [-1,1]){
   part(new THREE.SphereGeometry(.018,8,6),glow,
    [sideX*(type===1?.105:.14),-.765,-.535],[1,1,.45],null,leg);
  }
  // Layered thigh and shin guards add a readable front-to-back leg profile.
  const thighW=type===1?.19:type===2?.29:type===4?.25:.27;
  plate(thighW,.34,.105,type===2?base:trim,[0,-.27,-.205],[type===2?-.12:0,0,0]);
  plate(thighW*.72,.23,.055,dark,[0,-.27,-.272],[0,0,0]);
  const shinW=type===1?.17:type===2?.24:type===4?.2:.23;
  plate(shinW,.38,.12,type===3?trim:base,[0,-.61,-.235],[.08,0,0]);
  plate(shinW*.66,.25,.052,trim,[0,-.62,-.306],[.08,0,0]);
  for(const sideX of [-1,1]){
   const rail=part(new THREE.CapsuleGeometry(.025,.34,4,7),armorEdge,
    [sideX*(shinW*.57),-.61,-.29],[1,1,1],[.06,0,sideX*.04],leg);
   rail.castShadow=true;
   for(let rivet=0;rivet<2;rivet++){
    part(new THREE.SphereGeometry(.022,8,6),glow,
     [sideX*(shinW*.42),-.48-rivet*.2,-.345],[1,1,.42],null,leg);
   }
  }
  // A raised kneecap overlaps the joint while leaving a dark articulation gap.
  plate(type===2?.34:type===1?.22:.29,.24,.095,trim,[0,-.55,-.245],[0,0,0]);
  plate(type===2?.2:type===1?.12:.17,.12,.035,glow,[0,-.55,-.307],[0,0,0]);
  // Knee articulation and paired side hinges make the leg rig read as segmented armor.
  part(new THREE.SphereGeometry(.16,16,12),dark,[0,-.56,-.105],[1,.82,.72],null,leg);
  for(const sideX of [-1,1])part(new THREE.CylinderGeometry(.045,.045,.055,10),armorEdge,[sideX*(type===1?.13:.17),-.56,-.19],[1,1,1],[Math.PI/2,0,0],leg);
  // Precision knee actuator pack: recessed bearing, twin hydraulic struts,
  // machined collars and a floating outer hinge cap add readable depth.
  const kneeX=type===1?.13:.17;
  for(const sideX of [-1,1]){
   const hinge=part(new THREE.CylinderGeometry(.064,.064,.038,16),dark,
    [sideX*kneeX,-.56,-.205],[1,1,1],[Math.PI/2,0,0],leg);
   hinge.castShadow=false;
   part(new THREE.TorusGeometry(.052,.009,6,18),armorEdge,
    [sideX*kneeX,-.56,-.231],[1,1,.55],[Math.PI/2,0,0],leg);
   const strut=new THREE.CylinderGeometry(.018,.026,.29,10,1);
   const piston=part(strut,dark,[sideX*(kneeX*.72),-.405,.015],
    [1,1,1],[0,0,sideX*.12],leg);
   piston.castShadow=true;
   part(new THREE.CylinderGeometry(.012,.012,.19,8),type===3?glow:trim,
    [sideX*(kneeX*.72),-.405,.015],[1,1,1],[0,0,sideX*.12],leg);
   for(const y of [-.29,-.52]){
    part(new THREE.SphereGeometry(.034,10,8),trim,
     [sideX*(kneeX*.72),y,.015],[1,1,.8],null,leg);
   }
  }
  // Calf-side vent stacks and a recessed ankle bearing transition into the boot.
  for(const sideX of [-1,1]){
   plate(.075,.2,.045,dark,[sideX*(shinW*.72),-.69,-.12],[.08,0,sideX*.08]);
   for(let vent=0;vent<3;vent++){
    part(new THREE.BoxGeometry(.038,.018,.018),type===3?glow:armorEdge,
     [sideX*(shinW*.72),-.63-vent*.055,-.151],null,null,leg).castShadow=false;
   }
  }
  part(new THREE.TorusGeometry(type===1?.13:.17,.018,7,24),dark,
   [0,-.73,-.055],[1,1,.78],[Math.PI/2,0,0],leg);
  part(new THREE.TorusGeometry(type===1?.115:.15,.009,6,22),armorEdge,
   [0,-.73,-.071],[1,1,.78],[Math.PI/2,0,0],leg);
  // Toe cap has a raised central ridge and paired inset traction panels.
  plate(type===1?.14:.22,.055,.16,trim,[0,-.705,-.56],[.06,0,0]);
  for(const sideX of [-1,1]){
   plate(.07,.035,.13,dark,[sideX*(type===1?.075:.12),-.72,-.535],[0,0,sideX*.08]);
  }
  if(type===5)part(new THREE.ConeGeometry(.14,.55,7),trim,[side*.18,-.45,.05],[1,1,1],[0,0,side*.5],leg);
  if(type===1){
   part(new THREE.ConeGeometry(.045,.24,8),dark,[0,-.91,.16],[1,1,1],[Math.PI,0,0],leg);
   part(new THREE.BoxGeometry(.08,.24,.09),trim,[0,-.78,.16],null,null,leg);
   part(new THREE.ConeGeometry(.12,.95,7),dark,[side*.1,-.25,.35],[1,1,.55],[.28,0,side*.2],leg);
  }
  if(side<0)root.userData.leftLeg=leg;else root.userData.rightLeg=leg;
 }
 // Back-mounted fins, power conduits, runes and small surface greebles.
 for(let i=0;i<4;i++){const y=1.15+i*.27;plate(type===3? .16:.12,.2,.58,i%2?dark:trim,[((i%2)?1:-1)*.28,y,.52],[0,0,(i%2)?.22:-.22]);}
 for(const side of [-1,1]){plate(.07,.54,.08,glow,[side*.48,1.55,-.79]);for(let i=0;i<4;i++)part(new THREE.SphereGeometry(.035,8,6),trim,[side*.57,1.2+i*.23,-.42]);}
 if(type===5){
  // One oversized, bevelled greatsword held in the right gauntlet.
  const heldSword=new THREE.Group();heldSword.position.set(.08,-1.05,-.2);heldSword.rotation.z=-.14;armR.add(heldSword);
  const swordShape=new THREE.Shape();swordShape.moveTo(-.14,.06);swordShape.lineTo(.14,.06);swordShape.lineTo(.19,1.28);swordShape.lineTo(0,1.98);swordShape.lineTo(-.19,1.28);swordShape.closePath();
  const swordBlade=new THREE.ExtrudeGeometry(swordShape,{depth:.12,bevelEnabled:true,bevelSegments:4,bevelSize:.04,bevelThickness:.025,steps:1});swordBlade.translate(0,0,-.06);
  part(swordBlade,trim,[0,0,0],null,null,heldSword);
  for(const side of [-1,1])part(new THREE.BoxGeometry(.025,1.3,.018),glow,[side*.13,.72,-.073],null,null,heldSword);
  part(new THREE.BoxGeometry(.76,.14,.22),dark,[0,.04,0],null,null,heldSword);
  part(new THREE.CylinderGeometry(.075,.085,.5,12),dark,[0,-.24,0],null,null,heldSword);
  for(let i=0;i<5;i++)part(new THREE.TorusGeometry(.082,.014,7,16),trim,[0,-.11-i*.075,0],[1,1,1],[Math.PI/2,0,0],heldSword);
  part(new THREE.ConeGeometry(.13,.32,5),glow,[0,2.08,0],[1,1,1],[Math.PI,0,0],heldSword);
 }
 if(type===4){
  // Floating ember motes and a segmented halo.
  const halo=part(new THREE.TorusGeometry(.82,.045,8,40),glow,[0,2.8,.25],[1,.72,1],[Math.PI/2,0,0]);halo.userData.bossHalo=true;
 }
 return {root,armL,armR,legL:root.userData.leftLeg,legR:root.userData.rightLeg,anim:0,isEnemy:true,bossVisual:['','ghost-queen','mutated-beast','mech-commander','abyss-demon','death-knight'][type]||'boss'};
}

export class FighterGame{
 constructor(world){
  this.world=world;this.scene=world.scene;this.camera=world.camera;this.renderer=world.renderer;this.audio=new GameAudio();
  // The first-person weapon and slash trail live under the camera, so the
  // camera must be part of the scene graph to render its children.
  if(this.camera.parent!==this.scene)this.scene.add(this.camera);
  this.player={root:new THREE.Group()};this.player.root.visible=false;this.scene.add(this.player.root);this.districtNumber=1;this.maxDistrictReached=1;this.encounterActive=true;this.encounterCleared=false;this.coreSlots=Array(10).fill(null);this.cores=[];this.coreInventory=[];this.poisonTime=0;this.attackSpeedBonus=0;this.moveBonus=0;this.critBonus=0;this.critDamageBonus=0;this.shopSpeedBonus=0;this.shopCritBonus=0;this.shopCritDmgBonus=0;this.shopHpBonus=0;this.shopCategories=['恢复补给','近战强化','枪械强化','防御装备','战术道具'];this.shopItems=(()=>{const catalog=[
['恢复补给',['纳米止血针','战地医疗包','高压凝血剂','细胞修复液','肾上腺素针','急救喷雾','抗毒血清','再生凝胶','生命维持剂','医疗无人机','强化血浆','应急心脏泵','纳米绷带','快速愈合剂','战术口粮','净化注射器','深层修复舱','生命虹吸器','复苏药剂','凤凰急救包'],'heal'],
['近战强化',['钨钢刀芯','振动刃口','合金刀脊','重斩配重','高速轴承','裂甲磨刃','电弧刀环','共振握柄','钛合金护手','连击稳定器','热等离子刃','锋刃校准器','斩击增幅器','刀锋导流槽','破盾刀尖','磁力刀鞘','相位切割器','超频刀柄','处决模块','剑气聚焦器'],'melee'],
['枪械强化',['轻量化枪机','高压弹簧','钨芯弹匣','枪口制退器','智能瞄准镜','脉冲扳机','稳定握把','穿甲弹头','快速换弹器','扩容弹匣','热成像模块','枪管冷却器','后坐补偿器','电磁加速器','连发控制器','弹道计算芯片','消音组件','高能弹药包','精准校准器','战术枪托'],'gun'],
['防御装备',['陶瓷复合胸甲','碳纤维护膝','液压外骨骼','纳米纤维护臂','冲击吸收层','钛合金头盔','能量护盾片','防弹战术衣','强化脊柱架','抗震战靴','自动止损模块','偏转装甲板','应急护盾发生器','高密度护肩','生物陶瓷内衬','热能隔离层','微型维修蜂群','护甲锁定系统','冲击分散器','重型外骨骼'],'defense'],
['战术道具',['侦察无人机','诱饵投影器','电磁脉冲雷','震撼弹','烟幕发生器','追踪标记器','战场扫描仪','短距跃迁器','战术照明棒','干扰信标','自动炮台','声波诱导器','冷却喷射器','能量电池','快速部署绳索','区域扫描脉冲','时间缓滞器','磁力陷阱','战术补给箱','空投支援模块'],'tactical']
];let items=[];catalog.forEach(([,names,kind],ci)=>names.forEach((name,i)=>items.push({id:'goods_'+(ci*20+i+1),name,category:this.shopCategories[ci],desc:['战场即时补给与恢复','永久提升近战输出能力','强化枪械伤害与操控','提高生存能力与承伤上限','提供特殊战术与战场控制'][ci]+' · 等级 '+(1+Math.floor(i/4)),price:25+ci*12+i*9,kind,tier:1+Math.floor(i/4),index:i})));return items;})();
  this.enemies=[];this.realisticAsset=null;this.realisticAssetError=null;this.bullets=[];this.waves=[];this.particles=[];
  this.keys={};this.mobile={x:0,y:0};const savedLevel=Number(localStorage.getItem('ns_level')||1);this.level=Number.isFinite(savedLevel)?THREE.MathUtils.clamp(Math.floor(savedLevel),1,9999):1;const savedXp=Number(localStorage.getItem('ns_xp')||0);this.xp=Number.isFinite(savedXp)?THREE.MathUtils.clamp(savedXp,0,99):0;this.attackMultiplier=Math.pow(1.02,this.level-1);this.baseAttack=Math.round(15*this.attackMultiplier);this.maxHp=100+5*(this.level-1);this.hp=this.maxHp;this.skillPoints=0;this.unlockedSkills=[];this.bestiarySeen=[];this.storyClaims=[];this.bountyClaims=[];this.questState=null;this.block=false;this.attackTime=0;this.iaidoTime=0;this.dodgeTime=0;this.invuln=0;this.combo=0;this.comboWindow=0;this.parryWindow=0;this.buff=null;this.buffTime=0;
  this.swordCharge=0;this.swordColor='#e7edf2';this.swordId='starter';this.gold=Number(localStorage.getItem('ns_gold')||0);this.kills=Number(localStorage.getItem('ns_kills')||0);this.achievements=readSaved('ns_achievements',[]);this.achievementRecords=readSaved('ns_achievement_records',[]);this.bestCombo=Number(localStorage.getItem('ns_best_combo')||0);this.ownedSwords=readSaved('ns_owned_swords',[]);this.weaponOwned=readSaved('ns_weapon_owned',{solar:false,demon:false,ak:false});this.activeWeapon='katana';this.weaponVisual=null;this.districtProgress=0;this.lastDistrictMark=0;this.bossActive=false;this.bossCount=0;this.timeStop=0;this.chest=null;this.onWeaponChest=null;this.onStatsToggle=null;this.onWeaponChange=null;this.savedSword=localStorage.getItem('ns_sword');this.eliteKills=Number(localStorage.getItem('ns_elite_kills')||0);this.bossKills=Number(localStorage.getItem('ns_boss_kills')||0);this.shopPurchases=Number(localStorage.getItem('ns_shop_purchases')||0);this.attackCount=Number(localStorage.getItem('ns_attack_count')||0);
  this.mouseSensitivity=Number(localStorage.getItem('ns_sensitivity')||1);this.paused=false;this.started=false;this.clock=new THREE.Clock();this.lastUpdate=0;this.cameraYaw=0;this.cameraPitch=.04;this.cameraDistance=0;this.pointerLocked=false;this.dodgeDir=new THREE.Vector3(0,0,-1);this.gameOver=false;this.loadCampaignSave();this.initQuests();this.bind();this.initEnemyIndicators();this.initMinimap();this.feel=new CombatFeel(this);this.feel.setBaseFov(this.camera.fov);
  // Rolling frame telemetry powers the adaptive-resolution guard and the
  // performance smoke test. It costs one array push per frame and keeps the
  // last three seconds only.
  this.frameTimes=[];this.lastRenderInfo={calls:0,triangles:0,lines:0};this.resolutionScale=1;this.adaptWindow=[];this.adaptCooldown=0;this.adaptCooldownUntil=performance.now()+6000;this.lowWindows=0;
 }
 async initializeFirstEncounter(onProgress=()=>{}){
  // Defer expensive scene construction until after the loading screen can paint.
  const yieldFrame=()=>new Promise(resolve=>{let done=false;const finish=()=>{if(done)return;done=true;resolve();};if(typeof requestAnimationFrame==='function')requestAnimationFrame(finish);setTimeout(finish,120);});
  // Prebuild two city-segment scene graphs while the loading screen is still
  // active. updateDistricts can then recycle prepared groups instead of
  // cloning the entire city hierarchy at the exact moment the player crosses
  // into a new district.
  this.citySegmentPool=this.citySegmentPool||[];
  if(this.world.city){
   for(let i=0;i<2;i++){
    await yieldFrame();
    const segment=this.world.city.clone(true);
    segment.visible=false;
    segment.position.set(0,0,0);
    this.citySegmentPool.push(segment);
   }
  }
  onProgress(0.05,'正在创建玩家模型…');await yieldFrame();
  this.scene.remove(this.player.root);this.player=makeFighter(this.scene,false);this.player.root.position.set(0,0,5);this.player.root.rotation.y=Math.PI;this.player.root.visible=false;
  onProgress(0.2,'正在创建第一人称武器…');await yieldFrame();
  this.createFirstPersonWeapon();if(this.savedSword&&this.ownedSwords.includes(this.savedSword))this.equipSword(this.savedSword);if(this.activeWeapon!=='katana'&&this.weaponOwned[this.activeWeapon])this.switchWeapon(this.activeWeapon);await yieldFrame();
  onProgress(0.3,'正在准备初始敌人…');
  this.enemies=[];this.bullets=[];this.waves=[];this.bossActive=false;
  const n=(this.districtNumber-1)%6+1;
  if(n<=3){
   const total=5+n;
   for(let done=0;done<total;){
    const batch=Math.min(2,total-done);
    this.spawnWave(batch,done,total);done+=batch;onProgress(0.3+done/total*0.7);
    await new Promise(resolve=>{let done=false;const finish=()=>{if(done)return;done=true;resolve();};if(typeof requestAnimationFrame==='function')requestAnimationFrame(finish);setTimeout(finish,120);});
   }
   this.encounterActive=true;this.encounterCleared=false;
   this.onAdvance?.({show:false,district:this.districtNumber});this.onDistrict?.(this.districtNumber);this.updateUI();
  }else{
   this.spawnEncounter();onProgress(1);
  }
 }
 isEnemySpawnBlocked(x,z,radius=.48){const colliders=this.world.buildingColliders||[],segments=this.citySegments||[{z:0}];for(const seg of segments)for(const c of colliders){const cz=z-(seg.z||0);if(c.type==='circle'){const dx=x-c.x,dz=cz-c.z;if(dx*dx+dz*dz<(c.r+radius)*(c.r+radius))return true;}else if(x>c.minX-radius&&x<c.maxX+radius&&cz>c.minZ-radius&&cz<c.maxZ+radius)return true;}for(const e of this.enemies){if(e.dead||!e.model?.root)continue;const dx=x-e.model.root.position.x,dz=z-e.model.root.position.z,spacing=radius+((e.boss||e.elite)?1.15:.65);if(dx*dx+dz*dz<spacing*spacing)return true;}return false;}
 findEnemySpawnPoint(index,total,radius=.48){const p=this.player.root.position,forward=new THREE.Vector3(-Math.sin(this.cameraYaw),0,-Math.cos(this.cameraYaw)),right=new THREE.Vector3(Math.cos(this.cameraYaw),0,-Math.sin(this.cameraYaw));const columns=Math.min(4,Math.max(1,total)),row=Math.floor(index/columns),col=index%columns,lateral=(col-(columns-1)/2)*2.35;for(let attempt=0;attempt<48;attempt++){const ring=Math.floor(attempt/12),slot=attempt%12,sideOffset=lateral+((slot%5)-2)*1.35,depth=9+row*4.5+ring*3.2+Math.floor(slot/5)*1.6,candidate=p.clone().addScaledVector(forward,depth).addScaledVector(right,sideOffset);if(!this.isEnemySpawnBlocked(candidate.x,candidate.z,radius))return candidate;}for(let depth=12;depth<=48;depth+=4)for(const side of [0,-4,4,-8,8,-12,12]){const candidate=p.clone().addScaledVector(forward,depth).addScaledVector(right,side);if(!this.isEnemySpawnBlocked(candidate.x,candidate.z,radius))return candidate;}return p.clone().addScaledVector(forward,55+row*4).addScaledVector(right,lateral);}
  findBossSpawnPoint(radius=1.55){const p=this.player.root.position,forward=new THREE.Vector3(-Math.sin(this.cameraYaw),0,-Math.cos(this.cameraYaw)),right=new THREE.Vector3(Math.cos(this.cameraYaw),0,-Math.sin(this.cameraYaw));for(const depth of [8,9.5,11,7,13])for(const side of [0,-2.2,2.2,-4,4]){const candidate=p.clone().addScaledVector(forward,depth).addScaledVector(right,side);candidate.y=0;if(!this.isEnemySpawnBlocked(candidate.x,candidate.z,radius))return candidate;}const fallback=p.clone().addScaledVector(forward,8.5);fallback.y=0;return fallback;}
 spawnWave(n,spawnOffset=0,formationTotal=n){const start=this.enemies.length,cycle=Math.floor((this.districtNumber-1)/6),scale=1+cycle*.22;for(let i=0;i<n;i++){const idx=start+i,formationIndex=spawnOffset+i,model=makeFighter(this.scene,true,idx),spawn=this.findEnemySpawnPoint(formationIndex,formationTotal);model.root.position.copy(spawn);const toPlayer=this.player.root.position.clone().sub(spawn);model.root.rotation.y=Math.atan2(-toPlayer.x,-toPlayer.z);const hp=(idx%5===4?80:65)*scale;setHealthDisplay(model,hp,hp);const enemy={model,hp,maxHp:hp,attack:(1+Math.random())*(1+cycle*.12),damage:8*(1+cycle*.12),stun:0,dead:false,seed:idx,ranged:idx%5===4,spawnIndex:formationIndex,lastMoveAt:performance.now(),navSide:formationIndex%2?1:-1};this.enemies.push(enemy);if(this.realisticAsset)this.attachRealisticModel(enemy);}}
 loadRealisticEnemyModel(onProgress=()=>{}){
  const url=`${import.meta.env.BASE_URL}models/nathan-photogrammetry.glb`;
  return new Promise(resolve=>{
   let settled=false;const finish=value=>{if(settled)return;settled=true;resolve(value);};
   const apply=async gltf=>{
    try{
     this.realisticAsset=gltf;this.realisticAssetKind='renderpeople-scan';
     // The source GLB geometry is shared by all SkeletonUtils clones. Cache
     // its bind-pose bounds once instead of walking every vertex for every NPC.
     const sourceRootScale=gltf.scene.scale.clone();
     gltf.scene.scale.set(1,1,1);gltf.scene.updateMatrixWorld(true);
     const sourceBounds=new THREE.Box3().setFromObject(gltf.scene);
     const sourceSize=sourceBounds.getSize(new THREE.Vector3());
     this.realisticAssetBounds={min:sourceBounds.min.clone(),max:sourceBounds.max.clone(),height:sourceSize.y};
     gltf.scene.scale.copy(sourceRootScale);gltf.scene.updateMatrixWorld(true);
     // Prepare one immutable, corrected walk clip. Never edit gltf.animations[0]:
     // every enemy mixer can safely reuse this clip without changing the source.
     const sourceClip=(gltf.animations||[]).find(clip=>clip?.tracks?.length&&clip.duration>0);
     if(sourceClip){
      const walkClip=sourceClip.clone();
      for(const track of walkClip.tracks){
       if(track.times.length>1&&track.times[0]<.06){
        const size=track.getValueSize();
        for(let i=0;i<size;i++)track.values[i]=track.values[size+i];
       }
      }
      // Pick the calmest moment in the captured walk cycle for a natural
      // frozen idle pose. Sampling every track avoids freezing mid-stride.
      const duration=walkClip.duration,step=Math.min(.035,duration/48);
      const sampled=walkClip.tracks.map(track=>({track,interpolant:track.createInterpolant(),scratch:new Float32Array(track.getValueSize())}));
      let idleTime=Math.min(.08,duration*.12),lowestMotion=Infinity;
      for(let frame=2;frame<46;frame++){
       const t=duration*frame/48,after=Math.min(duration,t+step);
       let motion=0;
       for(const item of sampled){
        const a=item.scratch;a.set(item.interpolant.evaluate(t));
        const b=item.interpolant.evaluate(after);
        for(let k=0;k<a.length;k++){const delta=b[k]-a[k];motion+=delta*delta;}
       }
       if(motion<lowestMotion){lowestMotion=motion;idleTime=t;}
      }
      const idleTracks=sampled.map(({track,interpolant})=>{
       const pose=Array.from(interpolant.evaluate(idleTime));
       return new track.constructor(track.name,new Float32Array([0]),new Float32Array(pose),track.getInterpolation());
      });
      this.realisticWalkClip=walkClip;
      this.realisticIdleClip=new THREE.AnimationClip('Renderpeople_Idle',.01,idleTracks);
      this.realisticIdlePoseTime=idleTime;
     }else{
      this.realisticWalkClip=null;this.realisticIdleClip=null;
      console.warn('真人扫描模型没有可用动画片段，将使用程序化姿态。');
     }
     const enemies=this.enemies.filter(enemy=>!enemy.dead&&!enemy.elite&&!enemy.boss);
     for(let i=0;i<enemies.length;i++){
      if(enemies[i].dead||!this.enemies.includes(enemies[i]))continue;
      try{this.attachRealisticModel(enemies[i]);}
      catch(error){console.warn('真人扫描角色应用失败，保留基础模型。',error);this.realisticAssetError=error;}
      onProgress(.75+.25*(i+1)/Math.max(1,enemies.length));
      if(i+1<enemies.length)await new Promise(resolve=>{requestAnimationFrame(resolve);setTimeout(resolve,60);});
     }
     finish(true);
    }catch(error){this.realisticAssetError=error;console.warn('真人扫描模型处理失败，使用基础角色。',error);finish(false);}
   };
   let lastProgress=0;
   const load=attempt=>{
    try{
     new GLTFLoader().load(url,apply,event=>{
      if(!event?.lengthComputable)return;
      const ratio=Math.max(lastProgress,event.loaded/event.total);
      lastProgress=ratio;onProgress(.75*ratio);
     },error=>{
      this.realisticAssetError=error;
      if(attempt>0&&!settled){
       // One quiet retry covers flaky mobile/CDN connections; the loading
       // screen keeps the scan download in the background either way.
       console.warn('真人扫描模型加载失败，2 秒后重试一次。',error);
       setTimeout(()=>load(attempt-1),2000);return;
      }
      console.warn('真人扫描模型加载失败，继续使用基础角色。',error);finish(false);
     });
    }catch(error){this.realisticAssetError=error;console.warn('真人扫描模型初始化失败，继续使用基础角色。',error);finish(false);}
   };
   load(1);
  });
 }
 attachRealisticModel(enemy){
  if(!enemy||enemy.elite||enemy.boss||!this.realisticAsset||enemy.model.visualRoot)return;
  const rig=enemy.model,visual=cloneSkeleton(this.realisticAsset.scene);
  visual.scale.set(1,1,1);
  const bounds=this.realisticAssetBounds;
  const height=bounds?.height;
  if(!Number.isFinite(height)||height<.25||height>20)throw new Error('真人扫描模型尺寸异常：'+height);
  // Bounds are computed once from the source asset; all clones share the same
  // geometry and bind pose, so per-enemy vertex traversal is unnecessary.
  visual.position.x-=(bounds.min.x+bounds.max.x)*.5;
  visual.position.y-=bounds.min.y;
  visual.position.z-=(bounds.min.z+bounds.max.z)*.5;
  const group=new THREE.Group();group.rotation.y=Math.PI;group.add(visual);
  const look=GANG_LOOKS[(Number(enemy.seed)||0)%GANG_LOOKS.length];
  applyGangWardrobe(visual,look);
  const seed=Number(enemy.seed)||0;
  const bodyHeight=1.93+((seed*17)%5)*.028;
  group.scale.set((bodyHeight/height)*(.96+((seed*7)%5)*.02),bodyHeight/height,(bodyHeight/height)*(.97+((seed*13)%5)*.015));
  rig.look=look;
  // Resolve the scan's skeleton once per clone. Exact FBX names are preferred;
  // suffix matching keeps the rig resilient to Blender armature prefixes.
  const bonePrefix='rp_nathan_animated_003_walking_';
  const namedBones=new Map();
  group.traverse(o=>{if(o.isBone)namedBones.set(o.name.toLowerCase(),o);});
  const findBone=suffix=>namedBones.get((bonePrefix+suffix).toLowerCase())
    ||[...namedBones.entries()].find(([name])=>name.endsWith(suffix.toLowerCase()))?.[1]
    ||null;
  rig.bones={
   upperarmR:findBone('upperarm_r'),lowerarmR:findBone('lowerarm_r'),
   upperarmL:findBone('upperarm_l'),lowerarmL:findBone('lowerarm_l'),
   upperlegR:findBone('upperleg_r'),lowerlegR:findBone('lowerleg_r'),
   upperlegL:findBone('upperleg_l'),lowerlegL:findBone('lowerleg_l'),
   spine:findBone('spine_02'),chest:findBone('spine_03'),
   neck:findBone('neck'),head:findBone('head'),
   handR:findBone('hand_r'),handL:findBone('hand_l')
  };
  // Keep a clean bind-pose snapshot. The procedural combat offsets are applied
  // after the mixer each frame, starting from a fresh pose to prevent Euler
  // rotation drift (the previous += offsets accumulated indefinitely).
  rig.boneRestPose={};
  for(const [key,bone] of Object.entries(rig.bones)){
   if(bone)rig.boneRestPose[key]={rotation:bone.rotation.clone(),position:bone.position.clone(),quaternion:bone.quaternion.clone(),scale:bone.scale.clone()};
  }
  const requiredBones=['upperarmR','upperarmL','lowerarmR','spine','head'];
  const missingBones=requiredBones.filter(key=>!rig.bones[key]);
  rig.animationDiagnostics={
   clip:this.realisticWalkClip?.name||null,
   duration:this.realisticWalkClip?.duration||0,
   tracks:this.realisticWalkClip?.tracks?.length||0,
   mappedBones:Object.keys(rig.bones).filter(key=>!!rig.bones[key]),
   missingBones
  };
  rig.poseEntries=Object.entries(rig.boneRestPose).map(([key,pose])=>({bone:rig.bones[key],pose}));
  rig.mixer=null;rig.actions={};rig.activeAction=null;
  if(this.realisticWalkClip&&this.realisticIdleClip){
   rig.mixer=new THREE.AnimationMixer(group);
   const walkAction=rig.mixer.clipAction(this.realisticWalkClip);
   const idleAction=rig.mixer.clipAction(this.realisticIdleClip);
   idleAction.play();idleAction.timeScale=0;
   idleAction.time=0;
   rig.mixer.update(0);
   rig.actions={idle:idleAction,'brisk walk':walkAction,run:walkAction};
   rig.activeAction=idleAction;
  }
  if(missingBones.length)console.warn('真人扫描骨骼映射不完整：',missingBones,rig.animationDiagnostics);
  rig.animationReady=!!rig.mixer&&missingBones.length===0;
  if(!rig.animationReady){rig.mixer=null;rig.bones=null;return;}
  const original=rig.root.children.slice();
  try{this.buildScannedGear(enemy,rig,group);}
  catch(error){for(const obj of [...rig.root.children])if(!original.includes(obj))rig.root.remove(obj);rig.mixer=null;rig.bones=null;rig.gear=null;rig.animationReady=false;throw error;}
  for(const obj of original)obj.traverse(o=>{if(o.isMesh&&!o.userData.contactShadow)o.visible=false;});
  rig.root.add(group);rig.visualRoot=group;this.updateScannedGear(enemy);
 }
 buildScannedGear(enemy,rig,group){
  const look=rig.look,root=rig.root,fabricBump=gearFabricBump();
  // ExtrudeGeometry in the scan gear kit can omit morphAttributes; Three.js
  // Mesh.updateMorphTargets expects an object even when there are no morphs.
  const gearMesh=(geometry,material)=>{
   if(!geometry)throw new Error('Scanned gear received empty geometry');
   geometry.morphAttributes??={};
   return new THREE.Mesh(geometry,material);
  };
  const cloth=new THREE.MeshStandardMaterial({color:look.cloth,roughness:.94,metalness:.03,bumpMap:fabricBump,bumpScale:.014});
  const canvas=new THREE.MeshStandardMaterial({color:'#4b4a3f',roughness:.96,metalness:.02,bumpMap:fabricBump,bumpScale:.02});
  const leather=new THREE.MeshStandardMaterial({color:'#15171a',roughness:.78,metalness:.06,bumpMap:fabricBump,bumpScale:.007});
  const bevelPlate=(points,depth,material,position,rotation=[0,0,0])=>{
   const shape=new THREE.Shape();
   shape.moveTo(points[0][0],points[0][1]);
   for(let i=1;i<points.length;i++)shape.lineTo(points[i][0],points[i][1]);
   shape.closePath();
   const bevel=Math.min(.028,depth*.22);
   const geometry=new THREE.ExtrudeGeometry(shape,{depth,steps:1,bevelEnabled:true,bevelSegments:3,bevelSize:bevel,bevelThickness:bevel,curveSegments:2});
   geometry.translate(0,0,-depth*.5);geometry.computeVertexNormals();
   const mesh=gearMesh(geometry,material);
   mesh.position.set(...position);mesh.rotation.set(...rotation);mesh.castShadow=true;mesh.receiveShadow=true;root.add(mesh);
   return mesh;
  };
  const metalGrain=gearMetalSurface();
  const metal=new THREE.MeshStandardMaterial({color:'#78848b',roughness:.34,metalness:.88,bumpMap:metalGrain,bumpScale:.008,roughnessMap:metalGrain});
  const darkMetal=new THREE.MeshStandardMaterial({color:'#202830',roughness:.4,metalness:.78,bumpMap:metalGrain,bumpScale:.011,roughnessMap:metalGrain});
  const accent=new THREE.MeshStandardMaterial({color:look.accent,emissive:look.accent,emissiveIntensity:.9,metalness:.45,roughness:.24});
  const add=(parent,geometry,material)=>{geometry.morphAttributes??={};const m=new THREE.Mesh(geometry,material);m.castShadow=false;m.receiveShadow=true;m.userData.scannedGear=true;parent.add(m);return m;};
  const gear={};
  const face=new THREE.Group();root.add(face);gear.face=face;
  // Tailored lower-face respirator: a curved, jaw-following cloth panel with
  // shaped cheek wings, a raised nose bridge, stitched perimeter and fabric folds.
  const maskGeo=new THREE.BufferGeometry(),maskUV=[],maskVerts=[],maskIndices=[];
  const maskCols=28,maskRows=14;
  for(let iy=0;iy<=maskRows;iy++){
   const v=iy/maskRows,y=-.145+v*.178;
   const width=.066+.055*Math.sin(Math.PI*v*.82);
   for(let ix=0;ix<=maskCols;ix++){
    const u=ix/maskCols*2-1,x=u*width;
    const cheek=Math.max(0,1-u*u);
    const z=-.105-.062*cheek+.012*Math.sin(v*Math.PI);
    maskVerts.push(x,y,z);maskUV.push((u+1)*.5,v);
   }
  }
  for(let iy=0;iy<maskRows;iy++)for(let ix=0;ix<maskCols;ix++){
   const a=iy*(maskCols+1)+ix,b=a+maskCols+1;
   maskIndices.push(a,b,a+1,b,b+1,a+1);
  }
  maskGeo.setAttribute('position',new THREE.Float32BufferAttribute(maskVerts,3));
  maskGeo.setAttribute('uv',new THREE.Float32BufferAttribute(maskUV,2));
  maskGeo.setIndex(maskIndices);maskGeo.computeVertexNormals();
  const maskCloth=new THREE.MeshStandardMaterial({color:look.cloth,roughness:.98,metalness:0,bumpMap:fabricBump,bumpScale:.018,side:THREE.DoubleSide});
  const gaiter=add(face,maskGeo,maskCloth);gaiter.name='tailored-cloth-face-mask';
  // Fold channels follow the fabric tension from nose to jaw.
  for(const side of [-1,1]){
   const foldCurve=new THREE.CatmullRomCurve3([
    new THREE.Vector3(side*.018,-.018,-.171),
    new THREE.Vector3(side*.045,-.055,-.166),
    new THREE.Vector3(side*.065,-.095,-.151),
    new THREE.Vector3(side*.052,-.132,-.142)
   ]);
   add(face,new THREE.TubeGeometry(foldCurve,12,.0022,5,false),canvas);
   const cheekStrap=new THREE.CatmullRomCurve3([
    new THREE.Vector3(side*.105,-.025,-.105),
    new THREE.Vector3(side*.135,-.015,-.065),
    new THREE.Vector3(side*.145,.005,-.015),
    new THREE.Vector3(side*.13,.018,.025)
   ]);
   add(face,new THREE.TubeGeometry(cheekStrap,16,.009,7,false),leather);
   const stitchCurve=new THREE.CatmullRomCurve3([
    new THREE.Vector3(side*.065,-.14,-.145),
    new THREE.Vector3(side*.105,-.112,-.132),
    new THREE.Vector3(side*.12,-.065,-.115),
    new THREE.Vector3(side*.11,-.018,-.11)
   ]);
   add(face,new THREE.TubeGeometry(stitchCurve,16,.0028,5,false),metal);
  }
  const noseSeam=new THREE.CatmullRomCurve3([
   new THREE.Vector3(-.045,.016,-.155),new THREE.Vector3(0,.025,-.171),
   new THREE.Vector3(.045,.016,-.155)
  ]);
  add(face,new THREE.TubeGeometry(noseSeam,12,.0035,6,false),metal);
  const lowerHem=new THREE.CatmullRomCurve3([
   new THREE.Vector3(-.066,-.137,-.142),new THREE.Vector3(0,-.15,-.168),
   new THREE.Vector3(.066,-.137,-.142)
  ]);
  add(face,new THREE.TubeGeometry(lowerHem,18,.0045,6,false),leather);
  if(look.visor){
   // One continuous curved lens band, no floating box across the bridge.
   const visor=add(face,new THREE.CylinderGeometry(.121,.124,.034,20,1,true,Math.PI-.58,1.16),accent);visor.position.y=.046;
   const brow=add(face,new THREE.TorusGeometry(.121,.007,6,22,1.18),darkMetal);brow.rotation.x=Math.PI/2;brow.rotation.z=Math.PI/2-.59;brow.position.y=.063;
  }
  if(look.beanie){
   const cap=add(face,new THREE.SphereGeometry(.118,20,12,0,Math.PI*2,0,Math.PI*.38),cloth);cap.position.y=.052;cap.scale.set(1.06,.92,1.05);
   const brim=add(face,new THREE.TorusGeometry(.112,.018,8,22),leather);brim.rotation.x=Math.PI/2;brim.position.y=.082;brim.scale.set(1.04,1,1.04);
  }
  // Inlaid ceramic cheek plates with asymmetrical crew markings.
  for(const side of [-1,1]){
   const cheek=add(face,new THREE.SphereGeometry(1,16,10),darkMetal);
   cheek.scale.set(.034,.049,.012);cheek.position.set(side*.073,-.055,-.145);cheek.rotation.y=-side*.52;
   const line=add(face,new THREE.BoxGeometry(.041,.005,.005),accent);
   line.position.set(side*.072,-.053,-.158);line.rotation.set(0,-side*.5,side*.42);
  }
  const chest=new THREE.Group();root.add(chest);gear.chest=chest;
  // One broad waist belt; the old pair of thin torus rings read as floating
  // wire hoops around the torso.
  const belt=add(chest,new THREE.TorusGeometry(.232,.031,8,24),leather);belt.rotation.x=Math.PI/2;belt.scale.set(.96,.76,1);belt.position.y=-.155;
  const buckle=add(chest,new THREE.BoxGeometry(.068,.052,.022),metal);buckle.position.set(0,-.16,-.198);
  const collar=add(chest,new THREE.TorusGeometry(.118,.009,6,20),accent);collar.rotation.x=Math.PI/2;collar.position.y=.208;
  if(look.rig==='rig'||look.rig==='vest'){
   // Two load-bearing shoulder straps plus a row of snapped pouches.
   for(const side of [-1,1]){
    const strap=add(chest,new THREE.BoxGeometry(.052,.34,.02),leather);
    strap.position.set(side*.105,.045,-.192);strap.rotation.z=-side*.09;
    add(chest,new THREE.BoxGeometry(.06,.025,.024),darkMetal).position.set(side*.105,.19,-.194);
   }
   for(let i=0;i<3;i++){
    const x=(i-1)*.09,pouch=add(chest,new THREE.BoxGeometry(.078,.112,.045),canvas);pouch.position.set(x,-.155,-.186);
    const flap=add(chest,new THREE.BoxGeometry(.084,.03,.02),leather);flap.position.set(x,-.108,-.21);
    add(chest,new THREE.BoxGeometry(.02,.02,.014),metal).position.set(x,-.136,-.212);
    // Tiny corner rivets and twin seam rails make each pouch read as sewn kit.
    for(const side of [-1,1]){
     const rivet=add(chest,new THREE.SphereGeometry(.006,8,6),metal);
     rivet.position.set(x+side*.031,-.119,-.224);
     const seam=add(chest,new THREE.CylinderGeometry(.0018,.0018,.072,5),leather);
     seam.position.set(x+side*.033,-.163,-.211);
    }
   }
   // Reinforced stitch lines run along both load-bearing shoulder straps.
   for(const side of [-1,1]){
    for(const offset of [-.014,.014]){
     const seam=add(chest,new THREE.CylinderGeometry(.0017,.0017,.255,5),canvas);
     seam.position.set(side*.105+offset,.045,-.207);
     seam.rotation.z=-side*.09;
    }
    for(let i=0;i<3;i++){
     const rivet=add(chest,new THREE.SphereGeometry(.007,8,6),metal);
     rivet.position.set(side*.105,.13-i*.09,-.211);
    }
   }
   if(look.rig==='vest'){
    const plate=add(chest,new THREE.BoxGeometry(.29,.27,.05),darkMetal);plate.position.set(0,.075,-.176);
    const plateEdge=add(chest,new THREE.BoxGeometry(.23,.016,.012),accent);plateEdge.position.set(0,.118,-.205);
    add(chest,new THREE.BoxGeometry(.3,.24,.04),canvas).position.set(0,.07,.17);
   }
  }else{
   const band=add(chest,new THREE.BoxGeometry(.082,.6,.024),leather);band.rotation.z=.55;band.position.set(0,-.02,-.192);
   for(let i=0;i<5;i++){const t=-.2+i*.1,shell=add(chest,new THREE.CylinderGeometry(.013,.013,.062,8),accent);shell.position.set(t*Math.sin(.55),t*Math.cos(.55)-.02,-.208);}
  }
  const pad=new THREE.Group();root.add(pad);gear.pad=pad;gear.padBone=look.padSide>0?'upperarmL':'upperarmR';
  // Rounded composite pauldron instead of two stacked flat boxes.
  const shell=add(pad,new THREE.SphereGeometry(.132,16,10,0,Math.PI*2,0,Math.PI*.58),darkMetal);shell.scale.set(1.18,.66,1.04);
  const shellRim=add(pad,new THREE.TorusGeometry(.126,.012,6,22),metal);shellRim.rotation.x=Math.PI/2;shellRim.position.y=-.038;shellRim.scale.set(1.12,1,1.02);
  const padLine=add(pad,new THREE.BoxGeometry(.022,.018,.15),accent);padLine.position.set(.105,.052,-.02);
  if(look.pack){
   const pack=new THREE.Group();root.add(pack);gear.pack=pack;
   add(pack,new THREE.BoxGeometry(.3,.36,.15),cloth).position.set(0,-.02,.02);
   add(pack,new THREE.BoxGeometry(.32,.07,.17),leather).position.set(0,.17,0);
   add(pack,new THREE.BoxGeometry(.2,.018,.01),accent).position.set(0,.06,-.07);
  }
  const weapon=new THREE.Group();root.add(weapon);gear.weapon=weapon;gear.ranged=!!enemy.ranged;
  if(enemy.ranged){
   add(weapon,new THREE.BoxGeometry(.075,.11,.34),darkMetal).position.z=-.12;
   const barrel=add(weapon,new THREE.CylinderGeometry(.02,.024,.34,10),metal);barrel.rotation.x=Math.PI/2;barrel.position.z=-.42;
   add(weapon,new THREE.BoxGeometry(.06,.09,.16),leather).position.set(0,-.01,.12);
   const mag=add(weapon,new THREE.BoxGeometry(.055,.15,.07),metal);mag.position.set(0,-.12,-.12);mag.rotation.x=.18;
   const grip=add(weapon,new THREE.BoxGeometry(.045,.11,.05),leather);grip.position.set(0,-.1,0);grip.rotation.x=-.25;
   add(weapon,new THREE.BoxGeometry(.05,.03,.1),metal).position.set(0,.075,-.15);
   add(weapon,new THREE.BoxGeometry(.015,.015,.01),accent).position.set(.03,.02,-.28);
  }else if(look.weapon==='cleaver'){
   const blade=add(weapon,new THREE.BoxGeometry(.085,.5,.022),metal);blade.position.y=-.32;
   const edge=add(weapon,new THREE.BoxGeometry(.012,.5,.024),accent);edge.position.set(-.05,-.32,0);
   add(weapon,new THREE.BoxGeometry(.04,.16,.035),leather).position.y=-.03;
   add(weapon,new THREE.BoxGeometry(.1,.03,.05),darkMetal).position.y=-.105;
  }else{
   const pipe=add(weapon,new THREE.CylinderGeometry(.025,.028,.78,10),metal);pipe.position.y=-.34;
   const grip=add(weapon,new THREE.CylinderGeometry(.033,.035,.2,10),leather);grip.position.y=-.03;
   const collar=add(weapon,new THREE.CylinderGeometry(.033,.033,.035,10),darkMetal);collar.position.y=-.15;
   add(weapon,new THREE.CylinderGeometry(.03,.03,.03,10),metal).position.y=-.735;
  }
  rig.gear=gear;
 }
 updateScannedGear(e){
  const rig=e.model,g=rig.gear;if(!g)return;
  const root=rig.root,bones=rig.bones;if(!root||!bones)return;
  root.updateMatrix();rig.visualRoot.updateWorldMatrix(true,true);
  const tmp=rig.gearScratch??={v:new THREE.Vector3(),hq:new THREE.Quaternion(),rq:new THREE.Quaternion(),inv:new THREE.Matrix4()};
  const {v,hq,rq,inv}=tmp;inv.copy(root.matrixWorld).invert();
  const local=bone=>v.setFromMatrixPosition(bone.matrixWorld).applyMatrix4(inv);
  if(g.face&&bones.head){g.face.position.copy(local(bones.head));g.face.quaternion.identity();}
  if(g.chest&&bones.chest){g.chest.position.copy(local(bones.chest));g.chest.quaternion.identity();}
  if(g.pad&&bones[g.padBone]){local(bones[g.padBone]);v.y+=.07;g.pad.position.copy(v);g.pad.quaternion.identity();}
  if(g.pack&&bones.spine){local(bones.spine);v.z+=.17;v.y-=.02;g.pack.position.copy(v);g.pack.quaternion.identity();}
  if(g.weapon&&bones.handR){
   local(bones.handR);g.weapon.position.copy(v);
   bones.handR.getWorldQuaternion(hq);root.getWorldQuaternion(rq);
   if(!g.weaponOffset){
    const desired=new THREE.Quaternion();
    if(g.ranged){desired.setFromUnitVectors(new THREE.Vector3(0,0,-1),new THREE.Vector3(0,-.08,-1).normalize()).premultiply(rq);}
    else{desired.setFromUnitVectors(new THREE.Vector3(0,1,0),new THREE.Vector3(.16,-.9,-.42).normalize()).premultiply(rq);}
    g.weaponOffset=hq.clone().invert().multiply(desired);
   }
   g.weapon.quaternion.copy(rq).invert().multiply(hq).multiply(g.weaponOffset);
  }
 }

 addSpiderBossLighting(boss){
  const root=boss.model.root;
  const crimson=new THREE.PointLight('#ff244f',42,25,2);crimson.position.set(0,2.7,-1.6);root.add(crimson);
  const cold=new THREE.PointLight('#6bd8ff',26,20,2);cold.position.set(0,1.6,2.2);root.add(cold);
  boss.model.bossLights=[crimson,cold];
 }
 addSpiderBossSurface(root){
  if(!root)return;
  const metalGrain=gearMetalSurface();
  const shell=new THREE.MeshStandardMaterial({color:'#17232e',metalness:.62,roughness:.3,bumpMap:metalGrain,bumpScale:.006,roughnessMap:metalGrain});
  const edge=new THREE.MeshStandardMaterial({color:'#526b7d',metalness:.88,roughness:.24,bumpMap:metalGrain,bumpScale:.004,roughnessMap:metalGrain});
  const glow=new THREE.MeshStandardMaterial({color:'#b7193c',emissive:'#ff123d',emissiveIntensity:1.5,metalness:.2,roughness:.18});
  for(let i=0;i<5;i++){
   const ridge=new THREE.Mesh(new THREE.TorusGeometry(.72-i*.055,.025,8,36),edge);
   ridge.position.set(0,1.62-i*.13,.58+i*.16);ridge.rotation.x=Math.PI/2;root.add(ridge);
  }
  for(const side of [-1,1]){
   const shoulder=new THREE.Mesh(new THREE.SphereGeometry(.32,20,16),shell);shoulder.position.set(side*1.12,1.32,.35);shoulder.scale.set(1.25,.65,1.15);shoulder.castShadow=true;root.add(shoulder);
   for(let i=0;i<3;i++){const spike=new THREE.Mesh(new THREE.ConeGeometry(.11,.55,10),edge);spike.position.set(side*(1.1+i*.13),1.58-i*.12,.25+i*.2);spike.rotation.z=-side*.55;spike.castShadow=true;root.add(spike);}
  }
  const abdomenGlow=new THREE.Mesh(new THREE.SphereGeometry(.36,24,18),glow);abdomenGlow.position.set(0,1.15,1.9);abdomenGlow.scale.set(1.15,.6,.35);root.add(abdomenGlow);
 }
 addBossLighting(boss){
  const root=boss.model.root,type=boss.bossType;
  // Light the cyberpsycho like a person: neutral cold key on the face and
  // chest, themed neon rim from behind. The old saturated red key washed all
  // skin and armor into one plastic red mass.
  const rimColors=['#ff2f4a','#ef3853','#ff405b','#ff9a3d','#b36bff','#8ce9ff'],rimColor=rimColors[type]||'#b26bff';
  const key=new THREE.PointLight('#e4efff',type===0?30:26,20,2);key.position.set(-1.8,3.1,-2.1);root.add(key);
  const fill=new THREE.PointLight('#9fc6ff',type===0?13:10,13,2);fill.position.set(1.9,1.9,-1.2);root.add(fill);
  const rim=new THREE.PointLight(rimColor,type===0?34:26,15,2);rim.position.set(1.6,3.2,2.2);root.add(rim);
  boss.model.bossLights=[key,fill,rim];
 }
 addHulkMusculature(root){
  if(!root)return;
  const skin=new THREE.MeshStandardMaterial({color:'#4e9b3e',roughness:.56,metalness:0});
  const highlight=new THREE.MeshStandardMaterial({color:'#70b957',roughness:.48,metalness:0});
  const shadow=new THREE.MeshStandardMaterial({color:'#326d32',roughness:.68,metalness:0});
  const add=(geo,material,pos,scale,rot)=>{const m=new THREE.Mesh(geo,material);m.position.set(...pos);m.scale.set(...scale);if(rot)m.rotation.set(...rot);m.castShadow=true;m.receiveShadow=true;root.add(m);return m;};
  const muscle=(x,y,z,sx,sy,sz,rot=0,material=skin)=>add(new THREE.SphereGeometry(1,32,24),material,[x,y,z],[sx,sy,sz],[0,0,rot]);
  // Broad trapezius, deltoids and thick neck build a powerful silhouette.
  muscle(0,1.57,-.035,.34,.34,.25,0,highlight);
  muscle(0,1.78,-.015,.24,.2,.22,0,skin);
  for(const side of [-1,1]){
   muscle(side*.43,1.55,-.035,.28,.29,.27,side*.12,highlight);
   muscle(side*.52,1.28,-.06,.19,.34,.2,-side*.12,skin);
   muscle(side*.57,.99,-.045,.16,.29,.17,-side*.08,highlight);
   muscle(side*.23,1.32,-.19,.25,.19,.105,side*.12,highlight);
   muscle(side*.19,1.11,-.17,.12,.13,.075,side*.08,skin);
   muscle(side*.35,1.12,-.09,.12,.25,.11,-side*.2,shadow);
   muscle(side*.22,.66,-.035,.18,.36,.2,-side*.05,skin);
   muscle(side*.22,.35,-.02,.14,.25,.15,-side*.03,highlight);
  }
  // Defined pectorals and six-pack abdominal muscle groups.
  muscle(-.18,1.39,-.235,.22,.17,.11,0,highlight);muscle(.18,1.39,-.235,.22,.17,.11,0,highlight);
  for(let row=0;row<3;row++)for(const side of [-1,1])muscle(side*.105,1.16-row*.105,-.235,.095,.067,.065,0,row===1?highlight:skin);
  muscle(0,1.12,-.18,.055,.28,.045,0,shadow);
  // Subtle skin folds and veins catch the rim light.
  for(const side of [-1,1]){
   const veinPts=[new THREE.Vector3(side*.53,1.48,-.245),new THREE.Vector3(side*.58,1.34,-.245),new THREE.Vector3(side*.56,1.18,-.225)];
   const vein=new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(veinPts),18,.012,6,false),highlight);root.add(vein);
  }
  const skinBox=new THREE.Mesh(new THREE.SphereGeometry(.22,24,18),skin);skinBox.position.set(0,1.94,-.02);skinBox.scale.set(.9,1.1,.85);skinBox.castShadow=true;root.add(skinBox);
  const brow=new THREE.Mesh(new THREE.BoxGeometry(.36,.07,.08),shadow);brow.position.set(0,1.99,-.205);root.add(brow);
  const eyeMat=new THREE.MeshStandardMaterial({color:'#ffda92',emissive:'#ff542f',emissiveIntensity:1.1,roughness:.22});
  for(const side of [-1,1]){const eye=new THREE.Mesh(new THREE.SphereGeometry(.035,12,10),eyeMat);eye.position.set(side*.075,1.94,-.215);root.add(eye);}
  root.userData.hulkMuscles={skin,highlight};
 }
 addBossArmorDetail(root,type){
  if(!root)return;
  // Three.js Mesh.updateMorphTargets() calls Object.keys() on morphAttributes.
  // Normalize every boss geometry before constructing its Mesh.
  const bossMesh=(geometry,material)=>{
   if(!geometry)throw new Error('Boss mesh received empty geometry');
   if(geometry.morphAttributes==null)geometry.morphAttributes={};
   return new THREE.Mesh(geometry,material);
  };
  const bevelPlate=(points,depth,material,position,rotation=[0,0,0])=>{
   const shape=new THREE.Shape();shape.moveTo(points[0][0],points[0][1]);
   for(let i=1;i<points.length;i++)shape.lineTo(points[i][0],points[i][1]);
   shape.closePath();
   const bevel=Math.min(.028,depth*.22);
   const geometry=new THREE.ExtrudeGeometry(shape,{depth,steps:1,bevelEnabled:true,bevelSegments:3,bevelSize:bevel,bevelThickness:bevel,curveSegments:2});
   geometry.translate(0,0,-depth*.5);geometry.computeVertexNormals();
   const mesh=bossMesh(geometry,material);
   mesh.position.set(...position);mesh.rotation.set(...rotation);mesh.castShadow=true;mesh.receiveShadow=true;root.add(mesh);
   return mesh;
  };
  const metalGrain=gearMetalSurface();
  // Six distinct alloy palettes keep each boss readable under the same city lighting.
  const palette=[
   {armor:'#303943',trim:'#b65a62',glow:'#ff334f',metal:.84,rough:.32},
   {armor:'#465b70',trim:'#b8d9ed',glow:'#65dfff',metal:.9,rough:.25},
   {armor:'#7895aa',trim:'#c5d8e5',glow:'#7acbff',metal:.78,rough:.38},
   {armor:'#454052',trim:'#d0a4ff',glow:'#a34cff',metal:.9,rough:.24},
   {armor:'#30263f',trim:'#b56be8',glow:'#d02cff',metal:.82,rough:.3},
   {armor:'#394b5a',trim:'#c4e5f2',glow:'#8ce9ff',metal:.92,rough:.22}
  ][type]||{armor:'#4a344f',trim:'#d8a5ff',glow:'#7130a8',metal:.86,rough:.31};
  const armor=new THREE.MeshStandardMaterial({color:palette.armor,metalness:palette.metal,roughness:palette.rough,bumpMap:metalGrain,bumpScale:.008,roughnessMap:metalGrain,emissive:palette.trim,emissiveIntensity:.075});
  const trim=new THREE.MeshStandardMaterial({color:palette.trim,metalness:.94,roughness:Math.max(.18,palette.rough-.06),bumpMap:metalGrain,bumpScale:.0045,roughnessMap:metalGrain,emissive:palette.glow,emissiveIntensity:.3});
  const secondary=new THREE.MeshStandardMaterial({color:new THREE.Color(palette.armor).multiplyScalar(1.32),metalness:Math.max(.58,palette.metal-.12),roughness:Math.min(.52,palette.rough+.1),bumpMap:metalGrain,bumpScale:.01,roughnessMap:metalGrain});
  const gasket=new THREE.MeshStandardMaterial({color:'#101820',metalness:.38,roughness:.72});
  const microTrim=new THREE.MeshStandardMaterial({color:palette.trim,metalness:.96,roughness:.2,emissive:palette.glow,emissiveIntensity:.18});
  // Subtle grazing-angle alloy reflections make bevels and plate boundaries
  // readable in dark scenes without turning the armor into a neon outline.
  const edgeColor=new THREE.Color(palette.glow);
  const addBossEdgeResponse=(material,layer)=>{
   material.onBeforeCompile=shader=>{
    shader.uniforms.nsBossEdgeColor={value:edgeColor};
    shader.fragmentShader='uniform vec3 nsBossEdgeColor;\n'+shader.fragmentShader;
    shader.fragmentShader=shader.fragmentShader.replace('#include <emissivemap_fragment>',`#include <emissivemap_fragment>
     float nsBossGrazing=1.0-abs(dot(normalize(vViewPosition),normalize(normal)));
     float nsBossEdge=smoothstep(.2,.82,nsBossGrazing);
     totalEmissiveRadiance+=nsBossEdgeColor*(nsBossEdge*${layer});
    `);
   };
   material.customProgramCacheKey=()=> 'ns-boss-edge-'+type+'-'+layer;
   material.needsUpdate=true;
  };
  addBossEdgeResponse(armor,.095);
  addBossEdgeResponse(trim,.16);
  for(const side of [-1,1]){
   const pauldron=bossMesh(new THREE.SphereGeometry(.25,24,18),armor);pauldron.position.set(side*.43,1.62,-.04);pauldron.scale.set(1.3,.8,1.15);pauldron.castShadow=true;root.add(pauldron);
   const trimRing=bossMesh(new THREE.TorusGeometry(.2,.025,8,28),trim);trimRing.position.set(side*.43,1.61,-.17);trimRing.rotation.y=Math.PI/2;root.add(trimRing);
   for(let i=0;i<3;i++){const plate=bossMesh(new THREE.BoxGeometry(.18,.24,.07),armor);plate.position.set(side*(.35+i*.035),1.28-i*.24,-.16);plate.rotation.z=side*.12;plate.castShadow=true;root.add(plate);}
  }
  const core=bossMesh(new THREE.OctahedronGeometry(type===3?.2:.14,2),trim);core.position.set(0,1.35,-.23);root.add(core);
  // Precision reactor bezel: concentric machined rings and indexed fasteners
  // give the central weakpoint a manufactured assembly rather than a lone gem.
  const reactorBezel=bossMesh(new THREE.TorusGeometry(type===3?.245:.19,.018,10,48),armor);
  reactorBezel.position.set(0,1.35,-.315);root.add(reactorBezel);
  const reactorInner=bossMesh(new THREE.TorusGeometry(type===3?.205:.145,.008,8,40),trim);
  reactorInner.position.set(0,1.35,-.326);root.add(reactorInner);
  const reactorLight=new THREE.PointLight(palette.glow,5.5,4.2,2);
  reactorLight.position.set(0,1.35,-.68);root.add(reactorLight);
  root.userData.bossReactor={core,bezel:reactorBezel,inner:reactorInner,trim,light:reactorLight,baseIntensity:trim.emissiveIntensity};
  for(let i=0;i<8;i++){
   const angle=i*Math.PI/4,radius=type===3?.245:.19;
   const indexMark=bossMesh(new THREE.BoxGeometry(.025,.009,.012),trim);
   indexMark.position.set(Math.cos(angle)*radius,1.35+Math.sin(angle)*radius,-.337);
   indexMark.rotation.z=angle;root.add(indexMark);
   if(i%2===0){
    const fastener=bossMesh(new THREE.SphereGeometry(.012,8,6),armor);
    fastener.position.set(Math.cos(angle)*(radius+.035),1.35+Math.sin(angle)*(radius+.035),-.32);
    root.add(fastener);
   }
  }
  // Precision-machined chest assembly: floating armor scales, recessed
  // gasket seams, micro fasteners and cooling slots add close-up silhouette detail.
  const chestGasket=bossMesh(new THREE.BoxGeometry(.54,.34,.045),gasket);
  chestGasket.position.set(0,1.55,-.292);root.add(chestGasket);
  const upperBreast=bossMesh(new THREE.CapsuleGeometry(.19,.25,5,16),secondary);
  upperBreast.position.set(0,1.57,-.333);upperBreast.rotation.z=Math.PI/2;
  upperBreast.scale.set(1.22,.76,.34);upperBreast.castShadow=true;root.add(upperBreast);
  const lowerGasket=bossMesh(new THREE.BoxGeometry(.39,.25,.04),gasket);
  lowerGasket.position.set(0,1.16,-.286);root.add(lowerGasket);
  const abdominalPlate=bossMesh(new THREE.CapsuleGeometry(.12,.18,4,12),armor);
  abdominalPlate.position.set(0,1.16,-.324);abdominalPlate.rotation.z=Math.PI/2;
  abdominalPlate.scale.set(1.45,.78,.32);root.add(abdominalPlate);
  for(let slot=0;slot<4;slot++){
   const vent=bossMesh(new THREE.BoxGeometry(.19,.014,.012),microTrim);
   vent.position.set(0,1.04+slot*.065,-.351);root.add(vent);
  }
  const collar=bossMesh(new THREE.TorusGeometry(.245,.026,8,32,Math.PI),secondary);
  collar.position.set(0,1.73,-.19);collar.rotation.z=Math.PI;root.add(collar);
  for(const side of [-1,1]){
   const ribGasket=bossMesh(new THREE.BoxGeometry(.12,.38,.045),gasket);
   ribGasket.position.set(side*.31,1.35,-.272);ribGasket.rotation.z=side*-.16;root.add(ribGasket);
   for(let bolt=0;bolt<3;bolt++){
    const fastener=bossMesh(new THREE.CylinderGeometry(.018,.018,.012,12),microTrim);
    fastener.rotation.x=Math.PI/2;fastener.position.set(side*(.27+bolt*.035),1.48-bolt*.12,-.337);root.add(fastener);
   }
   const sideScale=bossMesh(new THREE.BoxGeometry(.105,.23,.055),secondary);
   sideScale.position.set(side*.35,1.2,-.31);sideScale.rotation.z=side*.22;root.add(sideScale);
  }
  if(type===3){
   // Mech Commander: sculpted, bevelled shoulder shells and a faceted breastplate.
   // The large planes establish a strong silhouette; recessed channels and
   // smaller service panels supply readable scale without relying on glow.
   const shoulderPoints=[[-.27,-.13],[-.19,-.25],[.16,-.24],[.3,-.08],[.26,.16],[.08,.25],[-.2,.19]];
   for(const side of [-1,1]){
    const shoulder=bevelPlate(shoulderPoints,.115,secondary,[side*.66,1.72,-.255],[0,0,-side*.12]);
    shoulder.scale.set(side,1,1);
    const shoulderInset=bevelPlate([[-.17,-.08],[-.1,-.16],[.12,-.15],[.2,-.04],[.13,.12],[-.12,.1]],.024,gasket,[side*.66,1.72,-.326],[0,0,-side*.12]);
    shoulderInset.scale.set(side,1,1);
    const shoulderCrest=bevelPlate([[-.16,-.025],[.11,-.025],[.17,.045],[-.13,.09]],.018,trim,[side*.66,1.79,-.344],[0,0,-side*.12]);
    shoulderCrest.scale.set(side,1,1);
    for(let vent=0;vent<3;vent++){
     const slot=bossMesh(new THREE.BoxGeometry(.105,.012,.012),microTrim);
     slot.position.set(side*(.61+vent*.035),1.62-vent*.035,-.352);slot.rotation.z=-side*.12;root.add(slot);
    }
    const pivot=bossMesh(new THREE.CylinderGeometry(.085,.085,.035,16),gasket);
    pivot.rotation.x=Math.PI/2;pivot.position.set(side*.77,1.49,-.29);root.add(pivot);
    const pivotCap=bossMesh(new THREE.CylinderGeometry(.052,.052,.04,16),microTrim);
    pivotCap.rotation.x=Math.PI/2;pivotCap.position.set(side*.77,1.49,-.315);root.add(pivotCap);
   }
   bevelPlate([[-.34,-.22],[-.25,-.32],[.25,-.32],[.34,-.22],[.28,.18],[.12,.27],[-.12,.27],[-.28,.18]],.105,secondary,[0,1.43,-.345]);
   bevelPlate([[-.22,-.13],[-.17,-.2],[.17,-.2],[.22,-.13],[.16,.14],[-.16,.14]],.026,gasket,[0,1.43,-.414]);
   for(let row=0;row<4;row++){
    const telemetry=bossMesh(new THREE.BoxGeometry(.22-row*.025,.018,.014),row===0?trim:microTrim);
    telemetry.position.set(0,1.34+row*.055,-.438);root.add(telemetry);
   }
   // Layered forearm shrouds: chamfered plates over dark mechanical gaps.
   for(const side of [-1,1]){
    bevelPlate([[-.13,-.2],[-.09,-.27],[.09,-.27],[.14,-.16],[.1,.18],[-.1,.2]],.075,armor,[side*.72,.96,-.2],[0,0,side*.08]);
    for(let rib=0;rib<4;rib++){
     const fin=bossMesh(new THREE.BoxGeometry(.17,.018,.045),trim);
     fin.position.set(side*.72,.86+rib*.065,-.252);fin.rotation.z=side*.08;root.add(fin);
    }
   }
  }
  if(type===2){
   const chest=bossMesh(new THREE.BoxGeometry(.58,.62,.13),armor);chest.position.set(0,1.48,-.2);chest.rotation.x=-.08;chest.castShadow=true;root.add(chest);
   for(let row=0;row<3;row++)for(const side of [-1,1]){const scale=bossMesh(new THREE.SphereGeometry(.14,16,12),trim);scale.scale.set(1.25,.58,.32);scale.position.set(side*(.19+row*.025),1.32-row*.17,-.29);scale.rotation.z=side*.12;root.add(scale);}
   const hammerGlow=new THREE.PointLight('#7acbff',18,8,2);hammerGlow.position.set(.9,1.45,-.5);root.add(hammerGlow);
   for(const side of [-1,1]){const knee=bossMesh(new THREE.DodecahedronGeometry(.2),armor);knee.position.set(side*.22,.47,-.13);root.add(knee);}
  }else if(type===0){
   // Crimson juggernaut: broad overlapping sternum plates and reinforced shoulder rims.
   const under=new THREE.MeshStandardMaterial({color:'#171e28',metalness:.38,roughness:.58});
   const plateGeo=new THREE.CapsuleGeometry(.115,.25,5,12);
   for(let row=0;row<3;row++){
    const plate=bossMesh(plateGeo,armor);
    plate.position.set(0,1.58-row*.19,-.285+row*.018);
    plate.rotation.z=Math.PI/2;
    plate.scale.set(1.35,1,.42);
    plate.castShadow=true;root.add(plate);
    const seam=bossMesh(new THREE.BoxGeometry(.34,.012,.018),trim);
    seam.position.set(0,1.66-row*.19,-.322+row*.018);root.add(seam);
   }
   for(const side of [-1,1]){
    const guard=bossMesh(new THREE.SphereGeometry(.28,20,14),under);
    guard.position.set(side*.49,1.66,.04);guard.scale.set(1.35,.88,1.18);root.add(guard);
    const ridge=bossMesh(new THREE.TorusGeometry(.23,.026,8,24),trim);
    ridge.position.set(side*.49,1.66,-.16);ridge.rotation.y=Math.PI/2;root.add(ridge);
    for(let i=0;i<4;i++){
     const bolt=bossMesh(new THREE.SphereGeometry(.018,10,8),trim);
     bolt.position.set(side*(.32+i*.095),1.47,-.34);root.add(bolt);
    }
   }
  }else if(type===1){
   // Stalker carapace: layered dorsal shell segments and articulated side plates.
   const shellMat=new THREE.MeshStandardMaterial({color:'#111c29',metalness:.72,roughness:.28,bumpMap:metalGrain,bumpScale:.009,roughnessMap:metalGrain});
   for(let row=0;row<4;row++){
    const shellPlate=bossMesh(new THREE.SphereGeometry(.25,20,14),shellMat);
    shellPlate.position.set(0,1.64-row*.19,.2+row*.045);
    shellPlate.scale.set(1.35,.55,.42);shellPlate.castShadow=true;root.add(shellPlate);
    const ridge=bossMesh(new THREE.TorusGeometry(.19,.018,7,24),trim);
    ridge.position.set(0,1.64-row*.19,.29+row*.045);root.add(ridge);
   }
   for(const side of [-1,1])for(let i=0;i<3;i++){
    const sidePlate=bossMesh(new THREE.ConeGeometry(.13,.48-i*.07,8),armor);
    sidePlate.position.set(side*(.48+i*.09),1.49-i*.15,.08+i*.08);
    sidePlate.rotation.z=side*-.72;sidePlate.rotation.x=.35;sidePlate.castShadow=true;root.add(sidePlate);
   }
   const spine=bossMesh(new THREE.CylinderGeometry(.035,.07,.72,10),trim);
   spine.position.set(0,1.52,.42);spine.rotation.x=Math.PI/2;root.add(spine);
  }else if(type===3){
   const ribMat=new THREE.MeshStandardMaterial({color:'#261c35',metalness:.72,roughness:.3,emissive:'#42146c',emissiveIntensity:.3});
   for(let row=0;row<4;row++)for(const side of [-1,1]){const rib=bossMesh(new THREE.CapsuleGeometry(.045,.26,4,8),ribMat);rib.position.set(side*(.2+row*.015),1.38-row*.13,-.245);rib.rotation.z=side*.62;root.add(rib);}
   const collar=bossMesh(new THREE.TorusGeometry(.34,.065,10,32),trim);collar.position.set(0,1.77,-.08);root.add(collar);
   const shoulderSpikes=[];
   for(const side of [-1,1])for(let i=0;i<3;i++){const spike=bossMesh(new THREE.ConeGeometry(.12,.72-i*.1,10),trim);spike.position.set(side*(.55+i*.09),1.72-i*.13,.02+i*.12);spike.rotation.z=side*.78;spike.castShadow=true;root.add(spike);shoulderSpikes.push(spike);}
   const mantle=bossMesh(new THREE.ConeGeometry(.72,1.15,8,1,true),ribMat);mantle.position.set(0,1.45,.28);mantle.rotation.x=-.25;root.add(mantle);
   const voidCore=bossMesh(new THREE.IcosahedronGeometry(.22,2),new THREE.MeshStandardMaterial({color:'#a85cff',emissive:'#7b22e6',emissiveIntensity:1.7,metalness:.45,roughness:.16}));voidCore.position.set(0,1.42,-.34);root.add(voidCore);
   const voidLight=new THREE.PointLight('#a34cff',26,10,2);voidLight.position.set(0,1.42,-.65);root.add(voidLight);
  }else if(type===4){
   // Abyss demon: corrupted rib cage, spined mantle and a suspended void reactor.
   const abyssMat=new THREE.MeshStandardMaterial({color:'#1b1027',metalness:.68,roughness:.34,emissive:'#45105f',emissiveIntensity:.38,bumpMap:metalGrain,bumpScale:.008});
   for(let row=0;row<4;row++)for(const side of [-1,1]){
    const rib=bossMesh(new THREE.CapsuleGeometry(.042,.25,4,9),abyssMat);
    rib.position.set(side*(.17+row*.012),1.47-row*.13,-.27);rib.rotation.z=side*.58;root.add(rib);
    const node=bossMesh(new THREE.SphereGeometry(.025,10,8),trim);
    node.position.set(side*(.2+row*.012),1.45-row*.13,-.315);root.add(node);
   }
   const mantle=bossMesh(new THREE.ConeGeometry(.76,1.12,9,1,true),abyssMat);
   mantle.position.set(0,1.48,.27);mantle.rotation.x=-.28;root.add(mantle);
   for(const side of [-1,1])for(let i=0;i<3;i++){
    const spike=bossMesh(new THREE.ConeGeometry(.1,.58-i*.09,8),trim);
    spike.position.set(side*(.49+i*.1),1.69-i*.14,.12+i*.1);spike.rotation.z=side*.82;root.add(spike);
   }
   const voidCore=bossMesh(new THREE.IcosahedronGeometry(.2,2),new THREE.MeshStandardMaterial({color:'#b86aff',emissive:'#8b24d8',emissiveIntensity:1.8,metalness:.38,roughness:.16}));
   voidCore.position.set(0,1.4,-.37);root.add(voidCore);
   const voidLight=new THREE.PointLight('#a34cff',22,9,2);voidLight.position.set(0,1.42,-.62);root.add(voidLight);
  }else if(type===5){
   // Death knight: heavy gorget, overlapping breastplate and raised central crest.
   const gorget=bossMesh(new THREE.TorusGeometry(.36,.085,12,36),armor);
   gorget.position.set(0,1.78,-.08);gorget.scale.set(1.12,.72,1);root.add(gorget);
   const breast=bossMesh(new THREE.CapsuleGeometry(.22,.48,6,16),armor);
   breast.position.set(0,1.38,-.29);breast.scale.set(1.25,1,.42);breast.rotation.z=Math.PI/2;root.add(breast);
   for(const side of [-1,1]){
    const flange=bossMesh(new THREE.ConeGeometry(.12,.52,8),trim);
    flange.position.set(side*.42,1.55,-.14);flange.rotation.z=side*.9;root.add(flange);
    for(let i=0;i<4;i++){
     const rivet=bossMesh(new THREE.SphereGeometry(.014,10,8),trim);
     rivet.position.set(side*(.18+i*.075),1.25,-.34);root.add(rivet);
    }
   }
   const crest=bossMesh(new THREE.ConeGeometry(.16,.78,8),armor);
   crest.position.set(0,2.02,.22);crest.rotation.x=-.35;root.add(crest);
   const crestLine=bossMesh(new THREE.CylinderGeometry(.012,.012,.52,8),trim);
   crestLine.position.set(0,1.99,.31);root.add(crestLine);
  }
  // Rear-facing power architecture: visible from flanks and behind, with a
  // different silhouette for every boss instead of a shared backpack.
  const rearDark=new THREE.MeshStandardMaterial({color:'#111923',metalness:.76,roughness:.3,bumpMap:metalGrain,bumpScale:.006});
  const rearGlow=new THREE.MeshStandardMaterial({color:palette.glow,emissive:palette.glow,emissiveIntensity:1.15,metalness:.48,roughness:.2});
  const rearPlate=bossMesh(new THREE.BoxGeometry(.48,.56,.16),rearDark);
  rearPlate.position.set(0,1.48,.34);rearPlate.castShadow=true;root.add(rearPlate);
  const rearSpine=bossMesh(new THREE.CylinderGeometry(.045,.065,.72,12),trim);
  rearSpine.position.set(0,1.5,.46);root.add(rearSpine);
  for(let i=0;i<4;i++){
   const clamp=bossMesh(new THREE.BoxGeometry(.62,.045,.12),armor);
   clamp.position.set(0,1.25+i*.16,.39);root.add(clamp);
   for(const side of [-1,1]){
    const bolt=bossMesh(new THREE.SphereGeometry(.022,10,8),trim);
    bolt.position.set(side*.25,1.25+i*.16,.47);root.add(bolt);
   }
  }
  if(type===0){
   // Juggernaut: twin armored heat exchangers.
   for(const side of [-1,1]){
    const pod=bossMesh(new THREE.CylinderGeometry(.13,.17,.72,12),rearDark);
    pod.position.set(side*.34,1.53,.43);pod.rotation.x=Math.PI/2;root.add(pod);
    for(let i=0;i<5;i++){
     const fin=bossMesh(new THREE.BoxGeometry(.24,.035,.16),trim);
     fin.position.set(side*.34,1.25+i*.13,.54);root.add(fin);
    }
    const exhaust=bossMesh(new THREE.CylinderGeometry(.085,.11,.035,16),rearGlow);
    exhaust.position.set(side*.34,1.53,.8);exhaust.rotation.x=Math.PI/2;root.add(exhaust);
   }
  }else if(type===1){
   // Ghost Queen: floating twin stabilizer rings.
   for(const side of [-1,1]){
    const ring=bossMesh(new THREE.TorusGeometry(.2,.027,8,28),rearGlow);
    ring.position.set(side*.3,1.53,.52);ring.rotation.y=Math.PI/2;root.add(ring);
    const hub=bossMesh(new THREE.OctahedronGeometry(.105,1),rearDark);
    hub.position.set(side*.3,1.53,.48);root.add(hub);
    for(let i=0;i<3;i++){
     const vane=bossMesh(new THREE.BoxGeometry(.035,.3,.07),armor);
     vane.position.set(side*(.3+i*.06),1.52,.39);vane.rotation.z=side*.22;root.add(vane);
    }
   }
  }else if(type===2){
   // Mutant Beast: exposed bio-mechanical spinal growth and paired pumps.
   for(let i=0;i<5;i++){
    const vertebra=bossMesh(new THREE.SphereGeometry(.105,14,10),armor);
    vertebra.position.set(0,1.2+i*.16,.51);vertebra.scale.set(1.15,.72,.75);root.add(vertebra);
   }
   for(const side of [-1,1]){
    const pump=bossMesh(new THREE.SphereGeometry(.16,16,12),rearDark);
    pump.position.set(side*.34,1.43,.46);pump.scale.set(1,.85,1.2);root.add(pump);
    const tube=bossMesh(new THREE.TorusGeometry(.12,.018,7,20),rearGlow);
    tube.position.set(side*.34,1.43,.57);root.add(tube);
   }
  }else if(type===3){
   // Mech Commander: angular reactor pack with twin vertical exhausts.
   const reactor=bossMesh(new THREE.BoxGeometry(.58,.62,.2),armor);
   reactor.position.set(0,1.53,.49);root.add(reactor);
   for(const side of [-1,1]){
    const exhaust=bossMesh(new THREE.CylinderGeometry(.085,.12,.58,10),rearDark);
    exhaust.position.set(side*.22,1.55,.66);root.add(exhaust);
    const nozzle=bossMesh(new THREE.CylinderGeometry(.055,.075,.035,12),rearGlow);
    nozzle.position.set(side*.22,1.55,.96);nozzle.rotation.x=Math.PI/2;root.add(nozzle);
   }
   for(let i=0;i<3;i++){
    const status=bossMesh(new THREE.BoxGeometry(.28,.025,.018),rearGlow);
    status.position.set(0,1.34+i*.15,.61);root.add(status);
   }
  }else if(type===4){
   // Abyss Demon: broken halo and suspended energy conduits.
   const halo=bossMesh(new THREE.TorusGeometry(.36,.035,8,36,Math.PI*1.55),rearGlow);
   halo.position.set(0,1.63,.52);root.add(halo);
   for(const side of [-1,1]){
    const conduit=new THREE.CatmullRomCurve3([
     new THREE.Vector3(side*.12,1.22,.49),
     new THREE.Vector3(side*.32,1.42,.56),
     new THREE.Vector3(side*.27,1.78,.52)
    ]);
     const tube=bossMesh(new THREE.TubeGeometry(conduit,18,.035,8,false),rearGlow);
    root.add(tube);
    const shard=bossMesh(new THREE.ConeGeometry(.09,.34,7),armor);
    shard.position.set(side*.38,1.82,.48);shard.rotation.z=side*.5;root.add(shard);
   }
  }else if(type===5){
   // Death Knight: cold-fusion battery and symmetrical frost radiators.
   const battery=bossMesh(new THREE.OctahedronGeometry(.22,1),rearGlow);
   battery.position.set(0,1.52,.55);root.add(battery);
   for(const side of [-1,1]){
    const radiator=bossMesh(new THREE.BoxGeometry(.13,.68,.12),armor);
    radiator.position.set(side*.34,1.52,.49);root.add(radiator);
    for(let i=0;i<5;i++){
     const fin=bossMesh(new THREE.BoxGeometry(.22,.035,.15),trim);
     fin.position.set(side*.34,1.25+i*.13,.52);root.add(fin);
    }
   }
  }
 }
 bind(){
  window.addEventListener('pointerdown',()=>this.audio.unlock(),{once:true,passive:true});
  window.addEventListener('keydown',e=>{if(e.code==='AltLeft'||e.code==='AltRight'){document.exitPointerLock?.();this.keys={};this.setBlock(false);return;}this.keys[e.code]=true;if(['Space','ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.code))e.preventDefault();if(e.repeat)return;if(e.code==='Space')this.dodge();if(e.code==='KeyJ'||e.code==='Enter')this.attack();if(e.code==='ShiftLeft')this.iaido();if(e.code==='KeyK')this.setBlock(true);if(e.code==='KeyE')this.pickupChest();if(e.code==='KeyR')this.ultimate();if(e.code==='KeyC')this.onStatsToggle?.();if(e.code==='Digit1')this.switchWeapon('solar');if(e.code==='Digit2')this.switchWeapon('demon');if(e.code==='Digit3')this.switchWeapon('ak');if(e.code==='Digit4')this.switchWeapon('katana');});
  window.addEventListener('keyup',e=>{this.keys[e.code]=false;if(e.code==='KeyK')this.setBlock(false);});
  document.addEventListener('pointerlockchange',()=>{if(document.pointerLockElement!==canvas)clearMovementKeys();});
  const clearMovementKeys=()=>{this.keys={};this.setBlock(false);};window.addEventListener('blur',clearMovementKeys);document.addEventListener('visibilitychange',()=>{if(document.hidden)clearMovementKeys();});
  const canvas=this.renderer.domElement;let lookId=null,lastX=0,lastY=0;
  canvas.addEventListener('pointerdown',e=>{if(this.paused)return;if(this.isTouch()){lookId=e.pointerId;lastX=e.clientX;lastY=e.clientY;}else if(e.button===0&&!this.pointerLocked){canvas.requestPointerLock?.();}});
  document.addEventListener('pointerlockchange',()=>{this.pointerLocked=document.pointerLockElement===canvas;});
  canvas.addEventListener('pointermove',e=>{if(this.isTouch()&&lookId===e.pointerId){this.cameraYaw-=(e.clientX-lastX)*.006*(this.mouseSensitivity||1);this.cameraPitch=THREE.MathUtils.clamp(this.cameraPitch-(e.clientY-lastY)*.004*(this.mouseSensitivity||1),-.8,.8);lastX=e.clientX;lastY=e.clientY;}});
  const endLook=e=>{if(lookId===e.pointerId)lookId=null;};canvas.addEventListener('pointerup',endLook);canvas.addEventListener('pointercancel',endLook);
  window.addEventListener('mousemove',e=>{if(this.paused||this.isTouch())return;if(this.pointerLocked){this.cameraYaw-=e.movementX*.0025*(this.mouseSensitivity||1);this.cameraPitch=THREE.MathUtils.clamp(this.cameraPitch-e.movementY*.0018*(this.mouseSensitivity||1),-.8,.8);}else if(e.target===canvas){if(this.lastMouseX!==undefined){this.cameraYaw-=(e.clientX-this.lastMouseX)*.004*(this.mouseSensitivity||1);this.cameraPitch=THREE.MathUtils.clamp(this.cameraPitch-(e.clientY-this.lastMouseY)*.003*(this.mouseSensitivity||1),-.8,.8);}this.lastMouseX=e.clientX;this.lastMouseY=e.clientY;}});
  canvas.addEventListener('mouseenter',e=>{this.lastMouseX=e.clientX;this.lastMouseY=e.clientY;});
  window.addEventListener('mousedown',e=>{if(e.button===0&&!this.isTouch()&&!this.paused&&!e.target.closest('button'))this.attack();if(e.button===2&&!this.isTouch())this.iaido();});window.addEventListener('contextmenu',e=>e.preventDefault());
 }

moveEnemyToward(e,delta,radius=.42){const root=e.model.root,start=root.position.clone();this.moveActor(root,delta,radius,e);let moved=root.position.distanceTo(start);if(moved>.025){e.navBlocked=false;e.navBlockedTime=0;e.lastMoveAt=performance.now();return moved;}e.navBlocked=true;e.navBlockedTime=(e.navBlockedTime||0)+Math.min(.1,delta.length());if(e.navBlockedTime>.45){e.navSide=-(e.navSide||1);e.navBlockedTime=0;}const direction=delta.clone().setY(0);if(direction.lengthSq()<1e-8)return 0;direction.normalize();const distance=Math.max(.025,delta.length()),side=e.navSide||1,angles=[side*.95,-side*.95,side*1.55,-side*1.55,Math.PI];for(const angle of angles){const candidate=direction.clone().applyAxisAngle(new THREE.Vector3(0,1,0),angle).multiplyScalar(distance),before=root.position.clone();this.moveActor(root,candidate,radius,e);moved=root.position.distanceTo(before);if(moved>.025){e.navBlocked=false;e.navBlockedTime=0;e.lastMoveAt=performance.now();return moved;}}if(performance.now()-(e.lastMoveAt||0)>3200)this.relocateLostEnemy(e);return 0;}
 relocateLostEnemy(e){if(!e||e.dead||!e.model?.root)return;const root=e.model.root,p=this.player.root.position,dist=root.position.distanceTo(p);if(Number.isFinite(dist)&&dist<24&&!e.navBlocked)return;const point=this.findEnemySpawnPoint(e.spawnIndex??0,Math.max(1,this.enemies.filter(x=>!x.dead).length));root.position.copy(point);root.position.y=0;root.visible=true;root.rotation.y=Math.atan2(p.x-point.x,p.z-point.z);e.navBlocked=false;e.navBlockedTime=0;e.lastMoveAt=performance.now();}
  // Move an actor in axis-separated steps so it slides along solid building walls
 // instead of tunnelling through them. Also keep living enemies from overlapping.
 moveActor(root, delta, radius = .42, actor = null) {
  const finiteVector=v=>!!v&&Number.isFinite(v.x)&&Number.isFinite(v.y)&&Number.isFinite(v.z);
  if(!root||!finiteVector(root.position)||!finiteVector(delta)){
   if(actor?.boss&&actor.bossType===0)hulkDiagnosticCode('HULK_MOVE_VECTOR_INVALID',{root:root?.position?.toArray?.(),delta:delta?.toArray?.()});
   if(root&&!finiteVector(root.position))root.position.set(0,0,0);
   return root?.position||new THREE.Vector3();
  }
  const colliders = this.world.buildingColliders || [];
  const segments = this.citySegments || [{ z: 0 }];
  const blocked = (x, z) => {
   const dynamic = [this.chest?.group?.position, this.bossDrop?.group?.position].filter(Boolean);
   for (const p of dynamic) { const dx=x-p.x,dz=z-p.z; if(dx*dx+dz*dz < (radius+.82)*(radius+.82)) return true; }
   for (const seg of segments) for (const c of colliders) {
    const cz = z - (seg.z || 0);
    if (c.type === 'circle') { const dx=x-c.x, dz=cz-c.z; if (dx*dx+dz*dz < (c.r+radius)*(c.r+radius)) return true; }
    else if (x > c.minX-radius && x < c.maxX+radius && cz > c.minZ-radius && cz < c.maxZ+radius) return true;
   }
   return false;
  };
  const startX=root.position.x,startZ=root.position.z;
  const x=startX+delta.x;if(!blocked(x,startZ))root.position.x=x;
  const z=startZ+delta.z;if(!blocked(root.position.x,z))root.position.z=z;
  // Character bodies are solid too: the player and living enemies cannot occupy the same space.
  const px=this.player?.root?.position;
  if(actor && px && px!==root.position){
   const min=radius+.46,dx=root.position.x-px.x,dz=root.position.z-px.z,d2=dx*dx+dz*dz;
   if(d2<min*min){const d=Math.sqrt(d2)||.001,nx=dx/d,nz=dz/d,push=min-d;const tx=root.position.x+nx*push,tz=root.position.z+nz*push;if(!blocked(tx,root.position.z))root.position.x=tx;if(!blocked(root.position.x,tz))root.position.z=tz;}
  }
  if(actor){
   for(const other of this.enemies){
    if(other===actor||other.dead||!other.model?.root)continue;
    const or=other.spider?1.15:other.boss?.95:other.elite?.78:.42,min=radius+or,dx=root.position.x-other.model.root.position.x,dz=root.position.z-other.model.root.position.z,d2=dx*dx+dz*dz;
    if(d2>=min*min)continue;
    const d=Math.sqrt(d2)||.001,nx=dx/d,nz=dz/d,push=min-d,tx=root.position.x+nx*push,tz=root.position.z+nz*push;
    if(!blocked(tx,root.position.z))root.position.x=tx;if(!blocked(root.position.x,tz))root.position.z=tz;
   }
  } else {
   for(const other of this.enemies){
    if(other.dead||!other.model?.root)continue;
    const or=other.spider?1.15:other.boss?.95:other.elite?.78:.42,min=radius+or,dx=root.position.x-other.model.root.position.x,dz=root.position.z-other.model.root.position.z,d2=dx*dx+dz*dz;
    if(d2>=min*min)continue;
    const d=Math.sqrt(d2)||.001,nx=dx/d,nz=dz/d,push=min-d,tx=root.position.x+nx*push,tz=root.position.z+nz*push;
    if(!blocked(tx,root.position.z))root.position.x=tx;if(!blocked(root.position.x,tz))root.position.z=tz;
   }
  }
  return root.position;
 }
 isTouch(){return matchMedia('(pointer: coarse)').matches;}setMobileMove(x,y){this.mobile.x=x;this.mobile.y=y;}setBlock(v){if(v&&!this.block)this.parryWindow=.24;this.block=v;}
 start(){this.started=true;this.renderer.info.autoReset=false;this.clock.start();this.loop();}
 getFrameStats(){
  const samples=this.frameTimes.slice(-180);
  const sorted=samples.slice().sort((a,b)=>a-b);
  const at=p=>sorted.length?sorted[Math.min(sorted.length-1,Math.floor(sorted.length*p))]:0;
  const avg=samples.length?samples.reduce((a,b)=>a+b,0)/samples.length:0;
  return {
   samples:samples.length,
   fps:samples.length?1000/(samples.reduce((a,b)=>a+b,0)/samples.length):0,
   avgMs:avg,medianMs:at(.5),p95Ms:at(.95),maxMs:samples.length?Math.max(...samples):0,
   quality:this.world.getRenderStats?.().quality||'high',
   pixelRatio:this.renderer.getPixelRatio(),
   resolutionScale:this.resolutionScale,
   buffer:{width:this.renderer.domElement.width,height:this.renderer.domElement.height},
   render:this.lastRenderInfo,
   aliveEnemies:this.enemies.filter(e=>!e.dead).length,
   scannedEnemies:this.enemies.filter(e=>!e.dead&&e.model?.visualRoot).length,
   realisticAsset:!!this.realisticAsset
  };
 }
 loop=()=>{
  requestAnimationFrame(this.loop);
  const raw=this.clock.getDelta();
  if(this.paused)return;
  const feelScale=this.feel?this.feel.tick(raw):1;
  const dt=Math.min(raw,.04)*feelScale;
  this.update(dt);
  this.feel?.applyCamera(raw);
  this.feel?.update(dt,raw);
  this.renderer.info.reset();
  if(this.world.composer)this.world.composer.render();else this.renderer.render(this.scene,this.camera);
  const frameMs=raw*1000;
  this.lastRenderInfo={calls:this.renderer.info.render.calls,triangles:this.renderer.info.render.triangles,lines:this.renderer.info.render.lines};
  if(Number.isFinite(frameMs)&&frameMs>0&&frameMs<250){
   this.frameTimes.push(frameMs);if(this.frameTimes.length>180)this.frameTimes.shift();
   this.adaptWindow.push(frameMs);
   if(this.adaptWindow.length>=120)this.adaptResolution();
  }
 };
 adaptResolution(){
  const samples=this.adaptWindow.splice(0).sort((a,b)=>a-b);
  if(!samples.length||this.renderer.softwareRenderer||new URLSearchParams(location.search).get('test')==='1')return;
  const now=performance.now();
  if(now<this.adaptCooldownUntil)return;
  const avg=samples.reduce((a,b)=>a+b,0)/samples.length;
  const p95=samples[Math.floor(samples.length*.95)];
  if((avg>21.5||p95>32)&&this.resolutionScale>.7){
   this.resolutionScale=Math.max(.7,this.resolutionScale-.1);
   this.world.setPerformanceScale?.(this.resolutionScale);
   this.adaptCooldownUntil=now+6000;this.lowWindows=0;
   console.info('Adaptive resolution: '+Math.round(this.resolutionScale*100)+'% (avg '+avg.toFixed(1)+' ms, p95 '+p95.toFixed(1)+' ms)');
  }else if(avg<14&&p95<19&&this.resolutionScale<1){
   this.lowWindows++;
   if(this.lowWindows>=2){
    this.resolutionScale=Math.min(1,this.resolutionScale+.05);
    this.world.setPerformanceScale?.(this.resolutionScale);
    this.adaptCooldownUntil=now+8000;this.lowWindows=0;
   }
  }else this.lowWindows=0;
 }pause(){this.paused=true;document.exitPointerLock?.();document.querySelector('#pauseOverlay').classList.remove('hidden');}resume(){this.paused=false;document.querySelector('#pauseOverlay').classList.add('hidden');this.clock.getDelta();}retryEncounter(){if(this.spawningEncounter)return;this.gameOver=false;this.paused=false;this.hp=this.maxHp;this.poisonTime=0;this.poisonImmune=0;this.buff=null;this.buffTime=0;this.attackTime=0;this.iaidoTime=0;this.dodgeTime=0;this.invuln=1.1;this.block=false;this.parryWindow=0;this.combo=0;this.comboWindow=0;this.swordCharge=0;this.keys={};this.mobile={x:0,y:0};this.onAdvance?.({show:false,district:this.districtNumber});document.querySelector('#gameOverOverlay')?.classList.add('hidden');document.querySelector('#pauseOverlay')?.classList.add('hidden');this.spawnEncounter();this.clock.getDelta();this.updateUI();this.onToast?.('已在当前位置复活 · 本街区重新挑战');}
 attack(){if(this.paused||this.hp<=0||this.attackTime>0||this.iaidoTime>0)return;this.attackCount=(this.attackCount||0)+1;localStorage.setItem('ns_attack_count',this.attackCount);this.checkExpandedAchievements('attacks',this.attackCount);this.trackQuest('attacks');this.attackDuration=Math.max(.12,.42/(1+(this.attackSpeedBonus||0))*(this.poisonTime>0?2:1));this.attackTime=this.attackDuration;this.combo=this.comboWindow>0?this.combo%3+1:1;this.comboWindow=.9;this.bestCombo=Math.max(this.bestCombo,this.combo);localStorage.setItem('ns_best_combo',this.bestCombo);if(this.combo>=3)this.unlockAchievement('combo_3','三段连斩','完成一次三连击',25);const p=this.player.root;let target=null,best=3.6;for(const e of this.enemies){if(e.dead)continue;const d=p.position.distanceTo(e.model.root.position),dir=e.model.root.position.clone().sub(p.position).normalize(),facing=new THREE.Vector3(0,0,-1).applyQuaternion(p.quaternion);if(d<best&&facing.dot(dir)>.0){best=d;target=e;}}const damage=(this.activeWeapon==='katana'?30*(this.attackMultiplier||1) :Math.round((this.baseAttack||15)*(1+(this.skillAttackBonus||0))))*(this.activeWeapon==='solar'?1.65:this.activeWeapon==='demon'?1.2:this.activeWeapon==='ak'?.8:1);this.audio.play('slash');if(this.activeWeapon!=='ak')this.feel?.slash(this.activeWeapon==='demon'?'#b86cff':this.activeWeapon==='solar'?'#ffd45c':this.swordColor,this.combo>=3?1.7:1);if(this.activeWeapon==='ak'){this.spawnWeaponProjectile(damage,34,target);}else{this.spawnBladeWave(damage,this.activeWeapon==='demon'?'#b86cff':this.activeWeapon==='solar'?'#ffd45c':this.swordColor,target);}if(target){this.damageEnemy(target,damage);target.stun=.5;}if(this.activeWeapon==='katana')this.swordCharge=Math.min(3,this.swordCharge+1);this.onToast?.(this.activeWeapon==='ak'?'AK47 连射':target?'挥砍 + 蓝色剑气':'挥砍 + 剑气');this.updateUI();}
 iaido(){if(this.paused||this.hp<=0||this.iaidoTime>0||this.attackTime>0)return;this.iaidoTime=.72;this.invuln=Math.max(this.invuln,.28);const p=this.player.root,dir=new THREE.Vector3(0,0,-1).applyQuaternion(p.quaternion).normalize();p.position.addScaledVector(dir,2.2);let hit=null,best=4.4;for(const e of this.enemies){if(e.dead)continue;const d=p.position.distanceTo(e.model.root.position),to=e.model.root.position.clone().sub(p.position).normalize();if(d<best&&dir.dot(to)>.35){best=d;hit=e;}}this.audio.play('iaido');this.feel?.slash('#eaffff',2.4);if(hit){this.damageEnemy(hit,200);hit.stun=.9;this.onToast?.('居合拔刀斩！');}}
 spawnBladeWave(damage=15,color='#39dfff',ignore=null,scale=1){const dir=new THREE.Vector3(0,0,-1).applyQuaternion(this.player.root.quaternion).normalize(),origin=this.player.root.position.clone().add(new THREE.Vector3(0,1.25,0)).addScaledVector(dir,1.45),group=new THREE.Group();this.scene.add(group);group.position.copy(origin);group.quaternion.setFromUnitVectors(new THREE.Vector3(0,0,-1),dir);const flip=this.slashFlip=!this.slashFlip;const core=new THREE.Mesh(new THREE.PlaneGeometry(1.5*scale,1.5*scale),slashWaveMaterial(color,.74));core.position.y=.16;core.rotation.z=flip?-.14:.14;core.scale.x=flip?-1:1;core.userData.baseOpacity=.74;group.add(core);const glow=new THREE.Mesh(new THREE.PlaneGeometry(1.78*scale,1.78*scale),slashWaveMaterial(color,.13));glow.position.set(0,.16,.012);glow.rotation.z=core.rotation.z;glow.scale.x=core.scale.x;glow.userData.baseOpacity=.13;group.add(glow);this.waves.push({group,dir,life:.62,hit:new Set(ignore?[ignore]:[]),speed:34,color,damage,spin:.22});}
spawnWeaponProjectile(damage=12,speed=34,ignore=null){const dir=new THREE.Vector3(0,0,-1).applyQuaternion(this.player.root.quaternion).normalize(),group=new THREE.Group();this.scene.add(group);group.position.copy(this.player.root.position).add(new THREE.Vector3(0,1.25,0)).addScaledVector(dir,1);const bullet=new THREE.Mesh(new THREE.CylinderGeometry(.045,.045,.62,8),new THREE.MeshBasicMaterial({color:'#ffd36b',emissive:'#ff9d25'}));bullet.rotation.x=Math.PI/2;group.add(bullet);this.waves.push({group,dir,life:1.3,hit:new Set(ignore?[ignore]:[]),speed,color:'#ffd36b',damage});}
makeWeaponVisual(id){if(this.weaponVisual){this.player.root.remove(this.weaponVisual);this.weaponVisual=null;}if(id==='katana'){this.player.sword.visible=true;return;}this.player.sword.visible=false;const g=new THREE.Group();g.position.set(.5,1.12,.02);this.player.root.add(g);this.weaponVisual=g;if(id==='solar'){const blade=new THREE.Mesh(new THREE.BoxGeometry(.16,1.25,.055),new THREE.MeshStandardMaterial({color:'#f8df91',metalness:.8,roughness:.2,emissive:'#a86a16',emissiveIntensity:.45}));blade.position.y=.62;g.add(blade);const guard=new THREE.Mesh(new THREE.TorusGeometry(.2,.045,8,24),new THREE.MeshStandardMaterial({color:'#ffd66b',metalness:.8}));guard.position.y=.12;g.add(guard);const core=new THREE.Mesh(new THREE.BoxGeometry(.055,1.1,.07),new THREE.MeshBasicMaterial({color:'#fff1a6'}));core.position.y=.64;g.add(core);}else if(id==='demon'){for(let i=0;i<9;i++){const shard=new THREE.Mesh(new THREE.BoxGeometry(.09,.34,.045),new THREE.MeshStandardMaterial({color:'#9d4bff',emissive:'#6c1bc9',emissiveIntensity:.8,metalness:.35}));shard.position.set(Math.sin(i*1.7)*.11,.18+i*.12,Math.cos(i*1.7)*.035);shard.rotation.z=(i-4)*.045;g.add(shard);}}else{const body=new THREE.Mesh(new THREE.BoxGeometry(.14,.72,.16),new THREE.MeshStandardMaterial({color:'#30383b',metalness:.65,roughness:.35}));body.position.y=.28;g.add(body);const barrel=new THREE.Mesh(new THREE.CylinderGeometry(.035,.035,.62,8),new THREE.MeshStandardMaterial({color:'#171b1d',metalness:.7}));barrel.rotation.x=Math.PI/2;barrel.position.set(0,.46,-.28);g.add(barrel);const stock=new THREE.Mesh(new THREE.BoxGeometry(.12,.2,.24),new THREE.MeshStandardMaterial({color:'#765239'}));stock.position.set(0,.02,.13);g.add(stock);}}
switchWeapon(id){if(id==='katana'){this.activeWeapon=id;this.makeWeaponVisual(id);this.refreshFirstPersonWeapon();this.onWeaponChange?.(id);this.updateUI();this.onToast?.('切换：太刀');return;}if(!this.weaponOwned[id]){this.onToast?.('尚未解锁该武器');return;}this.activeWeapon=id;this.makeWeaponVisual(id);this.refreshFirstPersonWeapon();this.onWeaponChange?.(id);this.updateUI();this.onToast?.('已切换：'+({solar:'太阳神剑',demon:'魔刀千刃',ak:'AK47'}[id]));}
chooseWeapon(id){if(!['solar','demon','ak'].includes(id))return;this.weaponOwned[id]=true;localStorage.setItem('ns_weapon_owned',JSON.stringify(this.weaponOwned));this.switchWeapon(id);this.onToast?.('解锁武器：'+({solar:'太阳神剑',demon:'魔刀千刃',ak:'AK47'}[id]));this.saveCampaign();this.updateUI();}
ultimate(){if(this.paused||this.hp<=0)return;if(this.activeWeapon==='solar'){this.timeStop=1.15;this.spawnBladeWave(120,'#ffe47a',null,2.2);const p=this.player.root.position.clone(),target=this.enemies.filter(e=>!e.dead).sort((a,b)=>a.model.root.position.distanceTo(p)-b.model.root.position.distanceTo(p))[0]?.model.root.position||p.clone().add(new THREE.Vector3(0,0,-12)),sun=new THREE.Mesh(new THREE.SphereGeometry(6,28,20),new THREE.MeshBasicMaterial({color:'#ffbd35',transparent:true,opacity:.9,emissive:'#d47a12',emissiveIntensity:.45}));sun.position.copy(target).add(new THREE.Vector3(0,18,0));this.scene.add(sun);this.waves.push({group:sun,dir:new THREE.Vector3(0,-1,0),life:1.5,hit:new Set(),speed:12,damage:650});this.onToast?.('太阳神剑：时停斩击 · 巨型太阳坠落！');}else if(this.activeWeapon==='demon'){this.spawnBladeWave(260,'#a44cff',null,2);const w=this.waves[this.waves.length-1];w.baseScale=new THREE.Vector3(2.4,1.35,1);w.life=1.45;w.speed=36;for(let i=0;i<24;i++){const shard=new THREE.Mesh(new THREE.BoxGeometry(.06,.32,.04),new THREE.MeshBasicMaterial({color:'#bd79ff',emissive:'#7d20d5',emissiveIntensity:1}));shard.position.set((Math.random()-.5)*2,(Math.random()-.5)*1.6,.1);w.group.add(shard);}this.onToast?.('魔刀千刃：紫色碎片散开，超长刀刃斩击！');}else if(this.activeWeapon==='ak'){for(let i=0;i<8;i++)this.spawnWeaponProjectile(45,42);this.onToast?.('AK47：火力全开！');}else{this.spawnBladeWave(120,this.swordColor,null,2);this.onToast?.('太刀奥义：强力剑气！');}}
 buildBossRig(type){
  const staging=new THREE.Group();
  const model=type===0?makeHulkBoss(staging):makeOtherBoss(staging,type);
  if(type!==0)this.addBossArmorDetail(model.root,type);
  model.root.removeFromParent();addFootShade(model.root,2.55);
  const tones=['#ff5045','#88ebff','#bdff65','#ffab42','#cc63ff','#82dfff'];
  const accent=new THREE.MeshStandardMaterial({color:'#131f29',emissive:tones[type],emissiveIntensity:1.3,metalness:.65,roughness:.26});
  const crown=new THREE.Group();crown.name='district-halo';model.root.add(crown);crown.position.set(0,2.17,.45);
  for(const side of [-1,1]){
   const arc=new THREE.Mesh(new THREE.TorusGeometry(.64+.024*type,.012,6,46,1.05+type*.13),accent);
   arc.rotation.z=side<0?Math.PI-(1.05+type*.13)-.17:.17;crown.add(arc);
  }
  model.root.traverse(o=>{if(!o.isMesh||!o.castShadow)return;
   if(!o.geometry.boundingSphere)o.geometry.computeBoundingSphere();
   if(o.geometry.boundingSphere.radius*Math.max(o.scale.x,o.scale.y,o.scale.z)<.105)o.castShadow=false;
  });
  return model;
 }
 queueBossRig(){
  const type=Math.floor((this.districtNumber-1)/6)%6;
  if(this.bossActive||this.preparedBoss?.type===type||this.bossQueued)return;
  this.bossQueued=true;
  const schedule=fn=>window.requestIdleCallback?window.requestIdleCallback(fn,{timeout:2200}):setTimeout(fn,140);
  const jobs=type===0?[()=>proceduralTexture('#8d8377','skin',91),()=>proceduralSkinBump(91),()=>proceduralTexture('#a2988b','skin',92),()=>proceduralSkinBump(92)]:[];
  const next=()=>{
   if(this.bossActive||Math.floor((this.districtNumber-1)/6)%6!==type){this.bossQueued=false;return;}
   try{
    if(jobs.length){const tex=jobs.shift()();this.renderer.initTexture(tex);schedule(next);return;}
    this.preparedBoss={type,model:this.buildBossRig(type)};
   }catch(error){console.warn('Boss 预热失败，出场时重试',error);}
   this.bossQueued=false;
  };
  schedule(next);
 }
spawnBoss(){this.spawnBossType(Math.floor((this.districtNumber-1)/6)%6);}
spawnBossType(type){if(this.bossActive)return;type=THREE.MathUtils.clamp(Math.floor(Number(type)||0),0,5);const warm=this.preparedBoss?.type===type;const model=warm?this.preparedBoss.model:this.buildBossRig(type);if(warm)this.preparedBoss=null;this.scene.add(model.root);model.root.userData.warmSpawn=warm;model.root.scale.setScalar(type===0?.95:type===2?1.28:type===3?1.28:type===4?1.16:type===5?1.18:1.08);const cycle=Math.floor((this.districtNumber-1)/6),bossScale=1+cycle*.28;const hpBase=[700,1150,1650,1850,2100,2300][type];const boss={model,hp:hpBase*bossScale,maxHp:hpBase*bossScale,attack:2.2,stun:0,dead:false,boss:true,bossType:type,damageMultiplier:bossScale};const bossSpawn=this.findBossSpawnPoint(1.65);model.root.position.copy(bossSpawn);const toPlayer=this.player.root.position.clone().sub(bossSpawn);model.root.rotation.y=Math.atan2(-toPlayer.x,-toPlayer.z);boss.spawnIndex=0;boss.lastMoveAt=performance.now();this.addBossLighting(boss);this.enemies.push(boss);if(type===0){hulkSnapshot(boss,'boss-spawned');boss.model.root.userData.hulkDiagnostic=true;boss.model.root.userData.hulkSpawnPosition=boss.model.root.position.toArray();}this.bossActive=true;const names=['赛博暴君','幽影女王','变异巨兽','机甲统领','深渊魔王','死亡骑士'];this.onBoss?.({hp:boss.hp,maxHp:boss.maxHp,show:true,name:names[type]});this.onToast?.('BOSS 来袭：'+names[type]);}
spawnEncounter(){
  if(this.spawningEncounter)return;
  if(this.chest?.group){this.scene.remove(this.chest.group);this.chest=null;}
  if(this.bossDrop?.group){this.scene.remove(this.bossDrop.group);this.bossDrop=null;}
  for(const e of this.enemies)this.scene.remove(e.model.root);
  for(const b of this.bullets)this.scene.remove(b.mesh);
  for(const w of this.waves)this.scene.remove(w.group);
  this.enemies=[];this.bullets=[];this.waves=[];
  const n=(this.districtNumber-1)%6+1;
  this.bossActive=false;this.encounterActive=false;this.encounterCleared=false;this.spawningEncounter=true;
  if(n<6)this.queueBossRig?.();
  this.onAdvance?.({show:false,district:this.districtNumber});
  this.onDistrict?.(this.districtNumber);
  this.updateUI();
  const yieldFrame=()=>new Promise(resolve=>{
   if(typeof requestAnimationFrame==='function')requestAnimationFrame(()=>resolve());
   else setTimeout(resolve,16);
  });
  // Build one enemy per frame. The player can keep moving while character
  // geometry, health displays and scan attachments are prepared incrementally.
  (async()=>{
   try{
    if(n<=3){
     const total=5+n;
     for(let i=0;i<total;i++){this.spawnWave(1,i,total);await yieldFrame();}
    }else if(n===4){
     for(let i=0;i<6;i++){this.spawnWave(1,i,6);await yieldFrame();}
     for(let i=0;i<2;i++){this.spawnElites(1,i,2);await yieldFrame();}
    }else if(n===5){
     for(let i=0;i<5;i++){this.spawnElites(1,i,5);await yieldFrame();}
    }else{
     await yieldFrame();
     this.spawnBossType(Math.floor((this.districtNumber-1)/6)%6);
    }
   }catch(error){console.error('街区敌人分批生成失败：',error);}
   finally{
    this.spawningEncounter=false;
    // Let the normal clear-condition handler observe even a wave defeated
    // during its final spawn frames; otherwise the district could soft-lock.
    this.encounterActive=this.enemies.length>0;
    this.updateUI();
   }
  })();
 }
spawnElites(n,spawnOffset=0,formationTotal=n){for(let i=0;i<n;i++){const formationIndex=spawnOffset+i,model=makeEliteSuit(this.scene,100+formationIndex);model.root.scale.setScalar(1.08);const spawn=this.findEnemySpawnPoint(formationIndex,formationTotal,.85);model.root.position.copy(spawn);model.root.rotation.y=Math.atan2(this.player.root.position.x-spawn.x,this.player.root.position.z-spawn.z);const scale=1+Math.floor((this.districtNumber-1)/6)*.22;model.alwaysShowHealth=true;setHealthDisplay(model,450*scale,450*scale,1.28);const elite={model,hp:450*scale,maxHp:450*scale,attack:1.8*scale,damage:18*scale,stun:0,dead:false,elite:true,ranged:formationIndex%2===1,seed:100+formationIndex,spawnIndex:formationIndex,lastMoveAt:performance.now(),navSide:formationIndex%2?1:-1};this.enemies.push(elite);}}showAdvanceArrow(z){if(this.advanceArrow){this.scene.remove(this.advanceArrow);this.advanceArrow.traverse(o=>{o.geometry?.dispose?.();o.material?.dispose?.();});}const shape=new THREE.Shape();shape.moveTo(0,2.55);shape.lineTo(-.82,1.05);shape.lineTo(-.34,1.05);shape.lineTo(-.34,-1.55);shape.lineTo(.34,-1.55);shape.lineTo(.34,1.05);shape.lineTo(.82,1.05);shape.closePath();const geometry=new THREE.ShapeGeometry(shape);const positions=geometry.attributes.position,colors=[];const stops=[new THREE.Color('#ff304f'),new THREE.Color('#ff9c28'),new THREE.Color('#fff044'),new THREE.Color('#43f17b'),new THREE.Color('#22e5ff'),new THREE.Color('#3978ff'),new THREE.Color('#b45cff')];for(let i=0;i<positions.count;i++){const t=THREE.MathUtils.clamp((positions.getY(i)+1.55)/4.1,0,1)*(stops.length-1),idx=Math.min(stops.length-2,Math.floor(t)),c=stops[idx].clone().lerp(stops[idx+1],t-idx);colors.push(c.r,c.g,c.b);}geometry.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));geometry.rotateX(-Math.PI/2);const material=new THREE.MeshBasicMaterial({vertexColors:true,side:THREE.DoubleSide,transparent:true,opacity:.96,depthWrite:false});this.advanceArrow=new THREE.Group();const arrow=new THREE.Mesh(geometry,material);arrow.position.y=.14;arrow.renderOrder=5;arrow.scale.set(1.35,1,1.35);this.advanceArrow.add(arrow);const halo=new THREE.Mesh(new THREE.ShapeGeometry(shape),new THREE.MeshBasicMaterial({color:'#ffffff',transparent:true,opacity:.12,side:THREE.DoubleSide,depthWrite:false}));halo.scale.set(1.22,1.12,1.22);halo.position.y=.105;halo.rotation.x=-Math.PI/2;this.advanceArrow.add(halo);const beacon=new THREE.PointLight('#54f5ff',7,7,2);beacon.position.y=.45;this.advanceArrow.add(beacon);this.advanceArrow.position.set(0,0,z);this.scene.add(this.advanceArrow);}
 advanceDistrict(){this.unlockAchievement('district_'+Math.min(30,this.districtNumber),'街区征服者','推进至第 '+this.districtNumber+' 街区',Math.min(120,15+this.districtNumber*3));if(!this.encounterCleared)return;if(this.advanceArrow){this.scene.remove(this.advanceArrow);this.advanceArrow.traverse(o=>{o.geometry?.dispose?.();o.material?.dispose?.();});this.advanceArrow=null;}this.districtNumber++;this.maxDistrictReached=Math.max(this.maxDistrictReached||1,this.districtNumber);localStorage.setItem('ns_campaign_max_district',String(this.maxDistrictReached));this.districtProgress=this.districtNumber;this.checkExpandedAchievements('districts',this.districtNumber-1);this.saveCampaign();this.createHistorySave('抵达新街区');this.spawnEncounter();this.onToast?.('进入街区 '+this.districtNumber);}
createFirstPersonWeapon(){const g=new THREE.Group();const arm=new THREE.Mesh(new THREE.BoxGeometry(.2,.55,.22),mat('#252b32'));arm.position.set(.42,-.48,-.68);g.add(arm);const blade=new THREE.Mesh(new THREE.BoxGeometry(.055,.8,.045),mat('#dce8ef',.2,.85));blade.position.set(.43,-.05,-1);blade.rotation.z=-.18;g.add(blade);const grip=new THREE.Mesh(new THREE.CylinderGeometry(.035,.04,.3,8),mat('#17191d'));grip.position.set(.43,-.55,-.68);g.add(grip);this.fpWeapon=g;this.camera.add(g);const viewLight=new THREE.PointLight('#cfe4ff',2.05,2.4,2);viewLight.position.set(.34,-.02,-.34);this.camera.add(viewLight);this.refreshFirstPersonWeapon();}
refreshFirstPersonWeapon(){
  if(!this.fpWeapon)return;
  while(this.fpWeapon.children.length){const child=this.fpWeapon.children.pop();child.parent=null;child.traverse?.(o=>{if(o.geometry)o.geometry.dispose();});}
  const id=this.activeWeapon;
  const vm=new THREE.Group();this.fpWeapon.add(vm);
  const add=(geo,material,pos,rot)=>{const m=new THREE.Mesh(geo,material);m.position.set(...pos);if(rot)m.rotation.set(...rot);m.castShadow=false;m.receiveShadow=false;vm.add(m);return m;};
  const steel=new THREE.MeshStandardMaterial({color:'#aebbc5',metalness:.94,roughness:.2});
  const darkSteel=new THREE.MeshStandardMaterial({color:'#202a32',metalness:.88,roughness:.27});
  const black=new THREE.MeshStandardMaterial({color:'#11171c',metalness:.48,roughness:.62});
  const leather=new THREE.MeshStandardMaterial({color:'#493326',metalness:.05,roughness:.88});
  const gold=new THREE.MeshStandardMaterial({color:'#c69b4d',metalness:.88,roughness:.22});
  const glow=(color)=>new THREE.MeshStandardMaterial({color,metalness:.7,roughness:.18,emissive:color,emissiveIntensity:.8});
  const sleeve=new THREE.MeshStandardMaterial({color:'#161c22',roughness:.74,metalness:.08});
  if(id!=='ak'){
    const elbow=new THREE.Vector3(.62,-1.22,-.58),wrist=new THREE.Vector3(.43,-.82,-1.01);
    const forearmDir=wrist.clone().sub(elbow),forearmLength=forearmDir.length();
    const forearm=add(new THREE.CylinderGeometry(.052,.068,forearmLength,14),sleeve,[(elbow.x+wrist.x)/2,(elbow.y+wrist.y)/2,(elbow.z+wrist.z)/2]);
    forearm.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),forearmDir.normalize());
    // Cuff, glove palm, articulated fingers and knuckle plate wrap the tsuka
    // instead of reading as a floating black cylinder.
    add(new THREE.CylinderGeometry(.063,.058,.085,14),leather,[.435,-.828,-1.0],[.06,.02,0]);
    add(new THREE.CapsuleGeometry(.056,.082,5,12),leather,[.43,-.748,-.988],[.02,.1,.1]);
    add(new THREE.BoxGeometry(.082,.092,.022),darkSteel,[.468,-.742,-.992],[0,.06,.08]);
    for(let finger=0;finger<4;finger++)add(new THREE.CapsuleGeometry(.0145,.048,4,8),leather,[.458,-.684-finger*.034,-.987],[0,0,Math.PI/2]);
    add(new THREE.CapsuleGeometry(.017,.06,4,8),leather,[.392,-.733,-.992],[.18,.42,-.95]);
    add(new THREE.CapsuleGeometry(.02,.055,4,8),leather,[.405,-.792,-.985],[-.15,-.35,-.7]);
  }
  if(id==='ak'){
    add(new THREE.BoxGeometry(.19,.22,.58),darkSteel,[.42,-.39,-.79]);
    add(new THREE.BoxGeometry(.17,.16,.28),leather,[.42,-.43,-.37]);
    add(new THREE.BoxGeometry(.12,.3,.2),leather,[.42,-.57,-.67]);
    add(new THREE.BoxGeometry(.14,.34,.2),darkSteel,[.42,-.64,-.78]);
    add(new THREE.BoxGeometry(.11,.12,.38),leather,[.42,-.39,-1.04]);
    const barrel=add(new THREE.CylinderGeometry(.035,.045,.78,20),steel,[.42,-.31,-1.22],[Math.PI/2,0,0]);
    add(new THREE.CylinderGeometry(.052,.052,.12,20),darkSteel,[.42,-.31,-1.59],[Math.PI/2,0,0]);
    add(new THREE.CylinderGeometry(.058,.058,.08,20),steel,[.42,-.31,-1.66],[Math.PI/2,0,0]);
    add(new THREE.BoxGeometry(.16,.055,.3),black,[.42,-.25,-.99]);
    add(new THREE.BoxGeometry(.045,.1,.09),steel,[.42,-.18,-.94]);
    add(new THREE.BoxGeometry(.035,.09,.1),steel,[.42,-.18,-1.37]);
    for(let i=0;i<5;i++)add(new THREE.BoxGeometry(.2,.018,.035),darkSteel,[.42,-.27,-.63-i*.075]);
    for(const side of [-1,1])for(let i=0;i<3;i++)add(new THREE.CylinderGeometry(.012,.012,.018,10),steel,[.42+side*.096,-.39,-.58-i*.12],[0,0,Math.PI/2]);
  }else{
    const bladeMat=new THREE.MeshStandardMaterial({color:id==='demon'?'#b9a1d8':id==='solar'?'#d8c89c':'#aebcc8',metalness:id==='katana'?.74:.9,roughness:id==='katana'?.22:.14,emissive:id==='demon'?'#6d20b9':id==='solar'?'#9b641b':'#1a2b38',emissiveIntensity:id==='katana'?.25:.45});
    const shape=new THREE.Shape();shape.moveTo(-.035,0);shape.quadraticCurveTo(-.02,.35,-.014,.72);shape.quadraticCurveTo(.004,1.02,.055,1.2);shape.lineTo(.079,1.19);shape.quadraticCurveTo(.044,.68,.028,0);shape.closePath();
    const bladeGeo=new THREE.ExtrudeGeometry(shape,{depth:.014,bevelEnabled:true,bevelSegments:3,steps:1,bevelSize:.007,bevelThickness:.007});bladeGeo.computeVertexNormals();
    const blade=add(bladeGeo,bladeMat,[.43,-.55,-1.03],[0,0,-.1]);
    // A faint reflective hamon and a hard polished cutting edge. The old line
    // floated 3 cm in front of the blade; both now sit on the front bevel.
    const hamonPts=[];for(let i=0;i<=18;i++){const y=i/18*1.12;hamonPts.push(new THREE.Vector3(.02+Math.sin(i*.72)*.008,y,.022));}
    add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(hamonPts),48,.004,5,false),new THREE.MeshStandardMaterial({color:'#e8f4fb',metalness:.7,roughness:.2,emissive:'#7fb3d0',emissiveIntensity:.1}),[.43,-.55,-1.03],[0,0,-.1]);
    const edgePts=[];for(let i=0;i<=22;i++){const t=i/22;edgePts.push(new THREE.Vector3(.028+.05*t*t,t*1.16,.022));}
    add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(edgePts),52,.005,5,false),new THREE.MeshStandardMaterial({color:'#f2fbff',metalness:.92,roughness:.08,emissive:'#9ed8ff',emissiveIntensity:.3}),[.43,-.55,-1.03],[0,0,-.1]);
    add(new THREE.BoxGeometry(.17,.028,.078),id==='solar'?gold:darkSteel,[.43,-.548,-1.015]);
    add(new THREE.BoxGeometry(.19,.012,.086),id==='demon'?glow('#a64cff'):gold,[.43,-.563,-1.015]);
    add(new THREE.TorusGeometry(.072,.009,8,24),id==='demon'?glow('#a64cff'):gold,[.43,-.548,-1.015],[Math.PI/2,0,0]);
    add(new THREE.CylinderGeometry(.035,.04,.34,16),leather,[.43,-.72,-1.02]);
    for(let i=0;i<8;i++)add(new THREE.TorusGeometry(.039,.0075,6,16),id==='demon'?glow('#b879ff'):darkSteel,[.43,-.574-i*.038,-1.02],[Math.PI/2,0,0]);
    add(new THREE.CylinderGeometry(.046,.052,.035,12),darkSteel,[.43,-.9,-1.02]);
    if(id==='solar'){for(const side of [-1,1])add(new THREE.BoxGeometry(.035,1.05,.035),glow('#ffe7a0'),[.43+side*.075,.02,-1.01]);}
    if(id==='demon'){for(let i=0;i<9;i++){const shard=add(new THREE.DodecahedronGeometry(.045,1),glow('#9c4cff'),[.43+Math.sin(i*1.7)*.12,-.36+i*.105,-1.02]);shard.rotation.z=(i-4)*.07;}}
  }
  // Keep the katana at a believable PC first-person scale: shrink the model
  // around the camera origin, then push it back so it does not fill the view.
  vm.scale.setScalar(.46);
  vm.position.set(.15,-.19,-.7);
  vm.rotation.set(.03,0,.16);
  this.fpWeaponInner=vm;
 }
awardCore(type){const profiles=[{name:'暴君核心',attack:8,hp:10},{name:'幽影核心',speed:25,crit:10,critDmg:50,hp:25},{name:'兽王核心',attack:12,hp:15},{name:'统领核心',crit:8,critDmg:40,speed:10},{name:'深渊核心',attack:6,speed:10,critDmg:55,hp:18},{name:'骑士核心',attack:10,crit:12,hp:30}];const profile=profiles[THREE.MathUtils.clamp(Math.floor(Number(type)||0),0,5)];const core={name:profile.name,attack:profile.attack||0,speed:profile.speed||0,crit:profile.crit||0,critDmg:profile.critDmg||0,hp:profile.hp||0};this.coreInventory.push(core);this.saveCampaign();this.onCore?.(this.coreSlots,this.coreInventory);this.onToast?.('获得核心：'+core.name+'，请在 C 角色面板装备');}
equipCore(index){const core=this.coreInventory[index];if(this.cores.includes(core)){this.onToast?.('该核心已经装备');return;}const slot=this.coreSlots.findIndex(x=>!x);if(!core||slot<0){this.onToast?.('核心槽已满');return;}this.coreSlots[slot]=core;this.cores.push(core);this.applyCores();this.saveCampaign();this.onCore?.(this.coreSlots,this.coreInventory);this.updateUI();this.onToast?.('已装备：'+core.name);}
applyCores(){this.attackSpeedBonus=this.cores.reduce((a,c)=>a+c.speed/100,0)+this.shopSpeedBonus;this.critBonus=this.cores.reduce((a,c)=>a+c.crit/100,0)+this.shopCritBonus;this.critDamageBonus=this.cores.reduce((a,c)=>a+c.critDmg/100,0)+this.shopCritDmgBonus;this.maxHp=100+5*((this.level||1)-1)+this.cores.reduce((a,c)=>a+(Number(c.hp)||0),0)+this.shopHpBonus+(this.unlockedSkills?.includes('vital')?20:0);this.hp=Math.min(Number.isFinite(this.hp)?this.hp:this.maxHp,this.maxHp);this.baseAttack=Math.round((15+this.cores.reduce((a,c)=>a+(Number(c.attack)||0),0))*(this.attackMultiplier||1));}
spiderWeb(e){const start=e.model.root.position.clone().add(new THREE.Vector3(0,1.5,0)),target=this.player.root.position.clone().add(new THREE.Vector3(0,1,0)),dir=target.clone().sub(start).normalize(),web=new THREE.Group();this.scene.add(web);web.position.copy(start);for(let i=0;i<6;i++){const line=new THREE.Mesh(new THREE.CylinderGeometry(.025,.025,2.4,5),new THREE.MeshBasicMaterial({color:'#d6e7ec',transparent:true,opacity:.8}));line.rotation.z=i*Math.PI/6;web.add(line);}this.bullets.push({mesh:web,vel:dir.multiplyScalar(15),life:2.8,source:e,web:true,damage:16*(e.damageMultiplier||1)*(e.enraged?1.25:1)});this.onToast?.('黑蜘蛛吐出蛛网！');}
buyShopItem(id){const item=this.shopItems.find(x=>x.id===id);if(!item)return;if(this.gold<item.price){this.onToast?.('金币不足');return;}this.gold-=item.price;const v=item.tier,step=item.index%4;switch(item.kind){case'heal':this.hp=Math.min(this.maxHp,this.hp+Math.ceil(this.maxHp*(.18+v*.035)));if(step===2)this.poisonTime=0;break;case'melee':this.attackMultiplier*=1+.018*v;this.baseAttack=Math.round((15+this.cores.reduce((a,c)=>a+c.attack,0))*this.attackMultiplier);if(step===1)this.attackSpeedBonus+=.012*v;break;case'gun':this.attackMultiplier*=1+.012*v;this.baseAttack=Math.round((15+this.cores.reduce((a,c)=>a+c.attack,0))*this.attackMultiplier);this.critBonus+=.004*v;if(this.activeWeapon==='ak')this.attackSpeedBonus+=.01*v;break;case'defense':this.shopHpBonus+=4*v;this.maxHp+=4*v;this.hp=Math.min(this.maxHp,this.hp+4*v);if(step===3)this.moveBonus+=.004*v;break;case'tactical':if(step===0){this.buff='狂暴';this.buffTime=Math.max(this.buffTime,5+v);}else if(step===1){this.poisonTime=0;this.poisonImmune=20+v*5;}else if(step===2){this.hp=Math.min(this.maxHp,this.hp+Math.ceil(this.maxHp*.12));this.invuln=Math.max(this.invuln,1.2);}else{this.critBonus+=.003*v;this.critDamageBonus+=.008*v;}break;}localStorage.setItem('ns_gold',this.gold);this.shopPurchases=(this.shopPurchases||0)+1;localStorage.setItem('ns_shop_purchases',String(this.shopPurchases));this.saveCampaign();this.checkExpandedAchievements('shops',this.shopPurchases);this.onToast?.('购买成功：'+item.name);this.updateUI();}
spawnChest(position){if(this.chest?.group)this.scene.remove(this.chest.group);if(this.bossDrop?.group)this.scene.remove(this.bossDrop.group);const g=new THREE.Group();this.scene.add(g);g.position.set(position.x,0,position.z);const gold=mat('#e9b83e',.25,.8),dark=mat('#80551b',.35,.5);const body=new THREE.Mesh(new THREE.BoxGeometry(1.4,.85,.9),gold);body.position.y=.5;g.add(body);const lid=new THREE.Mesh(new THREE.BoxGeometry(1.48,.3,.96),dark);lid.position.y=1.05;g.add(lid);const glow=new THREE.PointLight('#ffca45',5,9);glow.position.y=1.5;g.add(glow);const ring=new THREE.Mesh(new THREE.TorusGeometry(1.05,.055,8,32),new THREE.MeshBasicMaterial({color:'#ffd85a',transparent:true,opacity:.85}));ring.rotation.x=Math.PI/2;ring.position.y=.06;g.add(ring);this.chest={group:g,opened:false,prompted:false};this.bossDrop=null;}
 spawnCoreDrop(type,position){if(this.bossDrop?.group)this.scene.remove(this.bossDrop.group);if(this.chest?.group)this.scene.remove(this.chest.group);const colors=['#ffca45','#65e7ff','#d8ff64','#ff9a3d','#ff3c76','#8ce9ff'],color=colors[type]||'#58e8ff',g=new THREE.Group();g.position.set(position.x,0,position.z);const orb=new THREE.Mesh(new THREE.IcosahedronGeometry(.58,1),new THREE.MeshStandardMaterial({color,emissive:color,emissiveIntensity:1.8,metalness:.35,roughness:.18}));orb.position.y=1.15;g.add(orb);const ring=new THREE.Mesh(new THREE.TorusGeometry(.85,.045,8,40),new THREE.MeshBasicMaterial({color,transparent:true,opacity:.9}));ring.rotation.x=Math.PI/2;ring.position.y=.08;g.add(ring);const light=new THREE.PointLight(color,4,8);light.position.y=1.2;g.add(light);this.scene.add(g);this.bossDrop={group:g,type,baseY:1.15};}
 pickupChest(){const p=this.player.root.position;if(this.chest&&!this.chest.opened&&p.distanceTo(this.chest.group.position)<=6){this.chest.opened=true;this.awardCore(0);this.onWeaponChest?.(true);this.paused=true;return;}if(this.bossDrop&&p.distanceTo(this.bossDrop.group.position)<=6){const type=this.bossDrop.type;this.scene.remove(this.bossDrop.group);this.bossDrop=null;this.awardCore(type);this.onToast?.('核心已收入背包！按 C 查看并装备');return;}this.onToast?.('靠近发光掉落物后按 E 拾取');}
updateDistricts(){
  if(!this.citySegments)this.citySegments=[{group:this.world.city,z:0}];
  if(this.nextCityEdge===undefined)this.nextCityEdge=-120;
  while(this.player.root.position.z<this.nextCityEdge+60){
   // Reuse a prebuilt city hierarchy. The meshes keep shared geometry and
   // materials, so recycling avoids a large burst of Object3D allocations.
   const g=this.citySegmentPool?.pop()||this.world.city.clone(true);
   g.position.set(0,0,this.nextCityEdge);
   g.visible=true;
   this.scene.add(g);
   this.citySegments.push({group:g,z:this.nextCityEdge});
   this.nextCityEdge-=120;
  }
  for(let i=this.citySegments.length-1;i>0;i--){
   const seg=this.citySegments[i];
   if(this.player.root.position.z<seg.z-160){
    this.scene.remove(seg.group);
    seg.group.visible=false;
    seg.group.position.set(0,0,0);
    this.citySegments.splice(i,1);
    if(this.citySegmentPool&&this.citySegmentPool.length<2)this.citySegmentPool.push(seg.group);
   }
  }
 }
releaseWave(){if(this.swordCharge<3){this.onToast?.('剑气蓄力 '+this.swordCharge+'/3');return;}this.swordCharge=0;const dir=new THREE.Vector3(0,0,-1).applyQuaternion(this.player.root.quaternion).normalize(),origin=this.player.root.position.clone().add(new THREE.Vector3(0,1.25,0)).addScaledVector(dir,1.2);const color=new THREE.Color(this.swordColor);
  const group=new THREE.Group();this.scene.add(group);group.position.copy(origin);group.quaternion.setFromUnitVectors(new THREE.Vector3(0,0,-1),dir);
  const flip=this.slashFlip=!this.slashFlip;
  const blade=new THREE.Mesh(new THREE.PlaneGeometry(2.5,2.5),slashWaveMaterial(this.swordColor,.86));blade.position.y=.22;blade.rotation.z=flip?-.18:.18;blade.scale.x=flip?-1:1;blade.userData.baseOpacity=.86;group.add(blade);
  const glow=new THREE.Mesh(new THREE.PlaneGeometry(2.9,2.9),slashWaveMaterial(this.swordColor,.18));glow.position.set(0,.22,.02);glow.rotation.z=blade.rotation.z;glow.scale.x=blade.scale.x;glow.userData.baseOpacity=.18;group.add(glow);
  this.waves.push({group,dir,life:1.0,hit:new Set(),speed:30,color:this.swordColor,spin:.24});this.onToast?.('三连斩蓄满！彩色剑气释放！');this.updateUI();
 }
 clearScreen(){if(this.swordCharge<3){this.onToast?.('清屏能量未满：先完成三次斩击');return;}this.swordCharge=0;for(const e of this.enemies){if(!e.dead)this.damageEnemy(e,9999);}this.hp=this.maxHp;this.burst(this.player.root.position,this.swordColor,36);this.onToast?.('奥义·万象归斩！全屏清除，生命回满');this.updateUI();}
 hitImpact(position,color){const center=position.clone().add(new THREE.Vector3(0,1.25,0));const ring=new THREE.Mesh(new THREE.TorusGeometry(.28,.035,6,20),new THREE.MeshBasicMaterial({color,transparent:true,opacity:.95,blending:THREE.AdditiveBlending,depthWrite:false}));ring.position.copy(center);ring.quaternion.setFromUnitVectors(new THREE.Vector3(0,0,1),new THREE.Vector3(.25,.55,1).normalize());this.scene.add(ring);this.particles.push({mesh:ring,vel:new THREE.Vector3(0,.8,0),life:.22});this.burst(center,color,10);}
  burst(position,color,count){for(let i=0;i<count;i++){const m=new THREE.Mesh(new THREE.SphereGeometry(.035+Math.random()*.055,6,6),new THREE.MeshBasicMaterial({color,transparent:true}));m.position.copy(position);this.scene.add(m);this.particles.push({mesh:m,vel:new THREE.Vector3((Math.random()-.5)*12,Math.random()*9,(Math.random()-.5)*12),life:.8});}}
 // White-hot impact flash on the actual rig materials. This reads much more
 // strongly than a floating spark alone, especially against the dark street.
 flashEnemy(e,color,killed=false){
  if(!e?.model?.root)return;
  e.flashMats??=collectEmissiveMaterials(e.model.root);
  if(!e.flashMats.length)return;
  e.flashTime=killed?.42:.12;
  e.flashTint??=new THREE.Color();
  e.flashTint.set(color||'#d7f6ff');
  for(const entry of e.flashMats){
   entry.material.emissive.copy(entry.base).lerp(e.flashTint,killed?.72:.5);
   entry.material.emissiveIntensity=Math.max(entry.intensity,killed?1.35:.9);
  }
 }
 // Cyberpunk death beat: an expanding ground ring, a burst of bright shards
 // and a fading energy tint on the falling body. The corpse still plays its
 // physical collapse underneath, so the effect sells impact instead of hiding it.
 deathDissolve(e){
  const root=e.model.root,origin=root.position.clone();
  const accent=e.model.look?.accent||(e.elite?'#ffc45e':'#58f3ff');
  e.deathMats=e.flashMats||collectEmissiveMaterials(root);
  e.deathTint??=new THREE.Color();
  e.deathTint.set(accent);
  const ring=new THREE.Mesh(new THREE.TorusGeometry(.62,.045,6,32),new THREE.MeshBasicMaterial({color:accent,transparent:true,opacity:.92,blending:THREE.AdditiveBlending,depthWrite:false}));
  ring.rotation.x=Math.PI/2;ring.position.set(origin.x,.1,origin.z);this.scene.add(ring);
  this.particles.push({mesh:ring,vel:new THREE.Vector3(),life:.55,maxLife:.55,expand:7.5,fade:true,baseOpacity:.92,gravity:0});
  for(let i=0;i<20;i++){
   const life=.5+Math.random()*.35;
   const shard=new THREE.Mesh(new THREE.TetrahedronGeometry(.03+Math.random()*.045),new THREE.MeshBasicMaterial({color:i%4===0?'#eaffff':accent,transparent:true,opacity:.95,blending:THREE.AdditiveBlending,depthWrite:false}));
   shard.position.set(origin.x+(Math.random()-.5)*.55,origin.y+.35+Math.random()*1.35,origin.z+(Math.random()-.5)*.55);
   this.scene.add(shard);
   this.particles.push({mesh:shard,vel:new THREE.Vector3((Math.random()-.5)*4.2,1.4+Math.random()*3.4,(Math.random()-.5)*4.2),life,maxLife:life,gravity:4.5,spin:new THREE.Vector3((Math.random()-.5)*16,(Math.random()-.5)*16,(Math.random()-.5)*16),fade:true,baseOpacity:.95});
  }
 }
 // Boss phase change gets a proper cinematic beat: camera punch, a bright
 // ground ring and an expanding energy shell around the body.
 bossPhaseBurst(e){
  const p=e.model.root.position.clone(),color=e.bossType===0?'#ff5566':e.bossType===2?'#9bd8ff':'#b87aff';
  const ring=new THREE.Mesh(new THREE.TorusGeometry(.85,.06,8,40),new THREE.MeshBasicMaterial({color,transparent:true,opacity:.9,blending:THREE.AdditiveBlending,depthWrite:false}));
  ring.rotation.x=Math.PI/2;ring.position.set(p.x,.12,p.z);this.scene.add(ring);
  this.particles.push({mesh:ring,vel:new THREE.Vector3(),life:.7,maxLife:.7,expand:7.5,fade:true,baseOpacity:.9,gravity:0});
  const shell=new THREE.Mesh(new THREE.CylinderGeometry(.95,1.15,3.4,28,1,true),new THREE.MeshBasicMaterial({color,transparent:true,opacity:.3,blending:THREE.AdditiveBlending,depthWrite:false,side:THREE.DoubleSide}));
  shell.position.set(p.x,1.7,p.z);this.scene.add(shell);
  this.particles.push({mesh:shell,vel:new THREE.Vector3(0,.4,0),life:.55,maxLife:.55,expand:1.9,fade:true,baseOpacity:.3,gravity:0});
  this.burst(p.clone().add(new THREE.Vector3(0,1.4,0)),color,26);
 }
 damageEnemy(e,damage){this.audio.play('hit');const impactColor=this.activeWeapon==='solar'?'#ffd45c':this.activeWeapon==='demon'?'#b86cff':this.activeWeapon==='ak'?'#ffb347':this.swordColor;this.hitImpact(e.model.root.position,impactColor);if(e.boss&&e.weakpointOpen)damage*=1.5;const crit=Math.random()<.1+(this.critBonus||0)+(this.skillCritBonus||0);damage=Math.round(damage*(crit?2+(this.critDamageBonus||0):1)*(1+(this.skillAttackBonus||0)));e.hp=Math.max(0,e.hp-damage);setHealthDisplay(e.model,e.hp,e.maxHp,e.elite?1.28:.94);const killed=e.hp<=0;this.feel?.enemyHit(e.model.root.position,damage,crit,killed);this.flashEnemy(e,impactColor,killed);if(crit)this.audio.play('crit');if(e.boss)this.onBoss?.({hp:Math.max(0,e.hp),maxHp:e.maxHp,show:e.hp>0,phase:e.enraged?2:1,weakpoint:!!e.weakpointOpen});if(e.hp<=0&&!e.dead){e.dead=true;e.deathTime=.85;this.deathDissolve(e);this.audio.play('kill');if(e.model.mixer)e.model.mixer.stopAllAction();if(e.boss){this.unlockAchievement('boss_'+(e.bossType||0),'Boss终结者','击败一名区域Boss',60);this.bossActive=false;this.onBoss?.({hp:0,maxHp:e.maxHp,show:false});const forward=new THREE.Vector3(-Math.sin(this.cameraYaw),0,-Math.cos(this.cameraYaw));const drop=this.player.root.position.clone().addScaledVector(forward,2.4);if((e.bossType||0)===0){this.spawnChest(drop);this.onToast?.('赛博暴君黄金宝箱已掉落！靠近后按 E 开启');}else{this.spawnCoreDrop(e.bossType||0,drop);this.onToast?.(['赛博暴君宝箱','幽影女王核心','变异巨兽核心','机甲统领核心','深渊魔王核心','死亡骑士核心'][e.bossType]+' 已掉落！靠近后按 E 拾取');}}this.xp+=20;let levelsGained=0;while(this.xp>=100){this.xp-=100;this.level++;this.maxHp+=5;this.hp=Math.min(this.maxHp,this.hp+10);this.attackMultiplier*=1.02;this.skillPoints=(this.skillPoints||0)+1;this.baseAttack=Math.round((15+this.cores.reduce((a,c)=>a+c.attack,0))*this.attackMultiplier);levelsGained++;}localStorage.setItem('ns_level',String(this.level));localStorage.setItem('ns_xp',String(this.xp));if(levelsGained)this.onToast?.('等级提升至 LV.'+String(this.level).padStart(2,'0')+' · 生命上限 +5 · 攻击 +2%');this.kills++;localStorage.setItem('ns_kills',this.kills);this.trackQuest('kills',1,false);this.markBestiarySeen(e,false);this.checkAchievements();this.checkExpandedAchievements('kills',this.kills);if(e.elite){this.eliteKills=(this.eliteKills||0)+1;localStorage.setItem('ns_elite_kills',this.eliteKills);this.checkExpandedAchievements('elites',this.eliteKills);}if(e.boss){this.trackQuest('bosses',1,false);this.bossKills=(this.bossKills||0)+1;localStorage.setItem('ns_boss_kills',this.bossKills);this.checkExpandedAchievements('bosses',this.bossKills);}this.rollBuff();this.saveCampaign();this.burst(e.model.root.position,this.swordColor,8);}}
 markBestiarySeen(e,persist=true){const id=e.boss?['cyber-tyrant','ghost-queen','mutated-beast','mech-commander','abyss-demon','death-knight'][e.bossType||0]:e.elite?'elite':e.ranged?'shooter':'street';if(!this.bestiarySeen.includes(id)){this.bestiarySeen.push(id);if(persist)this.saveCampaign();}}
 getAchievementCatalog(){
  const tracks=[
   ['kills','街头清剿','累计击败敌人',i=>i*10,50],
   ['districts','街区征服','推进至街区',i=>i,50],
   ['bosses','巨兽猎手','累计击败Boss',i=>i,50],
   ['shops','军需采购','累计购买商品',i=>i,50],
   ['attacks','刀锋修行','累计发动攻击',i=>i*50,50],
   ['elites','精英终结','累计击败精英敌人',i=>i*2,50]
  ];
  return tracks.flatMap(([type,title,desc,threshold,count])=>Array.from({length:count},(_,n)=>({id:'expanded_'+type+'_'+(n+1),type,title:title+' · '+String(n+1).padStart(2,'0'),desc:desc+' '+threshold(n+1)+' 次',threshold:threshold(n+1),reward:10+Math.floor(n/10)*5})));
 }
 checkExpandedAchievements(type,value){
  for(const a of this.getAchievementCatalog())if(a.type===type&&value>=a.threshold&&!this.achievementRecords.some(r=>r.id===a.id))this.unlockAchievement(a.id,a.title,a.desc,a.reward);
 }
 checkAchievements(){const milestones=[10,25,50,100,250,500,1000,...Array.from({length:Math.max(0,Math.floor((this.kills-1000)/500))},(_,i)=>1500+i*500)];for(const n of milestones){if(this.kills>=n&&!this.achievements.includes(n)){this.achievements.push(n);const reward=n>=500?100:n>=100?35:n>=50?20:10;this.gold+=reward;localStorage.setItem('ns_gold',this.gold);this.onToast?.('成就解锁：击败 '+n+' 名敌人！+'+reward+' 金币');this.onAchievement?.(n);}}if(this.kills>=25)this.unlockAchievement('first_blood_25','街头清道夫','累计击败25名敌人',20);if(this.kills>=500)this.unlockAchievement('veteran_500','百战老兵','累计击败500名敌人',100);localStorage.setItem('ns_achievements',JSON.stringify(this.achievements));}
 unlockAchievement(id,title,desc,reward){if(this.achievementRecords.some(x=>x.id===id))return;const record={id,title,desc,reward,unlockedAt:Date.now()};this.achievementRecords.push(record);this.gold+=reward;localStorage.setItem('ns_gold',this.gold);localStorage.setItem('ns_achievement_records',JSON.stringify(this.achievementRecords));this.onToast?.('新成就：'+title+' · +'+reward+' 金币');this.onAchievement?.(id);}
 rollBuff(){const b=[['无敌',8],['霸体',9],['狂暴',10],['斯安威斯坦',6]][Math.floor(Math.random()*4)];this.buff=b[0];this.buffTime=b[1];}
 buySword(id){const s=SWORDS.find(x=>x.id===id);if(!s)return;if(this.swordId===id){this.onToast?.('已装备这把太刀');return;}if(this.ownedSwords.includes(id)){this.equipSword(id);this.onToast?.('已切换：'+s.name+'太刀');return;}if(this.gold<10){this.onToast?.('金币不足：需要 10 金币');return;}this.gold-=10;this.ownedSwords.push(id);localStorage.setItem('ns_gold',this.gold);localStorage.setItem('ns_owned_swords',JSON.stringify(this.ownedSwords));this.equipSword(id);this.onToast?.('购买并装备：'+s.name+'太刀');this.saveCampaign();this.updateUI();}
 equipSword(id){const s=SWORDS.find(x=>x.id===id);if(!s)return;this.swordId=id;this.swordColor=s.color;this.player.sword.traverse(o=>{if(o.isMesh&&o.geometry.type==='BoxGeometry'&&o.geometry.parameters.height===.78){o.material.emissive.set(s.color);}});localStorage.setItem('ns_sword',id);this.updateUI();}
 updateUI(){const level=Number.isFinite(this.level)&&this.level>0?Math.floor(this.level):1;this.level=THREE.MathUtils.clamp(level,1,9999);if(!Number.isFinite(this.maxHp)||this.maxHp<=0)this.maxHp=100+5*(this.level-1);if(!Number.isFinite(this.hp))this.hp=this.maxHp;this.hp=THREE.MathUtils.clamp(this.hp,0,this.maxHp);if(!Number.isFinite(this.xp))this.xp=0;this.xp=THREE.MathUtils.clamp(Math.floor(this.xp),0,99);const attack=this.activeWeapon==='katana'?Math.round(30*(Number.isFinite(this.attackMultiplier)?this.attackMultiplier:1)*(1+(Number(this.skillAttackBonus)||0))):Math.round((Number(this.baseAttack)||15)*(1+(Number(this.skillAttackBonus)||0)));const attackSpeed=Number.isFinite(1+(this.attackSpeedBonus||0))?(1+(this.attackSpeedBonus||0))*(this.poisonTime>0?.5:1):1;this.onUpdate?.({hp:this.hp,maxHp:this.maxHp,poison:Number(this.poisonTime)||0,cores:this.coreSlots,attack:Number.isFinite(attack)?attack:15,attackSpeed:Number.isFinite(attackSpeed)?attackSpeed:1,crit:10+(Number(this.critBonus)||0)*100+(Number(this.skillCritBonus)||0)*100,critDamage:200+(Number(this.critDamageBonus)||0)*100,xp:this.xp,enemies:this.enemies.filter(e=>!e.dead).length,buff:this.buff,buffTime:Number(this.buffTime)||0,charge:this.swordCharge,gold:this.gold,kills:this.kills,level:this.level,swordId:this.swordId,weapon:this.activeWeapon,owned:this.weaponOwned,district:this.districtProgress});}
 dodge(){if(this.paused||this.dodgeTime>0)return;this.audio.play('dodge');this.dodgeTime=.42;this.invuln=this.unlockedSkills?.includes('dodge')?.7:.5;this.dodgeDir.set(0,0,-1).applyQuaternion(this.player.root.quaternion).normalize();}
 update(dt){
  const finite=n=>Number.isFinite(n);
  if(!finite(dt)||dt<0)dt=1/60;dt=Math.min(dt,.04);
  const p=this.player.root;
  if(!finite(this.cameraYaw)){hulkDiagnosticCode('PLAYER_CAMERA_YAW_INVALID',{value:this.cameraYaw});this.cameraYaw=0;}
  if(!this.mobile||!finite(this.mobile.x)||!finite(this.mobile.y)){hulkDiagnosticCode('PLAYER_MOBILE_INPUT_INVALID',{x:this.mobile?.x,y:this.mobile?.y});this.mobile={x:0,y:0};}
  else{this.mobile.x=THREE.MathUtils.clamp(this.mobile.x,-1,1);this.mobile.y=THREE.MathUtils.clamp(this.mobile.y,-1,1);}
  if(!finite(p.position.x)||!finite(p.position.y)||!finite(p.position.z)){hulkDiagnosticCode('PLAYER_POSITION_RECOVERED',{position:p.position.toArray()});p.position.set(0,0,5);}
  this.attackTime=Math.max(0,this.attackTime-dt);this.iaidoTime=Math.max(0,this.iaidoTime-dt);this.dodgeTime=Math.max(0,this.dodgeTime-dt);this.invuln=Math.max(0,this.invuln-dt);this.parryWindow=Math.max(0,this.parryWindow-dt);this.comboWindow=Math.max(0,this.comboWindow-dt);this.buffTime=Math.max(0,this.buffTime-dt);if(!this.buffTime)this.buff=null;
  this.timeStop=Math.max(0,this.timeStop-dt);const worldDt=dt*(this.buff==='斯安威斯坦'?.2:1),forward=(this.keys.KeyW||this.keys.ArrowUp?1:0)-(this.keys.KeyS||this.keys.ArrowDown?1:0)+this.mobile.y,side=(this.keys.KeyD||this.keys.ArrowRight?1:0)-(this.keys.KeyA||this.keys.ArrowLeft?1:0)+this.mobile.x;const sy=Math.sin(this.cameraYaw),cy=Math.cos(this.cameraYaw),cameraForward=new THREE.Vector3(-sy,0,-cy),cameraRight=new THREE.Vector3(cy,0,-sy),move=cameraRight.multiplyScalar(side).addScaledVector(cameraForward,forward);if(move.lengthSq()>1)move.normalize();const speed=(this.buff==='狂暴'?7.4:5.2)*(this.keys.ControlLeft||this.keys.ControlRight?1.45:1)*(this.poisonTime>0?.5:1)*(1+(this.moveBonus||0)+(this.skillMoveBonus||0));
  this.poisonTime=Math.max(0,this.poisonTime-dt);this.poisonImmune=Math.max(0,(this.poisonImmune||0)-dt);if(this.player.hpFill)this.player.hpFill.scale.x=1.16*Math.max(0,this.hp/this.maxHp);this.world.environment?.update(dt,p.position);this.world.update?.(dt);this.updateDistricts();if(this.chest&&!this.chest.opened&&p.position.distanceTo(this.chest.group.position)<6&&!this.chest.prompted){this.chest.prompted=true;this.onToast?.('黄金宝箱就在附近：按 E 开启武器奖励');}if(this.bossDrop){this.bossDrop.group.rotation.y+=dt*.8;this.bossDrop.group.position.y=.12+Math.sin(performance.now()*.0025)*.12;this.bossDrop.group.children[0].position.y=1.15+Math.sin(performance.now()*.003)*.2;if(p.position.distanceTo(this.bossDrop.group.position)<6&&!this.bossDrop.prompted){this.bossDrop.prompted=true;this.onToast?.('BOSS 核心就在附近：按 E 拾取');}}if(this.dodgeTime>0)this.moveActor(p,this.dodgeDir.clone().multiplyScalar(10*dt),.42);if(move.lengthSq()>.01)this.moveActor(p,move.clone().multiplyScalar(speed*dt),.42);p.position.x=THREE.MathUtils.clamp(p.position.x,-48,48);p.position.z=Math.min(p.position.z,48);p.rotation.y=this.cameraYaw;this.updateEnemyIndicators();this.updateMinimap();
  const walking=move.lengthSq()>.01;this.player.anim+=dt*(walking?11:3);const attackProgress=this.attackTime>0?THREE.MathUtils.clamp(1-this.attackTime/(this.attackDuration||.42),0,1):0;const swing=this.attackTime>0?Math.sin(attackProgress*Math.PI):this.iaidoTime>0?1:0;if(this.fpWeapon){const comboDir=this.combo===2?1:-1;this.fpWeapon.rotation.z=this.attackTime>0?-.9*swing*comboDir:this.iaidoTime>0?-1.5:0;this.fpWeapon.rotation.x=this.attackTime>0?-.3*swing:0;this.fpWeapon.rotation.y=this.attackTime>0?.22*swing*comboDir:0;this.fpWeapon.position.set(this.attackTime>0?.03*swing*comboDir:Math.sin(this.player.anim*.5)*(walking?.006:0),Math.sin(this.player.anim)*(walking?.008:.002),this.attackTime>0?-.1*swing:0);}this.player.armR.rotation.x=-swing*1.8;this.player.armL.rotation.x=this.block?-.95:0;this.player.armR.rotation.z=-.15-swing*.45;this.player.armL.rotation.z=.15;this.player.sword.rotation.z=this.block?-.9:(this.attackTime>0?-1.15*swing:this.iaidoTime>0?-2.2:0);if(this.weaponVisual)this.weaponVisual.rotation.z=this.attackTime>0?-1.15*swing:this.iaidoTime>0?-2.2:0;this.player.legL.rotation.x=Math.sin(this.player.anim)*.5*(walking?1:0);this.player.legR.rotation.x=-Math.sin(this.player.anim)*.5*(walking?1:0);
  if(this.player.cloak){const a=this.player.cloak.geo.attributes.position,base=this.player.cloak.base,t=performance.now()*.001;for(let i=0;i<a.count;i++){const x=base[i*3],y=base[i*3+1],n=(1-y/1.38)/2,wave=Math.sin(t*3.2+x*3.5+n*4)*(.025+n*.11)+Math.sin(t*1.8+x*5)*.018;a.setXYZ(i,x,y+Math.sin(t*2.5+x*2)*n*.025,wave+n*.08);}a.needsUpdate=true;this.player.cloak.geo.computeVertexNormals();this.player.cloak.cloak.rotation.z=Math.sin(t*1.8)*.035+(walking?Math.sin(t*11)*.04:0);}
  if(this.timeStop<=0)for(const e of this.enemies)this.updateEnemy(e,worldDt);this.updateBullets(worldDt);this.updateWaves(dt);this.updateParticles(dt);
  const behind=new THREE.Vector3(Math.sin(this.cameraYaw),0,Math.cos(this.cameraYaw)),targetPos=p.position.clone().add(new THREE.Vector3(0,2.3,0)).addScaledVector(behind,this.cameraDistance);targetPos.y+=this.cameraPitch*8;this.camera.position.lerp(targetPos,1-Math.exp(-dt*5));this.camera.position.set(p.position.x,p.position.y+1.62,p.position.z);this.camera.rotation.order='YXZ';this.camera.rotation.y=this.cameraYaw;this.camera.rotation.x=this.cameraPitch;
  if(performance.now()-this.lastUpdate>100){this.updateUI();this.lastUpdate=performance.now();}if(Date.now()-(this.lastSaveAt||0)>15000){this.saveCampaign();this.lastSaveAt=Date.now();}
  if(this.encounterActive&&this.enemies.length>0&&this.enemies.every(e=>e.dead)){this.encounterActive=false;this.encounterCleared=true;this.exitTargetZ=p.position.z-18;this.showAdvanceArrow(p.position.z-1.35);this.onAdvance?.({show:true,district:this.districtNumber});this.onToast?.('街区已清理！沿七彩箭头方向前进');}
  if(this.encounterCleared&&this.advanceArrow){this.advanceArrow.position.x=p.position.x;this.advanceArrow.position.z=p.position.z-1.35;const pulse=.82+Math.sin(performance.now()*.006)*.13;this.advanceArrow.scale.set(pulse,1,pulse);}
  if(this.encounterCleared&&this.exitTargetZ!==undefined&&p.position.z<=this.exitTargetZ&&!this.chest&&!this.bossDrop){this.exitTargetZ=undefined;this.advanceDistrict();}
  if(this.hp<=0&&!this.gameOver){this.hp=0;this.saveCampaign();this.gameOver=true;this.paused=true;document.exitPointerLock?.();document.querySelector('#pauseOverlay').classList.add('hidden');document.querySelector('#gameOverOverlay').classList.remove('hidden');}
 }
initMinimap(){
  this.minimapCanvas=document.querySelector('#miniMap');this.minimapContext=this.minimapCanvas?.getContext('2d')||null;this.lastMinimapUpdate=0;
 }
 updateMinimap(){
  if(!this.minimapContext||performance.now()-this.lastMinimapUpdate<120)return;this.lastMinimapUpdate=performance.now();
  const ctx=this.minimapContext,size=this.minimapCanvas.width,center=size/2,scale=3.05,range=center/scale,p=this.player.root.position;
  ctx.clearRect(0,0,size,size);ctx.fillStyle='rgba(5,13,21,.88)';ctx.fillRect(0,0,size,size);
  ctx.save();ctx.beginPath();ctx.arc(center,center,center-2,0,Math.PI*2);ctx.clip();
  ctx.strokeStyle='rgba(70,125,145,.18)';ctx.lineWidth=1;
  for(let i=-range;i<=range;i+=10){const v=center+i*scale;ctx.beginPath();ctx.moveTo(v,0);ctx.lineTo(v,size);ctx.stroke();ctx.beginPath();ctx.moveTo(0,v);ctx.lineTo(size,v);ctx.stroke();}
  ctx.fillStyle='rgba(112,139,145,.32)';
  for(const seg of this.citySegments||[{z:0}])for(const c of this.world.buildingColliders||[]){
   if(c.type==='circle'){const x=center+(c.x-p.x)*scale,y=center+(c.z+(seg.z||0)-p.z)*scale;if(Math.abs(x-center)<center+10&&Math.abs(y-center)<center+10){ctx.beginPath();ctx.arc(x,y,c.r*scale,0,Math.PI*2);ctx.fill();}}
   else{const x=center+(c.minX-p.x)*scale,y=center+(c.minZ+(seg.z||0)-p.z)*scale,w=(c.maxX-c.minX)*scale,h=(c.maxZ-c.minZ)*scale;if(x<size&&y<size&&x+w>0&&y+h>0)ctx.fillRect(x,y,w,h);}
  }
  for(const enemy of this.enemies){if(enemy.dead||!enemy.model?.root)continue;const dx=enemy.model.root.position.x-p.x,dz=enemy.model.root.position.z-p.z;if(Math.abs(dx)>range||Math.abs(dz)>range)continue;const x=center+dx*scale,y=center+dz*scale;ctx.beginPath();ctx.fillStyle=enemy.boss?'#ff405d':enemy.elite?'#ffb34d':enemy.ranged?'#c38aff':'#52eaff';ctx.arc(x,y,enemy.boss?5.5:enemy.elite?4:2.7,0,Math.PI*2);ctx.fill();if(enemy.boss){ctx.strokeStyle='rgba(255,64,93,.75)';ctx.lineWidth=1.5;ctx.beginPath();ctx.arc(x,y,9,0,Math.PI*2);ctx.stroke();}}
  ctx.translate(center,center);ctx.rotate(-Math.PI/2-this.cameraYaw);ctx.fillStyle='#eaffff';ctx.strokeStyle='#28e6ff';ctx.lineWidth=1.5;ctx.beginPath();ctx.moveTo(0,-8);ctx.lineTo(6,7);ctx.lineTo(0,4);ctx.lineTo(-6,7);ctx.closePath();ctx.fill();ctx.stroke();ctx.restore();
  ctx.strokeStyle='rgba(111,222,239,.6)';ctx.lineWidth=2;ctx.beginPath();ctx.arc(center,center,center-1,0,Math.PI*2);ctx.stroke();
 }
 initEnemyIndicators(){
  const hud=document.querySelector('#hud');
  if(!hud)return;
  this.enemyIndicatorLayer=document.createElement('div');
  this.enemyIndicatorLayer.id='enemyDirectionIndicators';
  this.enemyIndicatorLayer.setAttribute('aria-hidden','true');
  hud.appendChild(this.enemyIndicatorLayer);
  this.enemyIndicatorNodes=[];
 }
 updateEnemyIndicators(){
  if(!this.enemyIndicatorLayer)return;
  const now=performance.now();
  if(now-(this.lastIndicatorUpdate||0)<90)return;
  this.lastIndicatorUpdate=now;
  const p=this.player.root.position;
  const active=this.enemies.filter(e=>!e.dead&&e.model?.root?.visible!==false)
    .map(e=>({enemy:e,dx:e.model.root.position.x-p.x,dz:e.model.root.position.z-p.z,
      distance:p.distanceTo(e.model.root.position)}))
    .sort((a,b)=>a.distance-b.distance).slice(0,12);
  while(this.enemyIndicatorNodes.length<active.length){
    const node=document.createElement('div');
    node.className='enemy-direction-arrow';
    this.enemyIndicatorLayer.appendChild(node);
    this.enemyIndicatorNodes.push(node);
  }
  for(let i=0;i<this.enemyIndicatorNodes.length;i++){
    const node=this.enemyIndicatorNodes[i],item=active[i];
    if(!item){node.hidden=true;continue;}
    node.hidden=false;
    const worldAngle=Math.atan2(item.dx,-item.dz);
    const relative=Math.atan2(Math.sin(worldAngle-this.cameraYaw),Math.cos(worldAngle-this.cameraYaw));
    const radius=66+(i%3)*5;
    node.style.transform='translate(-50%,-50%) rotate('+relative+'rad) translateY(-'+radius+'px)';
    node.classList.toggle('boss',!!item.enemy.boss);
    node.title=item.enemy.boss?'BOSS':'敌人';
  }
 }
  updateEnemy(e,dt){if(e.flashTime>0){e.flashTime=Math.max(0,e.flashTime-dt);if(e.flashTime<=0&&e.flashMats&&!e.dead)for(const entry of e.flashMats){entry.material.emissive.copy(entry.base);entry.material.emissiveIntensity=entry.intensity;}}if(e.boss&&e.bossType===0){
   const root=e.model?.root,playerRoot=this.player?.root,finiteVec=v=>!!v&&Number.isFinite(v.x)&&Number.isFinite(v.y)&&Number.isFinite(v.z);
   if(root&&playerRoot){
    root.updateWorldMatrix(true,false);
    const worldPos=root.getWorldPosition(new THREE.Vector3());
    if(!finiteVec(root.position)||!finiteVec(worldPos)||!finiteVec(playerRoot.position)){
     hulkDiagnosticCode('HULK_INVALID_RUNTIME_POSITION',{localPosition:root.position.toArray(),worldPosition:worldPos.toArray(),playerPosition:playerRoot.position.toArray(),dt,district:this.districtNumber});
     if(!finiteVec(playerRoot.position))playerRoot.position.set(0,0,5);
     root.position.set(playerRoot.position.x,0,playerRoot.position.z-9);
     root.rotation.set(0,0,0);root.scale.setScalar(.82);root.visible=true;
     hulkDiagnosticCode('HULK_POSITION_RECOVERED',{position:root.position.toArray(),playerPosition:playerRoot.position.toArray()});
    }
   }
   const now=performance.now();e.hulkWatchStart??=now;if(now-e.hulkWatchStart<20000&&now-(e.hulkWatchAt||0)>=500){e.hulkWatchAt=now;const p=this.player.root.position,world=root?.getWorldPosition(new THREE.Vector3())||new THREE.Vector3(NaN,NaN,NaN),state={elapsedMs:Math.round(now-e.hulkWatchStart),hp:e.hp,maxHp:e.maxHp,dead:!!e.dead,inEnemies:this.enemies.includes(e),rootVisible:root?.visible,parent:root?.parent?.type||null,sceneAttached:root?.parent===this.scene,position:{x:+world.x.toFixed(2),y:+world.y.toFixed(2),z:+world.z.toFixed(2)},distance:+world.distanceTo(p).toFixed(2),meshVisible:0,meshTotal:0};root?.traverse(o=>{if(o.isMesh){state.meshTotal++;if(o.visible)state.meshVisible++;}});hulkDiagnosticCode('HULK_RUNTIME_STATE',state);if(e.dead)hulkDiagnosticCode('HULK_BOSS_MARKED_DEAD',state);if(!root?.parent)hulkDiagnosticCode('HULK_RUNTIME_DETACHED',state);if(root&&!root.visible)hulkDiagnosticCode('HULK_RUNTIME_HIDDEN',state);}}if(e.dead){if(e.boss&&e.bossType===0)hulkDiagnosticCode('HULK_DEATH_ANIMATION',{hp:e.hp,deathTime:e.deathTime,position:e.model.root.position.toArray()});const rig=e.model;e.deathTime=Math.max(0,(e.deathTime??.85)-dt);if(rig.bones){if(rig.bones.upperarmR)rig.bones.upperarmR.rotation.z-=dt*1.5;if(rig.bones.upperarmL)rig.bones.upperarmL.rotation.z+=dt*1.5;if(rig.bones.lowerarmR)rig.bones.lowerarmR.rotation.x-=dt*.8;}rig.root.rotation.z=THREE.MathUtils.damp(rig.root.rotation.z,.95,4,dt);rig.root.position.y=Math.max(-.45,rig.root.position.y-dt*.55);if(e.deathMats&&e.deathTint&&e.deathTime>0){const k=e.deathTime/.85;for(const entry of e.deathMats){entry.material.emissive.copy(entry.base).lerp(e.deathTint,k*.7);entry.material.emissiveIntensity=Math.max(entry.intensity,.7+1.4*k);}}else if(e.deathTime<=0){e.deathMats=null;}if(e.deathTime<=0)rig.root.visible=false;return;}const m=e.model.root,p=this.player.root;
   if(e.boss&&e.bossType===0&&(!Number.isFinite(m.position.x)||!Number.isFinite(m.position.y)||!Number.isFinite(m.position.z)||!Number.isFinite(p.position.x)||!Number.isFinite(p.position.y)||!Number.isFinite(p.position.z))){m.position.set(Number.isFinite(p.position.x)?p.position.x:0,0,(Number.isFinite(p.position.z)?p.position.z:5)-9);p.position.set(Number.isFinite(p.position.x)?p.position.x:0,0,Number.isFinite(p.position.z)?p.position.z:5);}
   const delta=p.position.clone().sub(m.position),dist=delta.length(),rig=e.model,phase=performance.now()*.001+(Number(e.seed)||0)*.73;
   if(e.boss&&e.bossType===0&&(!Number.isFinite(dist)||!Number.isFinite(delta.x)||!Number.isFinite(delta.z))){hulkDiagnosticCode('HULK_INVALID_BOSS_VECTOR',{player:p.position.toArray(),boss:m.position.toArray(),delta:delta.toArray(),dist,dt});m.position.set(p.position.x,0,p.position.z-9);return;}if(e.boss&&e.bossType===0){if(rig.root.parent!==this.scene)this.scene.add(rig.root);rig.root.visible=true;}if(rig.mixer){
    // Restore the last sampled pose, including tracks skipped by the mixer's change detector.
    for(const {bone,pose} of rig.poseEntries)bone.quaternion.copy(pose.sampled||pose.quaternion);
    const desired=dist>1.7?(dist>8?'run':'brisk walk'):'idle';
    const next=rig.actions?.[desired]||rig.actions?.idle;
    if(next&&next!==rig.activeAction){
     rig.activeAction?.fadeOut(.22);next.reset().fadeIn(.22).play();
     if(desired!=='idle')next.time=Math.min(.08,next.getClip().duration*.08);
     rig.activeAction=next;
    }
    if(next&&next===rig.actions?.idle){
     next.paused=false;next.timeScale=0;
     next.time=0;
    }else if(next){next.paused=false;next.timeScale=desired==='run'?1.38:1;}
    rig.mixer.update(dt);
    for(const {bone,pose} of rig.poseEntries)(pose.sampled??=new THREE.Quaternion()).copy(bone.quaternion);
   }e.swingTime=Math.max(0,(e.swingTime||0)-dt);if(rig.bones){
    const swing=e.swingTime>0?Math.sin((.36-e.swingTime)/.36*Math.PI):0;
    const breath=Math.sin(phase*1.35)*.025;
    const rest=rig.boneRestPose||{};
    const base=(key,axis)=>rest[key]?.rotation[axis]||0;
    if(rig.bones.upperarmR){
     rig.bones.upperarmR.rotation.x+= (e.ranged?-.72:-swing*1.48)+breath;
     const target=base('upperarmR','z')+(dist>1.7?-.18:-.25);
     rig.bones.upperarmR.rotation.z=THREE.MathUtils.damp(rig.bones.upperarmR.rotation.z,target,8,dt);
    }
    if(rig.bones.upperarmL){
     const target=base('upperarmL','z')+(dist>1.7?.18:.25);
     rig.bones.upperarmL.rotation.z=THREE.MathUtils.damp(rig.bones.upperarmL.rotation.z,target,8,dt);
     rig.bones.upperarmL.rotation.x+=(e.ranged?-.66:swing*.22)+breath*.7;
    }
    if(rig.bones.lowerarmR)rig.bones.lowerarmR.rotation.x+=(e.ranged?1.08:-swing*.52);
    if(rig.bones.lowerarmL&&e.ranged)rig.bones.lowerarmL.rotation.x+=.32;
    if(rig.bones.upperlegR&&dist<1.7)rig.bones.upperlegR.rotation.x+=Math.sin(phase)*.025;
    if(rig.bones.upperlegL&&dist<1.7)rig.bones.upperlegL.rotation.x-=Math.sin(phase)*.025;
   }e.attack-=dt;e.stun=Math.max(0,e.stun-dt);rig.anim+=dt*(e.navBlocked?1.5:dist>2?7:2.2);const stride=Math.sin(rig.anim)*.52;rig.legL.rotation.x=dist>1.7&&!e.navBlocked?stride:Math.sin(phase)*.035;rig.legR.rotation.x=dist>1.7&&!e.navBlocked?-stride:Math.sin(phase+1.2)*.035;rig.root.position.y=Math.abs(Math.sin(phase*1.7))*.025;if(e.stun>0&&!e.boss){e.hitPending=0;rig.armR.rotation.x=THREE.MathUtils.damp(rig.armR.rotation.x,-.5,7,dt);rig.armL.rotation.x=THREE.MathUtils.damp(rig.armL.rotation.x,-.35,7,dt);if(rig.gear)this.updateScannedGear(e);return;}if(e.hitPending>0){e.hitPending=Math.max(0,e.hitPending-dt);if(e.hitPending<=0){e.hitPending=0;if(!e.dead&&m.position.distanceTo(p.position)<2.5)this.damagePlayerFromMelee(e);}}if(e.boss){this.updateBossEnemy(e,dt,delta,dist,phase);return;}if(e.ranged){m.rotation.y=Math.atan2(-delta.x,-delta.z);rig.armR.rotation.x=THREE.MathUtils.damp(rig.armR.rotation.x,-1.05,5,dt);rig.armL.rotation.x=THREE.MathUtils.damp(rig.armL.rotation.x,-.72,5,dt);if(dist>7){delta.normalize();this.moveEnemyToward(e,delta.clone().normalize().multiplyScalar(Math.min(1.05*dt,dist-6)),e.elite?.78:.42);}if(e.attack<=0&&dist<19){e.attack=2.3+Math.random();rig.armR.rotation.x=-1.42;rig.armR.rotation.z=-.08;this.fireBullet(e);this.onToast?.('敌方射手开火！');}}else if(dist>1.65){delta.normalize();this.moveEnemyToward(e,delta.clone().normalize().multiplyScalar(Math.min(1.47*dt,dist-1.3)),e.elite?.78:.42);m.rotation.y=Math.atan2(-delta.x,-delta.z);rig.armR.rotation.x=THREE.MathUtils.damp(rig.armR.rotation.x,-.18+Math.sin(phase*1.8)*.12,5,dt);rig.armL.rotation.x=THREE.MathUtils.damp(rig.armL.rotation.x,-.12+Math.sin(phase*1.8+1)*.12,5,dt);}else if(e.attack<=0){e.attack=1.4;e.swingTime=.36;e.hitPending=.2;rig.armR.rotation.x=-2.05;rig.armR.rotation.z=-.16;rig.armL.rotation.x=.35;}if(rig.gear)this.updateScannedGear(e);}
 loadCampaignSave(){
  let saved=null,pendingRestore=null;
  try{pendingRestore=JSON.parse(localStorage.getItem('ns_campaign_restore_pending')||'null');}catch{}
  try{saved=pendingRestore?.data&&typeof pendingRestore.data==='object'?pendingRestore.data:JSON.parse(localStorage.getItem('ns_campaign_save')||'null');}catch{}
  if(pendingRestore?.data){try{localStorage.removeItem('ns_campaign_restore_pending');}catch{}}
  this.maxDistrictReached=Math.max(1,Math.floor(Number(localStorage.getItem('ns_campaign_max_district'))||1));
  if(!saved||typeof saved!=='object')return;
  try{this.maxDistrictReached=Math.max(1,Math.floor(Number(localStorage.getItem('ns_campaign_max_district'))||1),Math.floor(Number(saved.maxDistrictReached)||0),Math.floor(Number(saved.districtNumber)||1));localStorage.setItem('ns_campaign_max_district',String(this.maxDistrictReached));const history=JSON.parse(localStorage.getItem('ns_campaign_history')||'[]');if(!Array.isArray(history)||history.length===0){ const stamp=Number(saved.updatedAt)||Date.now();const entry={id:'legacy-'+stamp,reason:'旧版存档迁移',districtNumber:Number(saved.districtNumber)||1,level:Number(saved.level)||1,gold:Number(saved.gold)||0,updatedAt:stamp,data:saved};localStorage.setItem('ns_campaign_history',JSON.stringify([entry]));}}catch{}
  this.level=THREE.MathUtils.clamp(Math.floor(Number(saved.level)||this.level),1,9999);this.xp=THREE.MathUtils.clamp(Number(saved.xp)||0,0,99);
  this.districtNumber=THREE.MathUtils.clamp(Math.floor(Number(saved.districtNumber)||1),1,this.maxDistrictReached);this.districtProgress=this.districtNumber;
  this.gold=Math.max(0,Number(saved.gold)||this.gold);this.kills=Math.max(0,Number(saved.kills)||this.kills);
  this.skillPoints=Math.max(0,Math.floor(Number(saved.skillPoints)||0));this.unlockedSkills=Array.isArray(saved.unlockedSkills)?saved.unlockedSkills:[];
  this.bestiarySeen=Array.isArray(saved.bestiarySeen)?saved.bestiarySeen:[];this.storyClaims=Array.isArray(saved.storyClaims)?saved.storyClaims:[];this.bountyClaims=Array.isArray(saved.bountyClaims)?saved.bountyClaims:[];
  this.weaponOwned={...this.weaponOwned,...(saved.weaponOwned||{})};this.activeWeapon=['katana','solar','demon','ak'].includes(saved.activeWeapon)?saved.activeWeapon:this.activeWeapon;this.ownedSwords=Array.isArray(saved.ownedSwords)?saved.ownedSwords:this.ownedSwords;
  this.shopSpeedBonus=Math.max(0,Number(saved.shopSpeedBonus)||0);this.shopCritBonus=Math.max(0,Number(saved.shopCritBonus)||0);this.shopCritDmgBonus=Math.max(0,Number(saved.shopCritDmgBonus)||0);this.shopHpBonus=Math.max(0,Number(saved.shopHpBonus)||0);this.moveBonus=Math.max(0,Number(saved.moveBonus)||0);
  this.questState=saved.questState&&typeof saved.questState==='object'?saved.questState:null;
  this.coreInventory=(Array.isArray(saved.coreInventory)?saved.coreInventory:[]).filter(x=>x&&typeof x.name==='string').slice(0,40);
  const equipped=Array.isArray(saved.equippedCoreNames)?saved.equippedCoreNames:[];
  this.cores=equipped.map(name=>this.coreInventory.find(c=>c.name===name)).filter(Boolean).slice(0,10);this.coreSlots=Array(10).fill(null);this.cores.forEach((c,i)=>this.coreSlots[i]=c);
  this.attackMultiplier=Number(saved.attackMultiplier)||Math.pow(1.02,this.level-1);
  this.applyCores();this.applySkillBonuses();this.hp=THREE.MathUtils.clamp(Number(saved.hp)||this.maxHp,1,this.maxHp);
 }
 campaignSnapshot(){
  return {version:3,level:this.level,xp:this.xp,hp:this.hp,maxHp:this.maxHp,gold:this.gold,kills:this.kills,districtNumber:this.districtNumber,maxDistrictReached:this.maxDistrictReached||this.districtNumber,activeWeapon:this.activeWeapon,swordId:this.swordId,skillPoints:this.skillPoints,unlockedSkills:[...this.unlockedSkills],bestiarySeen:[...this.bestiarySeen],storyClaims:[...this.storyClaims],bountyClaims:[...this.bountyClaims],weaponOwned:{...this.weaponOwned},ownedSwords:[...this.ownedSwords],shopSpeedBonus:this.shopSpeedBonus,shopCritBonus:this.shopCritBonus,shopCritDmgBonus:this.shopCritDmgBonus,shopHpBonus:this.shopHpBonus,moveBonus:this.moveBonus,coreInventory:this.coreInventory.map(c=>({...c})),equippedCoreNames:this.cores.map(c=>c.name),attackMultiplier:this.attackMultiplier,questState:this.questState?JSON.parse(JSON.stringify(this.questState)):null,updatedAt:Date.now()};
 }
 saveCampaign(){
  try{localStorage.setItem('ns_campaign_save',JSON.stringify(this.campaignSnapshot()));}catch(error){console.warn('战役存档失败',error);}
 }
 createHistorySave(reason='手动存档'){
  try{
   const reached=Math.max(1,Math.floor(Number(this.maxDistrictReached)||1));if(this.districtNumber>reached)return null;
   const snapshot=this.campaignSnapshot(),history=JSON.parse(localStorage.getItem('ns_campaign_history')||'[]');
   const entry={id:String(snapshot.updatedAt)+'-'+Math.random().toString(36).slice(2,7),reason,districtNumber:snapshot.districtNumber,level:snapshot.level,gold:snapshot.gold,updatedAt:snapshot.updatedAt,data:snapshot};
   history.unshift(entry);localStorage.setItem('ns_campaign_history',JSON.stringify(history.slice(0,30)));return entry;
  }catch(error){console.warn('历史存档失败',error);return null;}
 }
 ensureDistrictHistorySave(districtNumber){
  const district=Math.floor(Number(districtNumber)||0),reached=Math.max(1,Math.floor(Number(this.maxDistrictReached)||1));
  if(!Number.isInteger(district)||district<1||district>reached)return null;
  const existing=this.getCampaignHistory().filter(x=>Number(x.districtNumber)===district).sort((a,b)=>Number(b.updatedAt)-Number(a.updatedAt))[0];
  if(existing)return existing;
  try{
   const snapshot={...this.campaignSnapshot(),districtNumber:district,maxDistrictReached:reached,updatedAt:Date.now()};
   const history=JSON.parse(localStorage.getItem('ns_campaign_history')||'[]');
   const entry={id:String(snapshot.updatedAt)+'-backfill-'+district,reason:'补建街区回档点（保留当前角色成长）',districtNumber:district,level:snapshot.level,gold:snapshot.gold,updatedAt:snapshot.updatedAt,data:snapshot};
   history.unshift(entry);localStorage.setItem('ns_campaign_history',JSON.stringify(history.slice(0,30)));return entry;
  }catch(error){console.warn('补建街区回档点失败',error);return null;}
 }
 getCampaignHistory(){
  try{const list=JSON.parse(localStorage.getItem('ns_campaign_history')||'[]');const reached=Math.max(1,Math.floor(Number(this.maxDistrictReached)||1));return Array.isArray(list)?list.filter(x=>x&&x.data&&Number.isFinite(Number(x.districtNumber))&&Number(x.districtNumber)>=1&&Number(x.districtNumber)<=reached&&Math.floor(Number(x.data.districtNumber))===Math.floor(Number(x.districtNumber))).slice(0,30):[];}catch{return [];}
 }
 restoreHistorySave(id){
  const entry=this.getCampaignHistory().find(x=>x.id===id);if(!entry||Number(entry.districtNumber)>Math.max(1,Number(this.maxDistrictReached)||1))return false;
  try{
   const restored={...entry.data,districtNumber:Math.floor(Number(entry.districtNumber)),maxDistrictReached:Math.max(1,Number(this.maxDistrictReached)||1),updatedAt:Date.now()};
   localStorage.setItem('ns_campaign_restore_pending',JSON.stringify({createdAt:Date.now(),data:restored}));
   localStorage.setItem('ns_campaign_save',JSON.stringify(restored));
   return true;
  }catch(error){console.warn('历史存档读取失败',error);return false;}
 }
 initQuests(){const day=new Date().toISOString().slice(0,10);if(!this.questState||this.questState.day!==day)this.questState={day,progress:{kills:0,attacks:0,bosses:0},claimed:[]};this.questState.progress??={kills:0,attacks:0,bosses:0};this.questState.claimed??=[];}
 trackQuest(type,amount=1,persist=true){if(!this.questState)this.initQuests();if(!['kills','attacks','bosses'].includes(type))return;this.questState.progress[type]=Math.max(0,(Number(this.questState.progress[type])||0)+amount);if(persist)this.saveCampaign();}
 getQuestCatalog(){return [{id:'daily_kills',type:'kills',title:'街区清剿',desc:'今日击败15名敌人',target:15,reward:80},{id:'daily_attacks',type:'attacks',title:'刀锋热身',desc:'今日发动40次攻击',target:40,reward:60},{id:'daily_boss',type:'bosses',title:'巨兽猎手',desc:'今日击败1名Boss',target:1,reward:150}];}
 getLongMissionCatalog(){
  return [
   {id:'story_1',kind:'主线',title:'旧城清扫',desc:'累计击败10名敌人',progress:this.kills,target:10,reward:100,claims:this.storyClaims},
   {id:'story_2',kind:'主线',title:'街区推进',desc:'抵达第3街区',progress:this.districtNumber,target:3,reward:180,claims:this.storyClaims},
   {id:'story_3',kind:'主线',title:'巨兽猎手',desc:'击败首个区域Boss',progress:this.bossKills||0,target:1,reward:220,claims:this.storyClaims},
   {id:'story_4',kind:'主线',title:'精英清除',desc:'累计击败15名精英',progress:this.eliteKills||0,target:15,reward:250,claims:this.storyClaims},
   {id:'story_5',kind:'主线',title:'深入霓虹区',desc:'抵达第6街区',progress:this.districtNumber,target:6,reward:300,claims:this.storyClaims},
   {id:'story_6',kind:'主线',title:'最终防线',desc:'抵达第12街区',progress:this.districtNumber,target:12,reward:600,claims:this.storyClaims},
   {id:'bounty_1',kind:'悬赏',title:'街头通缉令',desc:'累计击败50名敌人',progress:this.kills,target:50,reward:120,claims:this.bountyClaims},
   {id:'bounty_2',kind:'悬赏',title:'精英猎杀令',desc:'累计击败5名精英',progress:this.eliteKills||0,target:5,reward:150,claims:this.bountyClaims},
   {id:'bounty_3',kind:'悬赏',title:'Boss围剿令',desc:'累计击败3名Boss',progress:this.bossKills||0,target:3,reward:300,claims:this.bountyClaims},
   {id:'bounty_4',kind:'悬赏',title:'军需采购单',desc:'累计购买10件商品',progress:this.shopPurchases||0,target:10,reward:180,claims:this.bountyClaims}
  ];
 }
 claimLongMission(id){
  const mission=this.getLongMissionCatalog().find(x=>x.id===id);if(!mission||mission.claims.includes(id)||mission.progress<mission.target)return false;
  if(mission.kind==='主线')this.storyClaims.push(id);else this.bountyClaims.push(id);
  this.gold+=mission.reward;localStorage.setItem('ns_gold',String(this.gold));this.saveCampaign();this.updateUI();this.onToast?.(mission.kind+'完成：'+mission.title+' · +'+mission.reward+' 金币');return true;
 }
 claimQuest(id){const q=this.getQuestCatalog().find(x=>x.id===id);if(!q||this.questState.claimed.includes(id)||(Number(this.questState.progress[q.type])||0)<q.target)return false;this.questState.claimed.push(id);this.gold+=q.reward;localStorage.setItem('ns_gold',String(this.gold));this.saveCampaign();this.updateUI();this.onToast?.('任务完成：'+q.title+' · +'+q.reward+' 金币');return true;}
 unlockSkill(id){
  const skills={edge:{name:'锋刃精通',cost:1},vital:{name:'生命强化',cost:1},swift:{name:'疾风步',cost:1},critical:{name:'弱点洞察',cost:2},dodge:{name:'极限闪避',cost:2},ki:{name:'剑气增幅',cost:2}};
  const skill=skills[id];if(!skill||this.unlockedSkills.includes(id))return false;if(this.skillPoints<skill.cost){this.onToast?.('技能点不足');return false;}
  this.skillPoints-=skill.cost;this.unlockedSkills.push(id);this.applySkillBonuses();this.saveCampaign();this.updateUI();this.onToast?.('技能解锁：'+skill.name);return true;
 }
 applySkillBonuses(){
  const has=id=>this.unlockedSkills.includes(id);this.skillAttackBonus=has('edge')?.08:0;this.skillMoveBonus=has('swift')?.08:0;this.skillCritBonus=has('critical')?.05:0;
  this.maxHp=100+5*((this.level||1)-1)+(this.cores||[]).reduce((a,c)=>a+(Number(c.hp)||0),0)+(this.shopHpBonus||0)+(has('vital')?20:0);
  this.hp=Math.min(Number.isFinite(this.hp)?this.hp:this.maxHp,this.maxHp);this.baseAttack=Math.round((15+(this.cores||[]).reduce((a,c)=>a+(Number(c.attack)||0),0))*this.attackMultiplier);
 }
 updateBossEnemy(e,dt,delta,dist,phase){
  const root=e.model.root,rig=e.model;root.rotation.y=Math.atan2(-delta.x,-delta.z);
  const ratio=e.hp/Math.max(1,e.maxHp);
  if(ratio<=.5&&!e.enraged){e.enraged=true;e.phase=2;e.attack=Math.min(e.attack,.65);if(e.bossType!==0)root.scale.multiplyScalar(1.04);for(const light of rig.bossLights||[])light.intensity*=1.35;this.feel?.bossPhase();this.bossPhaseBurst(e);this.onToast?.('BOSS进入第二阶段！攻击更加猛烈，弱点暴露窗口缩短！');}
  const playerSpeed=(this.buff==='狂暴'?7.4:5.2)*(this.keys.ControlLeft||this.keys.ControlRight?1.45:1)*(this.poisonTime>0?.5:1)*(1+(this.moveBonus||0)+(this.skillMoveBonus||0)),bossSpeed=playerSpeed*.525;
  const stop=e.spider?4.8:e.bossType===0?3.8:e.bossType===1?8.4:e.bossType===2?4.2:e.bossType===3?10.4:e.bossType===4?5.5:3.2,toward=delta.clone().setY(0);
  // Boss holds its attack distance instead of orbiting and reversing around the player.
  if(toward.lengthSq()>.0001&&dist>stop+.08){toward.normalize();this.moveEnemyToward(e,toward.multiplyScalar(Math.min(bossSpeed*dt,dist-stop)),e.spider?1.35:e.bossType===0?1.05:.95);}
  rig.anim=(rig.anim||0)+dt*(dist>stop?5.2:2.2);
  // The chest reactor breathes independently of the locomotion cycle; its
  // inner machined ring counter-rotates while the crystal pulses in intensity.
  const reactor=root.userData?.bossReactor;
  const pulse=.5+.5*Math.sin(phase*2.7+(e.bossType||0)*.63);
  if(reactor){
   const exposed=e.weakpointOpen?1:0;
   reactor.core.scale.setScalar(.94+pulse*.12+exposed*.16);
   reactor.inner.rotation.z=phase*(e.enraged?1.8:1.05);
   reactor.bezel.rotation.z=-phase*.12;
   reactor.trim.emissiveIntensity=reactor.baseIntensity+pulse*(e.enraged?.72:.34)+exposed*.9;
   reactor.light.intensity=5.5+pulse*(e.enraged?7:3.5)+exposed*12;
  }
  for(const optic of root.userData?.bossOptics||[]){
   if(optic.userData.bossOpticGlow&&optic.material?.emissive){
    optic.material.emissiveIntensity=1.05+pulse*(e.enraged?1.25:.55)+(e.weakpointOpen?.45:0);
    if(e.bossType===3)optic.position.x=optic.userData.baseX+Math.sin(phase*3.4+optic.userData.baseX*5)*.018;
   }
  }
  const stride=Math.sin(rig.anim)*.32;if(rig.legL)rig.legL.rotation.x=stride;if(rig.legR)rig.legR.rotation.x=-stride;
  if(rig.armL)rig.armL.rotation.x=THREE.MathUtils.damp(rig.armL.rotation.x,Math.sin(phase*1.6)*.08,4,dt);if(rig.armR){rig.armR.rotation.x=THREE.MathUtils.damp(rig.armR.rotation.x,Math.sin(phase*1.6+1)*.08,4,dt);rig.armR.rotation.z=THREE.MathUtils.damp(rig.armR.rotation.z,0,4,dt);}
  if(e.spider&&rig.legs)for(const leg of rig.legs){const a=leg.userData.phase||0;leg.rotation.z=Math.sin(phase*4+a)*.13;leg.rotation.x=Math.cos(phase*4+a)*.08;}
  if(e.bossType===1){const sweep=Math.sin(phase*2.4)*.12;if(rig.armL)rig.armL.rotation.z=THREE.MathUtils.damp(rig.armL.rotation.z,-.18+sweep,3,dt);if(rig.armR)rig.armR.rotation.z=THREE.MathUtils.damp(rig.armR.rotation.z,.18-sweep,3,dt);}
  if(e.bossType===2&&root.userData?.mutantTail){const tail=root.userData.mutantTail;tail.rotation.x=THREE.MathUtils.damp(tail.rotation.x,Math.sin(phase*2.1)*.12,3,dt);tail.rotation.y=THREE.MathUtils.damp(tail.rotation.y,Math.sin(phase*1.4)*.16,3,dt);}
  if((e.bossType===1||e.bossType===5)&&root.userData?.capePanels){for(let i=0;i<root.userData.capePanels.length;i++){const panel=root.userData.capePanels[i],swing=Math.sin(phase*1.65+i*.7)*.055;panel.rotation.z=THREE.MathUtils.damp(panel.rotation.z,(panel.userData.restRotationZ||0)+swing,2.6,dt);}}
  if(e.bossType===4&&root.userData?.crystalWings){for(let i=0;i<root.userData.crystalWings.length;i++){const wing=root.userData.crystalWings[i];wing.rotation.z=THREE.MathUtils.damp(wing.rotation.z,wing.userData.restZ+Math.sin(phase*1.9+i*.45)*.07,3,dt);}}
  if(e.bossType===3&&root.userData?.shoulderCannons){for(let i=0;i<root.userData.shoulderCannons.length;i++){const cannon=root.userData.shoulderCannons[i],recoil=e.volleyWindup>0?Math.sin((.58-e.volleyWindup)*8)*.05:0;cannon.position.z=THREE.MathUtils.damp(cannon.position.z,cannon.userData.restZ+recoil,5,dt);}}
  e.weakpointOpen=false;const cadence=e.enraged?.72:1;
  if(e.bossType===0){
   if(e.stompTime>0){e.stompTime=Math.max(0,e.stompTime-dt);const elapsed=1.22-e.stompTime,lift=elapsed<.48?THREE.MathUtils.smoothstep(elapsed,0,.48):elapsed<.72?1-THREE.MathUtils.smoothstep(elapsed,.48,.72):0,leg=rig.legR||rig.legL,other=rig.legL;e.weakpointOpen=elapsed<.7;if(leg)leg.rotation.x=-1.05*lift;if(other&&other!==leg)other.rotation.x=.18*lift;if(elapsed>=.7&&!e.stompHit){e.stompHit=true;this.hulkStomp(e);}if(e.stompTime===0){if(leg)leg.rotation.x=0;if(other&&other!==leg)other.rotation.x=0;}}
   else if(dist<5.8&&e.attack<=0){e.attack=2.7*cadence;e.stompTime=1.22;e.stompHit=false;e.weakpointOpen=true;const liftedLeg=rig.legR||rig.legL;if(liftedLeg)liftedLeg.rotation.x=-.08;this.onToast?.('赛博暴君抬腿蓄力！胸口弱点暴露，准备躲避踩踏！');}
   rig.armL.rotation.x=THREE.MathUtils.damp(rig.armL.rotation.x,-.35,3,dt);rig.armR.rotation.x=THREE.MathUtils.damp(rig.armR.rotation.x,.35,3,dt);
  }else if(e.spider){
   if(e.webWindup>0){e.webWindup=Math.max(0,e.webWindup-dt);e.weakpointOpen=true;if(e.webWindup===0){this.spiderWeb(e);e.weakpointOpen=false;}}
   else if(e.attack<=0){e.attack=2.8*cadence;e.webWindup=.62;this.onToast?.('黑蜘蛛抬头蓄力吐网！腹部核心暴露！');}
  }else if(e.bossType===1){
   if(e.ghostWindup>0){e.ghostWindup=Math.max(0,e.ghostWindup-dt);e.weakpointOpen=true;rig.armL.rotation.x=-1.15;rig.armR.rotation.x=-1.15;if(e.ghostWindup===0){for(const spread of [-.17,0,.17])this.fireBossBolt(e,'#65e7ff',21,16,spread);e.weakpointOpen=false;this.onToast?.('幽影女王：三重幽蓝灵弹！');}}
   else if(e.attack<=0&&dist<14){e.attack=2.7*cadence;e.ghostWindup=.72;this.onToast?.('幽影女王凝聚幽能，胸前灵核暴露！');}
  }else if(e.bossType===2){
   if(e.sporeWindup>0){e.sporeWindup=Math.max(0,e.sporeWindup-dt);e.weakpointOpen=true;rig.armL.rotation.x=-1.35;rig.armR.rotation.x=-1.35;if(e.sporeWindup===0){this.bossAreaPulse(e,{radius:6.8,color:'#cfff55',damage:34,poison:true,message:'变异巨兽：毒孢爆发！'});e.weakpointOpen=false;}}
   else if(e.attack<=0&&dist<8.2){e.attack=3.1*cadence;e.sporeWindup=.84;this.onToast?.('变异巨兽背部毒囊膨胀！');}
  }else if(e.bossType===3){
   if(e.volleyWindup>0){e.volleyWindup=Math.max(0,e.volleyWindup-dt);e.weakpointOpen=true;rig.armL.rotation.x=-.85;rig.armR.rotation.x=-.85;if(e.volleyWindup===0){for(const spread of [-.2,0,.2])this.fireBossBolt(e,'#ff9a3d',20,19,spread);e.weakpointOpen=false;this.onToast?.('机甲统领：三联脉冲炮齐射！');}}
   else if(e.attack<=0&&dist<16){e.attack=2.35*cadence;e.volleyWindup=.58;this.onToast?.('机甲统领肩部炮舱展开，正在锁定！');}
  }else if(e.bossType===4){
   if(e.riftWindup>0){e.riftWindup=Math.max(0,e.riftWindup-dt);e.weakpointOpen=true;rig.armL.rotation.x=-1.4;rig.armR.rotation.x=-1.4;if(e.riftWindup===0){this.bossAreaPulse(e,{radius:8.4,color:'#ff3c76',damage:39,message:'深渊魔王：深渊裂隙吞没周围！'});e.weakpointOpen=false;}}
   else if(e.attack<=0&&dist<10){e.attack=3.4*cadence;e.riftWindup=.95;this.onToast?.('深渊魔王开启地面裂隙！');}
  }else if(e.bossType===5){
   if(e.cleaveWindup>0){e.cleaveWindup=Math.max(0,e.cleaveWindup-dt);e.weakpointOpen=true;rig.armR.rotation.x=-1.55;rig.armR.rotation.z=-.88;if(e.cleaveWindup===0){this.bossAreaPulse(e,{radius:5.8,color:'#8ce9ff',damage:46,frontCone:true,message:'死亡骑士：霜钢巨剑横扫！'});e.weakpointOpen=false;}}
   else if(e.attack<=0&&dist<6.8){e.attack=3.15*cadence;e.cleaveWindup=.8;this.onToast?.('死亡骑士举起巨剑，准备横斩！');}
  }
  if(e._lastWeakpoint!==e.weakpointOpen||e._lastPhase!==(e.enraged?2:1)){e._lastWeakpoint=e.weakpointOpen;e._lastPhase=e.enraged?2:1;this.onBoss?.({hp:e.hp,maxHp:e.maxHp,show:true,phase:e._lastPhase,weakpoint:e.weakpointOpen});}
 }
 hulkStomp(e){
  const center=e.model.root.position.clone(),ring=new THREE.Mesh(new THREE.TorusGeometry(5.6,.25,10,56),new THREE.MeshBasicMaterial({color:'#ff4a5f',transparent:true,opacity:.95,depthWrite:false}));
  ring.rotation.x=Math.PI/2;ring.position.set(center.x,.14,center.z);this.scene.add(ring);this.particles.push({mesh:ring,vel:new THREE.Vector3(),life:.8});
  const distance=this.player.root.position.distanceTo(center);if(distance<5.6&&this.invuln<=0&&!this.block&&this.buff!=='无敌'&&this.buff!=='霸体')this.hp=Math.max(0,this.hp-38*(e.damageMultiplier||1)*(e.enraged?1.25:1));
  this.onToast?.(distance<5.6?'赛博暴君重踏命中！':'赛博暴君重踏落空！');
 }
 damagePlayerFromMelee(e){
  if(this.parryWindow>0){
   this.parryWindow=0;e.stun=1.15;this.audio.play('parry');this.feel?.parry(e.model.root.position);this.onToast?.('完美弹反！');return;
  }
  if(this.block){this.audio.play('block');this.feel?.block(e.model.root.position);this.onToast?.('格挡！');return;}
  if(this.invuln<=0&&this.buff!=='无敌'&&this.buff!=='霸体'){
   const damage=e.damage||(e.elite?18:8);this.hp=Math.max(0,this.hp-damage);this.invuln=Math.max(this.invuln,.45);this.audio.play('hurt');this.feel?.playerHit(damage);
  }
  this.onToast?.('敌人挥拳攻击！');
 }
 fireBossBolt(e,color,damage,speed=16,spread=0){
  const start=e.model.root.position.clone().add(new THREE.Vector3(0,1.85,-.22));
  const target=this.player.root.position.clone().add(new THREE.Vector3(0,1.05,0));
  const dir=target.sub(start).normalize().applyAxisAngle(new THREE.Vector3(0,1,0),spread).normalize();
  const material=new THREE.MeshStandardMaterial({color,emissive:color,emissiveIntensity:2.1,metalness:.35,roughness:.2});
  const bolt=new THREE.Mesh(new THREE.IcosahedronGeometry(.19,2),material);bolt.position.copy(start);
  const halo=new THREE.Mesh(new THREE.TorusGeometry(.25,.025,8,20),new THREE.MeshBasicMaterial({color,transparent:true,opacity:.82}));
  halo.rotation.x=Math.PI/2;bolt.add(halo);
  const tail=new THREE.Mesh(new THREE.CylinderGeometry(.012,.085,.64,8,1,true),new THREE.MeshBasicMaterial({color,transparent:true,opacity:.48,blending:THREE.AdditiveBlending,depthWrite:false,toneMapped:false}));
  tail.position.copy(dir).multiplyScalar(-.31);tail.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),dir);bolt.add(tail);
  this.scene.add(bolt);this.bullets.push({mesh:bolt,vel:dir.multiplyScalar(speed),life:3.5,source:e,damage:damage*(e.damageMultiplier||1)*(e.enraged?1.25:1)});
 }
 bossAreaPulse(e,{radius=6,color='#b26bff',damage=32,poison=false,frontCone=false,message='BOSS 范围攻击！'}={}){
  const center=e.model.root.position.clone();
  const ring=new THREE.Mesh(new THREE.TorusGeometry(radius,.17,10,64),new THREE.MeshStandardMaterial({color,emissive:color,emissiveIntensity:1.65,transparent:true,opacity:.94,metalness:.32,roughness:.2,depthWrite:false}));
  ring.rotation.x=Math.PI/2;ring.position.set(center.x,.18,center.z);ring.scale.setScalar(.22);this.scene.add(ring);
  this.particles.push({mesh:ring,vel:new THREE.Vector3(),life:.78,maxLife:.78,expand:1.9,fade:true,gravity:0});
  const delta=this.player.root.position.clone().sub(center);const distance=delta.length();
  let inArc=true;if(frontCone){delta.y=0;delta.normalize();const forward=new THREE.Vector3(0,0,-1).applyQuaternion(e.model.root.quaternion);inArc=forward.dot(delta)>.18;}
  const hit=distance<=radius&&inArc;
  if(hit&&this.invuln<=0&&!this.block&&this.buff!=='无敌'&&this.buff!=='霸体'){
   this.hp=Math.max(0,this.hp-damage*(e.damageMultiplier||1)*(e.enraged?1.25:1));this.invuln=Math.max(this.invuln,.52);this.audio.play('hurt');this.feel?.playerHit(damage);
   if(poison){this.poisonTime=Math.max(this.poisonTime,6);this.onToast?.('毒孢侵蚀：攻速与移速降低！');}
  }else if(this.block){this.audio.play('block');this.feel?.block(center);}
  for(let i=0;i<10;i++){const a=i/10*Math.PI*2,particle=new THREE.Mesh(new THREE.IcosahedronGeometry(.075,1),new THREE.MeshBasicMaterial({color,transparent:true,opacity:.92}));particle.position.set(center.x+Math.cos(a)*.8,.3,center.z+Math.sin(a)*.8);this.scene.add(particle);this.particles.push({mesh:particle,vel:new THREE.Vector3(Math.cos(a)*3,1.4,Math.sin(a)*3),life:.52,maxLife:.52,fade:true,gravity:2.5});}
  this.onToast?.(hit?message:message+'（躲避成功）');
 }
 bossSlam(e){e.swingTime=.48;const center=e.model.root.position.clone();const ringColor=e.bossType===0?'#ff6a7a':e.bossType===2?'#9bd8ff':'#b87aff';const ring=new THREE.Mesh(new THREE.TorusGeometry(5,.22,8,48),new THREE.MeshBasicMaterial({color:ringColor,transparent:true,opacity:.9}));ring.rotation.x=Math.PI/2;ring.position.set(center.x,.18,center.z);this.scene.add(ring);this.particles.push({mesh:ring,vel:new THREE.Vector3(0,0,0),life:.65});if(this.player.root.position.distanceTo(center)<7&&this.invuln<=0&&!this.block&&this.buff!=='无敌'&&this.buff!=='霸体'){const damage=(e.bossType===2?36:e.bossType===3?42:28)*(e.damageMultiplier||1)*(e.enraged?1.25:1);this.hp=Math.max(0,this.hp-damage);this.invuln=Math.max(this.invuln,.5);this.audio.play('hurt');this.feel?.playerHit(damage);}else if(this.block){this.audio.play('block');this.feel?.block(center);}this.onToast?.(e.bossType===2?'裂地巨像：震地重锤！':'赛博暴君：地面重拳！');}
 fireBullet(e){const start=e.model.gun?e.model.gun.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0,.02,-.32)):e.model.root.position.clone().add(new THREE.Vector3(0,1.35,0)),target=this.player.root.position.clone().add(new THREE.Vector3(0,1.1,0)),dir=target.sub(start).normalize(),b=new THREE.Mesh(new THREE.SphereGeometry(.075,8,8),mat('#ffb45d',.25,.6));b.position.copy(start);b.material.emissive=new THREE.Color('#ff6b24');b.material.emissiveIntensity=1.5;
  // A short comet tail keeps the round bolt from reading as a floating orb.
  const trail=new THREE.Mesh(new THREE.CylinderGeometry(.012,.055,.62,6,1,true),new THREE.MeshBasicMaterial({color:'#ff8a3c',transparent:true,opacity:.5,blending:THREE.AdditiveBlending,depthWrite:false,toneMapped:false}));
  trail.position.copy(dir).multiplyScalar(-.34);trail.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),dir);b.add(trail);
  this.scene.add(b);this.bullets.push({mesh:b,vel:dir.multiplyScalar(13),life:3,source:e,damage:e.boss?22*(e.damageMultiplier||1)*(e.enraged?1.25:1):e.elite?16:12});}
 updateBullets(dt){for(let i=this.bullets.length-1;i>=0;i--){const b=this.bullets[i];b.life-=dt;b.mesh.position.addScaledVector(b.vel,dt);if(b.life<=0){this.scene.remove(b.mesh);this.bullets.splice(i,1);continue;}const to=this.player.root.position.clone().add(new THREE.Vector3(0,1.1,0)).sub(b.mesh.position);if(to.length()<.65){if(this.parryWindow>0){b.vel.copy(new THREE.Vector3(0,0,-1).applyQuaternion(this.player.root.quaternion).multiplyScalar(23));b.source=null;this.parryWindow=0;this.audio.play('parry');this.feel?.parry(b.mesh.position);this.onToast?.('完美弹反！');continue;}if(this.block||this.buff==='无敌'||this.buff==='霸体'||this.invuln>0){if(this.block){this.audio.play('block');this.feel?.block(b.mesh.position);}this.scene.remove(b.mesh);this.bullets.splice(i,1);continue;}if(b.web){if(Math.random()<.5&&!(this.poisonImmune>0)){this.poisonTime=8;this.onToast?.('蛛网毒素侵蚀：攻速与移速降低50%！');}else this.onToast?.('蛛网命中！');}const damage=b.damage||(b.web?16:12);this.hp=Math.max(0,this.hp-damage);this.invuln=Math.max(this.invuln,.45);this.audio.play('hurt');this.feel?.playerHit(damage);this.scene.remove(b.mesh);this.bullets.splice(i,1);continue;}if(!b.source){for(const e of this.enemies){if(!e.dead&&b.mesh.position.distanceTo(e.model.root.position.clone().add(new THREE.Vector3(0,1,0)))<.6){this.damageEnemy(e,35);this.scene.remove(b.mesh);this.bullets.splice(i,1);break;}}}}}
 updateWaves(dt){for(let i=this.waves.length-1;i>=0;i--){const w=this.waves[i];w.life-=dt;w.group.position.addScaledVector(w.dir,w.speed*dt);const growth=1+(.18*(1-w.life));if(w.baseScale)w.group.scale.copy(w.baseScale).multiplyScalar(growth);else w.group.scale.setScalar(growth);w.group.rotation.z+=(w.spin??1.4)*dt;const fade=Math.min(1,w.life/.3);w.group.traverse(o=>{if(o.isMesh&&o.userData.baseOpacity!==undefined)o.material.opacity=o.userData.baseOpacity*fade;});for(const e of this.enemies){if(e.dead||w.hit.has(e))continue;const d=e.model.root.position.distanceTo(w.group.position);if(d<2.2){w.hit.add(e);this.damageEnemy(e,(w.damage??90)*(this.unlockedSkills?.includes('ki')?1.25:1));e.stun=1;}}if(w.life<=0){this.scene.remove(w.group);this.waves.splice(i,1);}}}
 updateParticles(dt){for(let i=this.particles.length-1;i>=0;i--){const p=this.particles[i];p.life-=dt;const gravity=p.gravity??8;p.mesh.position.addScaledVector(p.vel,dt);p.vel.y-=gravity*dt;if(p.spin){p.mesh.rotation.x+=p.spin.x*dt;p.mesh.rotation.y+=p.spin.y*dt;p.mesh.rotation.z+=p.spin.z*dt;}if(p.expand)p.mesh.scale.addScalar(p.expand*dt);else p.mesh.scale.multiplyScalar(.97);if(p.fade&&p.mesh.material){const maximum=p.maxLife??.8;p.mesh.material.opacity=Math.max(0,p.life/maximum)*(p.baseOpacity??.9);}if(p.life<=0){this.scene.remove(p.mesh);this.particles.splice(i,1);}}}
}
export {SWORDS};
