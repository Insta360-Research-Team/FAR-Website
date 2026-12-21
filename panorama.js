import {WebGLRenderer, Scene, PerspectiveCamera, Mesh, MeshBasicMaterial, SphereGeometry, TextureLoader, SRGBColorSpace} from 'three';

const modal=document.querySelector('#pano-modal');
const main=document.querySelector('main');
const reduceMotion=matchMedia('(prefers-reduced-motion: reduce)');
const stage=document.querySelector('#pano-stage');
const closeButton=modal.querySelector('.pano-close');
const loader=new TextureLoader();
let initialized=false, renderer=null, scene, material, camera;
let serial=0, animation=0, lastTime=0, lastFocus=null;
let yaw=0, pitch=0, fov=80, dragging=false, lastX=0, lastY=0;

function init(){
  initialized=true;
  try{
    renderer=new WebGLRenderer({antialias:true});
  }catch{
    renderer=null;
    const note=document.createElement('p');
    note.className='pano-error';
    note.textContent='360° viewer unavailable in this browser.';
    stage.appendChild(note);
    return;
  }
  renderer.setPixelRatio(Math.min(2,devicePixelRatio));
  scene=new Scene();
  material=new MeshBasicMaterial();
  scene.add(new Mesh(new SphereGeometry(10,96,64).scale(-1,1,1),material));
  camera=new PerspectiveCamera(fov,1,.1,20);
  stage.appendChild(renderer.domElement);
  new ResizeObserver(resize).observe(stage);
}

function resize(){
  if(!renderer || !modal.classList.contains('open'))return;
  const w=stage.clientWidth, h=stage.clientHeight;
  if(!w || !h)return;
  renderer.setPixelRatio(Math.min(2,devicePixelRatio));
  renderer.setSize(w,h,false);
  camera.aspect=w/h;
  paint();
}

function paint(){
  if(!renderer)return;
  camera.fov=fov;
  camera.updateProjectionMatrix();
  camera.rotation.set(pitch,yaw,0,'YXZ');
  renderer.render(scene,camera);
}

function frame(time){
  if(!modal.classList.contains('open'))return;
  animation=requestAnimationFrame(frame);
  const dt=lastTime?Math.min(.05,(time-lastTime)/1000):0;
  lastTime=time;
  if(!dragging)yaw-=.035*dt;
  paint();
}

function open(src){
  lastFocus=document.activeElement;
  main.inert=true;
  modal.hidden=false;
  modal.classList.add('open');
  document.body.classList.add('pano-open');
  if(!initialized)init();
  yaw=0;pitch=0;fov=80;dragging=false;
  if(!renderer){
    modal.querySelector('.pano-hint').hidden=true;
    stage.style.background='#0c1016 center/contain no-repeat url('+src+')';
  }else{
    const id=++serial;
    loader.load(src,texture=>{
      if(id!==serial){texture.dispose();return;}
      texture.colorSpace=SRGBColorSpace;
      material.map?.dispose();
      material.map=texture;
      material.needsUpdate=true;
      paint();
    });
  }
  resize();
  closeButton.focus({preventScroll:true});
  cancelAnimationFrame(animation);
  lastTime=0;
  if(renderer && !reduceMotion.matches)animation=requestAnimationFrame(frame);
}

function close(){
  if(!modal.classList.contains('open'))return;
  serial++;
  cancelAnimationFrame(animation);
  dragging=false;
  modal.classList.remove('open');
  modal.hidden=true;
  main.inert=false;
  document.body.classList.remove('pano-open');
  if(lastFocus instanceof HTMLElement)lastFocus.focus({preventScroll:true});
}

document.querySelectorAll('.pano-grid button[data-pano]').forEach(btn=>{
  btn.addEventListener('click',()=>open(btn.dataset.pano));
});
closeButton.addEventListener('click',close);
modal.addEventListener('click',event=>{if(event.target===modal)close()});
document.addEventListener('keydown',event=>{
  if(event.key==='Escape' && modal.classList.contains('open')){
    event.stopPropagation();
    close();
  }
});

stage.addEventListener('pointerdown',event=>{
  if(!renderer)return;
  dragging=true;
  lastX=event.clientX;lastY=event.clientY;
  stage.setPointerCapture(event.pointerId);
});
stage.addEventListener('pointermove',event=>{
  if(!dragging || !renderer)return;
  const dx=event.clientX-lastX, dy=event.clientY-lastY;
  lastX=event.clientX;lastY=event.clientY;
  yaw+=dx*2.2/stage.clientHeight;
  pitch=Math.max(-1.45,Math.min(1.45,pitch+dy*1.5/stage.clientHeight));
  paint();
});
function endDrag(event){
  if(!dragging)return;
  dragging=false;
  if(stage.hasPointerCapture(event.pointerId))stage.releasePointerCapture(event.pointerId);
}
stage.addEventListener('pointerup',endDrag);
stage.addEventListener('pointercancel',endDrag);
stage.addEventListener('wheel',event=>{
  if(!renderer)return;
  event.preventDefault();
  fov=Math.max(35,Math.min(110,fov*Math.exp(event.deltaY*.001)));
  paint();
},{passive:false});
