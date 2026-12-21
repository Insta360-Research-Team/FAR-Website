import "./panorama.js";
import "./replay.js";
import "./research.js";
import { createTrajectory } from "./trajectory.js";
// Keep affiliations inline where there is room and accessible on compact screens.
const affiliations = document.getElementById('institutions');
const showAffiliations = document.querySelector('.equal-contribution button');
const compact = matchMedia('(max-width: 1023px), (max-height: 679px)');
function layoutCredits() {
  const compactCredits = compact.matches && 'popover' in affiliations;
  affiliations.toggleAttribute('popover', compactCredits);
  showAffiliations.hidden = !compactCredits;
}
compact.addEventListener('change', layoutCredits);
layoutCredits();

// FAR interactive reconstruction viewer. Local assets only; no analytics or remote requests.
import {WebGLRenderer, Scene, PerspectiveCamera, LinearSRGBColorSpace} from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {captureAt,loadClouds,pointCloud,sceneAsset} from './clouds.js';

const ids=['neuschwanstein','eiffel','pisa','pantheon','colosseum','fushimi'];
const selected=new URLSearchParams(location.search).get('scene');
const initial=ids.includes(selected)?selected:ids[0];
const $ = id => document.getElementById(id);
const canvas = $('view'), stage = $('stage');
const ui = {
  play: $('play'), slider: $('frame'), step: $('step-label'), status: $('status'),
  reset: $('reset'), scenes: $('choices'), title: $('scene-title'),
};

const options=document.getElementById('run').options;
const scenes=new Map(Array.from(options,option=>[option.value,option]));
let renderer;
try {
  renderer = new WebGLRenderer({canvas, antialias:true, powerPreference:'high-performance'});
} catch {
  document.body.classList.add('static');
  ui.status.hidden=true;
}
function selectScene(id){
  const option=scenes.get(id);
  for(const button of ui.scenes.children)button.setAttribute('aria-pressed',String(button.dataset.scene===id));
  ui.title.textContent=option.text;
  stage.style.backgroundImage='url('+sceneAsset(option,'gt-'+option.dataset.captures+'.webp')+')';
  if(renderer)loadScene(option);
}
for(const id of ids){
  const option=scenes.get(id);
  const button=document.createElement('button');
  button.dataset.scene=id;
  button.innerHTML='<img alt="" src="'+sceneAsset(option,'thumb.webp')+'">'+option.text;
  button.onclick=()=>{
    const url=new URL(location.href);
    url.searchParams.set('scene',id);
    url.hash='';
    history.replaceState(null,'',url);
    selectScene(id);
  };
  ui.scenes.appendChild(button);
}

