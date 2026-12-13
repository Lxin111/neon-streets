import * as THREE from 'three';

const WEATHER = ['clear','rain','snow','fog'];
// Smoke tests pin the weather so screenshot runs stay deterministic while the
// clock itself is still exercised.
const isTestMode = typeof location !== 'undefined' && new URLSearchParams(location.search).get('test') === '1';
const clamp01 = v => THREE.MathUtils.clamp(v,0,1);
const smooth = (a,b,x) => { const t=clamp01((x-a)/(b-a)); return t*t*(3-2*t); };

export class EnvironmentSystem {
  constructor(scene,camera,hemi,sun,softwareRenderer=false,options={}) {
    this.scene=scene;this.camera=camera;this.hemi=hemi;this.sun=sun;
    this.nightLights=options.nightLights||[];this.nightHalos=options.nightHalos||[];
    this.puddles=options.puddles||[];this.puddleMaterial=this.puddles[0]?.material||null;
    this.puddleBaseOpacity=this.puddleMaterial?.opacity??.74;this.asphalt=options.asphalt||null;
    const savedTime=Number(localStorage.getItem('ns_world_time') ?? 21.4);
    this.time=Number.isFinite(savedTime)?THREE.MathUtils.clamp(savedTime,0,23.75):21.4;
    this.weather=localStorage.getItem('ns_world_weather') || 'rain';
    if(!WEATHER.includes(this.weather))this.weather='rain';
    // One-time migration for players who still carry the old daytime/clear
    // defaults in storage: move them to the new night-rain art direction.
    if(localStorage.getItem('ns_look_rev')!=='2'){this.time=21.4;this.weather='rain';localStorage.setItem('ns_look_rev','2');localStorage.setItem('ns_world_time',String(this.time));localStorage.setItem('ns_world_weather',this.weather);}
    this.day=Math.max(1,Math.floor(Number(localStorage.getItem('ns_world_day')||1))||1);
    // 1 real second = 1 in-game minute, so a full 24 h day lasts 24 real minutes.
    this.timeScale=60;
    this.autoWeather=localStorage.getItem('ns_world_auto_weather')!=='0'&&!isTestMode;
    this.weatherHold=2+Math.random()*3;
    this.rainLevel=this.weather==='rain'?1:0;
    this.snowLevel=this.weather==='snow'?1:0;
    this.wetTarget=this.weather==='rain'?1:this.weather==='snow'?.5:this.weather==='fog'?.72:0;
    this.wetness=this.wetTarget;
    this.persistTimer=0;
    this.lastAppliedMinute=Math.floor(this.time*60);
    this.isTestMode=isTestMode;
    // Shadow maps are a full extra scene pass. At night the sun is nearly
    // black, so re-rendering the whole city into a 2048² depth map buys no
    // visible result while still costing the player frame time. The map is
    // frozen after dusk (point lights never cast shadows anyway) and resumes
    // automatically at dawn.
    this.allowShadows=true;
    this.daylight=0;
    // Software rasterizers (CI smoke tests, machines without a GPU) cannot
    // afford thousands of transparency-sorted rain segments; keep the mood
    // but cut the fill cost so the first frame stays interactive.
    this.rainCount=softwareRenderer?520:1500;this.snowCount=softwareRenderer?120:260;
    this.rainPositions=new Float32Array(this.rainCount*6);
    this.snowPositions=new Float32Array(this.snowCount*3);
    for(let i=0;i<this.rainCount;i++)this.resetRain(i,true);
    for(let i=0;i<this.snowCount;i++)this.resetSnow(i,true);
    const rainGeo=new THREE.BufferGeometry();rainGeo.setAttribute('position',new THREE.BufferAttribute(this.rainPositions,3));
    this.rain=new THREE.LineSegments(rainGeo,new THREE.LineBasicMaterial({color:'#9fc8ee',transparent:true,opacity:.3}));
    this.rain.frustumCulled=false;this.rain.visible=false;scene.add(this.rain);
    const snowGeo=new THREE.BufferGeometry();snowGeo.setAttribute('position',new THREE.BufferAttribute(this.snowPositions,3));
    this.snow=new THREE.Points(snowGeo,new THREE.PointsMaterial({color:'#eaf7ff',size:.085,transparent:true,opacity:.9,sizeAttenuation:true}));
    this.snow.frustumCulled=false;this.snow.visible=false;scene.add(this.snow);
    // Expanding rings where rain strikes the wet asphalt. A small local set is
    // enough: they respawn around the player and keep the street alive.
    this.rippleCount=softwareRenderer?10:26;this.rippleGroup=new THREE.Group();this.ripples=[];
    const rippleGeo=new THREE.RingGeometry(.18,.24,20);
    for(let i=0;i<this.rippleCount;i++){
      const mat=new THREE.MeshBasicMaterial({color:'#b9e6ff',transparent:true,opacity:0,blending:THREE.AdditiveBlending,depthWrite:false,side:THREE.DoubleSide,toneMapped:false});
      const mesh=new THREE.Mesh(rippleGeo,mat);mesh.rotation.x=-Math.PI/2;mesh.renderOrder=2;this.rippleGroup.add(mesh);
      this.ripples.push({mesh,age:Math.random()*.9,life:.5+Math.random()*.6});
    }
    this.rippleGroup.visible=false;scene.add(this.rippleGroup);
    const sunCanvas=document.createElement('canvas');sunCanvas.width=sunCanvas.height=256;const sunCtx=sunCanvas.getContext('2d');const sunGradient=sunCtx.createRadialGradient(128,128,18,128,128,126);sunGradient.addColorStop(0,'rgba(255,255,238,1)');sunGradient.addColorStop(.22,'rgba(255,226,145,.92)');sunGradient.addColorStop(.52,'rgba(255,174,70,.28)');sunGradient.addColorStop(1,'rgba(255,150,60,0)');sunCtx.fillStyle=sunGradient;sunCtx.fillRect(0,0,256,256);const sunTexture=new THREE.CanvasTexture(sunCanvas);sunTexture.colorSpace=THREE.SRGBColorSpace;
    this.sunVisual=new THREE.Group();this.sunDisc=new THREE.Mesh(new THREE.SphereGeometry(2.15,32,24),new THREE.MeshBasicMaterial({color:'#fff0b3',map:null}));this.sunGlow=new THREE.Sprite(new THREE.SpriteMaterial({map:sunTexture,color:'#ffd78b',transparent:true,opacity:.92,depthWrite:false,blending:THREE.AdditiveBlending}));this.sunGlow.scale.set(15,15,1);this.sunVisual.add(this.sunGlow,this.sunDisc);this.sunVisual.renderOrder=2;scene.add(this.sunVisual);
    // Occasional lightning during night rain: a cold directional flash plus a
    // low thunder cue. Kept out of test mode so CI screenshots stay stable.
    this.onLightning=null;this.flash=0;this.lightningCooldown=8+Math.random()*14;
    this.lightningLight=new THREE.DirectionalLight('#cfe4ff',0);
    this.lightningLight.position.set(-10,26,-8);scene.add(this.lightningLight);
    this.baseHemiIntensity=1;
    // A gradient sky dome replaces the flat clear color. At night it carries a
    // faint star field and a cold horizon haze; in rain the stars fade out.
    this.skyUniforms={topColor:{value:new THREE.Color('#03060d')},horizonColor:{value:new THREE.Color('#101d2d')},starStrength:{value:0}};
    this.skyDome=new THREE.Mesh(new THREE.SphereGeometry(220,32,18),new THREE.ShaderMaterial({
      side:THREE.BackSide,depthWrite:false,fog:false,
      uniforms:this.skyUniforms,
      vertexShader:'varying vec3 vWorldPosition;void main(){vWorldPosition=(modelMatrix*vec4(position,1.0)).xyz;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}',
      fragmentShader:'varying vec3 vWorldPosition;uniform vec3 topColor;uniform vec3 horizonColor;uniform float starStrength;float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}void main(){vec3 dir=normalize(vWorldPosition);float h=clamp(dir.y*1.35+0.06,0.0,1.0);vec3 col=mix(horizonColor,topColor,pow(h,0.72));vec2 cell=floor(vec2(atan(dir.z,dir.x)*260.0,asin(clamp(dir.y,-1.0,1.0))*140.0));float star=step(0.9976,hash(cell))*smoothstep(0.15,0.45,h)*starStrength;col+=vec3(0.72,0.86,1.0)*star;gl_FragColor=vec4(col,1.0);}'
    }));
    this.skyDome.frustumCulled=false;this.skyDome.renderOrder=-10;scene.add(this.skyDome);
    this.apply();
    this.rain.visible=this.rainLevel>0;this.rain.material.opacity=.3*this.rainLevel;
    this.snow.visible=this.snowLevel>0;this.snow.material.opacity=.9*this.snowLevel;
    this.rippleGroup.visible=this.rainLevel>0;
  }
  resetRain(i,initial=false){
    let x,z;do{const ux=Math.random()-.5,uz=Math.random()-.5;x=ux*34;z=uz*34;}while(x*x+z*z<4.8);
    const y=initial?Math.random()*18:14+Math.random()*5;
    const n=i*6,length=.7+Math.random()*.55;
    this.rainPositions[n]=x;this.rainPositions[n+1]=y;this.rainPositions[n+2]=z;
    this.rainPositions[n+3]=x-.16;this.rainPositions[n+4]=y-length;this.rainPositions[n+5]=z;
  }
  resetSnow(i,initial=false){
    const n=i*3;this.snowPositions[n]=(Math.random()-.5)*32;this.snowPositions[n+1]=initial?Math.random()*16:13+Math.random()*4;this.snowPositions[n+2]=(Math.random()-.5)*32;
  }
  setTime(hour){this.time=THREE.MathUtils.clamp(Number(hour)||0,0,23.999);this.lastAppliedMinute=-1;this.apply();this.save();}
  setWeather(weather){if(!WEATHER.includes(weather))return;this.weather=weather;this.weatherHold=2+Math.random()*3;this.lastAppliedMinute=-1;this.apply();this.save();}
  setAutoWeather(enabled){this.autoWeather=!!enabled;if(this.autoWeather)this.weatherHold=2+Math.random()*3;this.save();}
  pickWeather(){
    const night=this.time<6||this.time>=19;
    const pool=night?[['rain',4],['fog',2.2],['clear',2],['snow',1.1]]:[['clear',4.4],['rain',2.6],['fog',1.4],['snow',1]];
    const options=pool.filter(([kind])=>kind!==this.weather);
    let total=options.reduce((sum,[,weight])=>sum+weight,0),roll=Math.random()*total;
    const next=options.find(([,weight])=>{roll-=weight;return roll<=0;})?.[0]||options[0][0];
    this.setWeather(next);
    this.weatherHold=2+Math.random()*3;
  }
  save(){localStorage.setItem('ns_world_time',String(this.time));localStorage.setItem('ns_world_day',String(this.day));localStorage.setItem('ns_world_weather',this.weather);localStorage.setItem('ns_world_auto_weather',this.autoWeather?'1':'0');}
  apply(){
    const h=this.time,day=smooth(5,7.4,h)*(1-smooth(16.8,19.2,h));
    this.daylight=day;
    this.sun.shadow.autoUpdate=this.allowShadows&&day>.18;
    const sunrise=Math.max(0,1-Math.abs(h-6.3)/2.3),sunset=Math.max(0,1-Math.abs(h-18.2)/2.5),twilight=Math.max(sunrise,sunset);
    const sky=new THREE.Color('#050b19').lerp(new THREE.Color('#93c2df'),day*.8).lerp(new THREE.Color('#d87955'),twilight*.32);
    const ground=new THREE.Color('#080e19').lerp(new THREE.Color('#3f5059'),day*.72);
    if(this.weather==='fog'){sky.lerp(new THREE.Color('#a0a9ad'),.48);ground.lerp(new THREE.Color('#78858a'),.55);}
    if(this.weather==='rain'){sky.multiplyScalar(.68);ground.multiplyScalar(.82);}
    if(this.weather==='snow'){sky.lerp(new THREE.Color('#a8c8dc'),.3);ground.lerp(new THREE.Color('#9eabb4'),.35);}
    this.scene.background.copy(sky);
    this.skyUniforms.topColor.value.copy(sky).lerp(new THREE.Color('#132238'),.62*(1-day*.72)).multiplyScalar(.94+day*.1);
    this.skyUniforms.horizonColor.value.copy(sky).lerp(new THREE.Color('#37536b'),.52*(1-day*.65)).lerp(new THREE.Color('#4a3040'),(1-day)*.3).multiplyScalar(this.weather==='rain'?1.12:1);
    this.skyUniforms.starStrength.value=(1-day)*(this.weather==='clear'?.9:this.weather==='rain'?.22:.45);
    if(this.scene.fog){this.scene.fog.color.copy(sky).lerp(this.skyUniforms.horizonColor.value,.45);this.scene.fog.density=this.weather==='fog'?.027:this.weather==='rain'?.014:this.weather==='snow'?.011:.0065+(1-day)*.003;}
    this.hemi.color.copy(new THREE.Color('#a8c9e5').lerp(new THREE.Color('#e4d7c0'),day*.55));
    this.hemi.groundColor.copy(ground);
    const weatherDay=this.weather==='fog'?.58:this.weather==='rain'?.72:this.weather==='snow'?.86:1;
    this.baseHemiIntensity=.55+day*.78*weatherDay;
    this.hemi.intensity=this.baseHemiIntensity;
    const angle=(h/24)*Math.PI*2-Math.PI/2;
    this.sun.position.set(Math.cos(angle)*34,Math.max(3,Math.sin(angle)*42),-18);
    this.sunOffset=this.sun.position.clone();
    this.sun.intensity=.1+day*1.75*(this.weather==='fog'?.35:this.weather==='rain'?.58:this.weather==='snow'?.72:1);
    this.sun.color.set(this.weather==='snow'?'#dcecff':this.weather==='rain'||this.weather==='fog'?'#a9bac9':twilight>.25?'#ffbd88':'#b8d8ff');
    // Neon spill follows the clock: full strength at night, a third at noon.
    const nightFactor=.3+.7*(1-day);
    for(const entry of this.nightLights)entry.light.intensity=entry.base*nightFactor;
    // Street-lamp halos are night atmosphere, not permanent floating orbs.
    for(const entry of this.nightHalos)entry.sprite.material.opacity=entry.base*(.08+.92*(1-day));
    this.wetTarget=this.weather==='rain'?1:this.weather==='snow'?.5:this.weather==='fog'?.72:0;
    // The prefiltered neon environment should not tint wet asphalt cyan under
    // a midday sky; keep it strongest after dark.
    this.scene.environmentIntensity=.68*(1-day*.55);
    this.sunVisual.visible=day>.04&&this.time>5&&this.time<20.2;this.sunDisc.material.color.set(twilight>.2?'#ffcf91':'#fff0b3');
    // In overcast weather the sun is a diffuse cloud glow, not a hard disc.
    this.sunGlow.material.opacity=this.weather==='rain'?.42:this.weather==='snow'?.55:.92;
    this.sunDisc.visible=this.weather!=='rain'&&this.weather!=='snow';
  }
  update(dt,center){
    if(dt>0&&Number.isFinite(dt)){
      this.time+=dt/this.timeScale;
      while(this.time>=24){this.time-=24;this.day++;}
      if(this.autoWeather){
        this.weatherHold-=dt/60;
        if(this.weatherHold<=0)this.pickWeather();
      }
      const minute=Math.floor(this.time*60);
      if(minute!==this.lastAppliedMinute){this.lastAppliedMinute=minute;this.apply();}
      this.persistTimer+=dt;
      if(this.persistTimer>=5){this.persistTimer=0;this.save();}
      if(!this.isTestMode&&this.rainLevel>.45&&(this.time<6.8||this.time>18.2)){
        this.lightningCooldown-=dt;
        if(this.lightningCooldown<=0){
          this.flash=.34;
          this.lightningCooldown=16+Math.random()*26;
          this.onLightning?.();
        }
      }
    }
    if(center&&this.sunOffset){
      this.sun.target.position.set(Math.round(center.x*4)/4,0,Math.round(center.z*4)/4);
      this.sun.position.copy(this.sunOffset).add(this.sun.target.position);
    }
    this.flash=Math.max(0,this.flash-(dt||0)*2.3);
    const flicker=this.flash>0?this.flash*(1.25+.9*Math.sin(performance.now()*.055)):0;
    this.lightningLight.intensity=flicker*2.8;
    if(this.hemi)this.hemi.intensity=this.baseHemiIntensity+flicker*.55;
    // The road dries out under clear skies: puddles fade and asphalt reflections
    // soften instead of staying mirror-wet on a sunny noon.
    this.wetness=THREE.MathUtils.damp(this.wetness,this.wetTarget,2.1,(dt||0));
    if(this.puddleMaterial){
      this.puddleMaterial.opacity=this.puddleBaseOpacity*this.wetness;
      for(const puddle of this.puddles)puddle.visible=this.wetness>.03;
    }
    if(this.asphalt){this.asphalt.envMapIntensity=.55+1.15*this.wetness;this.asphalt.roughness=.33+.17*(1-this.wetness);}
    // Rain and snow fade in/out over roughly a second instead of popping when
    // the schedule flips the weather.
    this.rainLevel=THREE.MathUtils.damp(this.rainLevel,this.weather==='rain'?1:0,3.6,dt||0);
    this.snowLevel=THREE.MathUtils.damp(this.snowLevel,this.weather==='snow'?1:0,3.6,dt||0);
    this.rain.visible=this.rainLevel>.01;this.rain.material.opacity=.3*this.rainLevel;
    this.snow.visible=this.snowLevel>.01;this.snow.material.opacity=.9*this.snowLevel;
    this.rippleGroup.visible=this.rainLevel>.04;
    this.camera.getWorldPosition(this.skyDome.position);
    if(this.sunVisual.visible){const forward=new THREE.Vector3(0,0,-1).applyQuaternion(this.camera.quaternion).normalize();const up=new THREE.Vector3(0,1,0).applyQuaternion(this.camera.quaternion).normalize();const side=new THREE.Vector3().crossVectors(forward,up).normalize();const azimuth=Math.atan2(this.sunOffset.x,-this.sunOffset.z);this.sunVisual.position.copy(this.camera.position).addScaledVector(forward,62).addScaledVector(up,13).addScaledVector(side,Math.sin(azimuth)*5);this.sunVisual.quaternion.copy(this.camera.quaternion);}
    if(this.rainLevel>.01){
      for(let i=0;i<this.rainCount;i++){const n=i*6;this.rainPositions[n]+=dt*1.1;this.rainPositions[n+1]-=dt*25;this.rainPositions[n+3]+=dt*1.1;this.rainPositions[n+4]-=dt*25;if(this.rainPositions[n+1]<0)this.resetRain(i);}
      this.rain.position.set(center?.x||0,0,center?.z||0);this.rain.geometry.attributes.position.needsUpdate=true;
    }
    if(this.rippleGroup.visible){
      const px=center?.x||0,pz=center?.z||0;
      for(const ripple of this.ripples){
        ripple.age+=dt;
        if(ripple.age>ripple.life){
          ripple.age=0;ripple.life=.55+Math.random()*.55;
          const angle=Math.random()*Math.PI*2,radius=2+Math.random()*11;
          ripple.mesh.position.set(px+Math.cos(angle)*radius,.115,pz+Math.sin(angle)*radius);
        }
        const t=Math.min(1,ripple.age/ripple.life);
        ripple.mesh.scale.setScalar(.55+t*1.1);
        ripple.mesh.material.opacity=(1-t)*.3*this.rainLevel;
      }
    }
    if(this.snowLevel>.01){
      for(let i=0;i<this.snowCount;i++){const n=i*3;this.snowPositions[n]+=Math.sin(performance.now()*.0005+i)*dt*.22;this.snowPositions[n+1]-=dt*(.7+(i%7)*.12);if(this.snowPositions[n+1]<0)this.resetSnow(i);}
      this.snow.position.set(center?.x||0,0,center?.z||0);this.snow.geometry.attributes.position.needsUpdate=true;
    }
  }
  dispose(){this.scene.remove(this.rain,this.snow,this.rippleGroup,this.sunVisual,this.skyDome);this.sunDisc.geometry.dispose();this.sunDisc.material.dispose();this.sunGlow.material.map?.dispose();this.sunGlow.material.dispose();this.skyDome.geometry.dispose();this.skyDome.material.dispose();this.rain.geometry.dispose();this.rain.material.dispose();this.snow.geometry.dispose();this.snow.material.dispose();for(const ripple of this.ripples){ripple.mesh.material.dispose();}this.ripples[0]?.mesh.geometry.dispose();}
}