let cur=null, dirty=true, playing=false, lastStep=0, request;
let loadScene;
if(renderer){
renderer.outputColorSpace = LinearSRGBColorSpace;   // colors are stored display-referred; show them as-is

renderer.setClearColor(0x15191c, 1);

const scene = new Scene();
const trajectory = createTrajectory(scene, () => dirty = true);
const camera = new PerspectiveCamera(30, 1, 0.1, 1e5);
camera.up.set(0, 0, 1);                              // data are ENU, z up
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.enableZoom=false;
controls.dampingFactor = 0.12;
controls.screenSpacePanning = true;


canvas.addEventListener('webglcontextrestored',()=>dirty=true);

function resize() {
  const w = stage.clientWidth, h = stage.clientHeight;
  renderer.setPixelRatio(Math.min(devicePixelRatio,2,Math.sqrt(4000000/(w*h))));
  renderer.setSize(w, h, false);
  if (cur) cur.pts.material.userData.setPixelRatio?.(renderer.getPixelRatio());
  trajectory.fit(w);
  camera.aspect = w / Math.max(h, 1);
  camera.clearViewOffset();
  // Reserve the left side for the introduction in the opening view.
  if (!stage.closest('.full') && matchMedia('(min-width:821px), (max-height:560px) and (orientation:landscape)').matches)
    camera.setViewOffset(w, h, -w * .18, 0, w, h);
  if (cur) updateFov();
  camera.updateProjectionMatrix();
  dirty = true;
}
new ResizeObserver(resize).observe(stage);

loadScene=async option=>{
  request?.abort();
  request=new AbortController();
  const {signal}=request;
  const asset=file=>sceneAsset(option,file);
  setPlaying(false);
  ui.status.hidden=false;
  ui.status.textContent='Loading 3D…';
  ui.slider.disabled=ui.play.disabled=true;
  try{
    const [source,timeline]=await Promise.all([
      loadClouds(asset,signal,true),
      fetch(asset('timeline.json'),{signal}).then(response=>response.json())
    ]);
    if(signal.aborted)return;
    if(cur){
      scene.remove(cur.pts);
      cur.pts.geometry.dispose();
      cur.pts.material.dispose();
    }
    const pts=pointCloud(source);
    pts.material.userData.setPixelRatio?.(renderer.getPixelRatio());
    scene.add(pts);
    const m=source.meta;
    const distance=camera.position.fromArray(m.eye).distanceTo(controls.target.fromArray(m.target));
    camera.near=distance/200;
    camera.far=distance*30;
    controls.minDistance=distance*.25;
    controls.maxDistance=distance*3;
    cur={m,pts,timeline,k:0};
    trajectory.setPath(m.path,distance*.037,distance*.0012,1.7);
    trajectory.fit(stage.clientWidth);
    resetView();
    ui.slider.max=timeline.frames-1;
    ui.slider.disabled=ui.play.disabled=false;
    ui.status.hidden=true;
    setFrame(0);
    setPlaying(!matchMedia('(prefers-reduced-motion:reduce), (max-width:820px)').matches);
  }catch(error){
    if(!signal.aborted)ui.status.textContent='3D unavailable · Showing the final GT map';
  }
};

function updateFov(){
  const fit=matchMedia('(max-width:820px)').matches?1.12:1.35;
  camera.fov=30*Math.max(1,fit/camera.aspect);
}
function resetView(){
  if(!cur)return;
  cur.manualView=false;
  controls.autoRotate=false;
  controls.enableDamping=false;
  controls.update();
  controls.enableDamping=true;
  camera.position.fromArray(cur.m.eye);
  controls.target.fromArray(cur.m.target);
  updateFov();
  camera.updateProjectionMatrix();
  controls.update();
  dirty=true;
}

// ---------- playback ----------
function setFrame(k) {
  if (!cur) return;
  const m = cur.timeline;
  k = Math.max(0, Math.min(m.frames - 1, k | 0));
  cur.k = k;
  if (k === m.frames - 1) cur.finish = performance.now();
  const capture=captureAt(m,k);
  cur.pts.geometry.setDrawRange(0,cur.m.gt.prefix[capture]);
  trajectory.setEnd(k);
  ui.slider.value = String(k);
  ui.slider.style.setProperty('--progress',100*k/(m.frames-1)+'%');
  const totalSeconds = Math.round(m.duration_s ?? m.frames / m.fps);
  const seconds = k === m.frames - 1 ? totalSeconds : Math.floor(k / m.fps);
  const fmt = s => '0:' + String(s).padStart(2, '0');
  ui.step.textContent = `${fmt(seconds)} / ${fmt(totalSeconds)}`;
  ui.slider.setAttribute('aria-valuetext', ui.step.textContent);
  dirty = true;
}

function setPlaying(p) {
  playing = p && !!cur;
  if (playing && cur && cur.k >= cur.timeline.frames - 1) setFrame(0);
  ui.play.textContent = playing ? 'Pause' : 'Play';
  ui.play.setAttribute('aria-pressed', String(playing));
  lastStep = performance.now();
}

ui.play.addEventListener('click', () => setPlaying(!playing));
ui.slider.addEventListener('input', () => { setPlaying(false); setFrame(+ui.slider.value); });
ui.reset.addEventListener('click', resetView);
window.addEventListener('keydown', e => {
  if (!cur || !visible || ui.slider.disabled || e.target.closest('select, button, input[type=range]') && e.key.startsWith('Arrow')) return;
  if (e.key === ' ' && e.target === document.body) { e.preventDefault(); setPlaying(!playing); }
  else if (e.key === 'ArrowRight') { setPlaying(false); setFrame(cur.k + 1); }
  else if (e.key === 'ArrowLeft') { setPlaying(false); setFrame(cur.k - 1); }
});
controls.addEventListener('change', () => { dirty = true; });


const viewer=$('viewer');
function expand(full){
  viewer.classList.toggle('full',full);
  document.querySelector('.reading').inert=full;
  $('expand').focus({preventScroll:true});
  controls.enableZoom=full;
  resize();
  $('expand').setAttribute('aria-pressed',String(full));
}
$('expand').onclick=()=>expand(!viewer.classList.contains('full'));
addEventListener('keydown',e=>{if(e.key==='Escape' && viewer.classList.contains('full'))expand(false)});
// A manual orbit takes over the camera, never the reconstruction clock.
controls.addEventListener('start', () => {
  if (cur) cur.manualView = true;
  controls.autoRotate = false;
});
let visible=false, animationFrame;
new IntersectionObserver(([entry])=>{
  visible=entry.isIntersecting;
  cancelAnimationFrame(animationFrame);
  if(visible)animationFrame=requestAnimationFrame(tick);
  lastStep=performance.now();
}).observe(stage);
function tick(now){
  if(!visible)return;
  animationFrame=requestAnimationFrame(tick);
  if(playing && cur && now-lastStep>=1000/cur.timeline.fps){
    const steps=Math.min(4,Math.floor((now-lastStep)*cur.timeline.fps/1000));
    lastStep=Math.max(now-1000/cur.timeline.fps,lastStep+steps*1000/cur.timeline.fps);
    if(cur.k>=cur.timeline.frames-1){
      if (now - cur.finish > 1800) {
        if (!cur.manualView) resetView();
        setFrame(0);
      }
    }
    else setFrame(cur.k+steps);
  }
  controls.autoRotate = playing && !cur.manualView && !matchMedia('(prefers-reduced-motion: reduce)').matches;
  controls.autoRotateSpeed=1.25;
  controls.update(Math.min(.08,(now-(tick.last||now))/1000));
  tick.last=now;
  if(dirty){
    renderer.render(scene,camera);
    dirty=false;
  }
}
resize();
}
selectScene(initial);
