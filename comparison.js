import {loadClouds, pointCloud} from './clouds.js';
import {
  WebGLRenderer, PerspectiveCamera, Scene, Vector3, BufferGeometry, BufferAttribute, LinearSRGBColorSpace, WebGLRenderTarget,
  DepthTexture, Mesh, PlaneGeometry, ShaderMaterial
} from 'three';
import { createTrajectory } from './trajectory.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

export function createComparison(panel) {
  const canvas = panel.querySelector('canvas');
  const split = panel.querySelector('[data-role="split"], #split');
  const camera = new PerspectiveCamera(30, 1, .1, 2000);
  camera.up.set(0,0,1);
  const scene = new Scene();
  // Cache each side separately so a divider drag only composites two textures.
  const mapScene = new Scene();
  const maps = [0,1].map(()=>new WebGLRenderTarget(1,1,{depthTexture:new DepthTexture(1,1)}));
  const uniforms = {
    gt: {value:maps[0].texture}, pred: {value:maps[1].texture},
    gtZ: {value:maps[0].depthTexture}, predZ: {value:maps[1].depthTexture},
    edge: {value:0}
  };
  const backdrop = new Mesh(new PlaneGeometry(2,2), new ShaderMaterial({
    uniforms,
    vertexShader: 'void main(){gl_Position=vec4(position.xy,0.,1.);}',
    fragmentShader: `
      uniform sampler2D gt, pred, gtZ, predZ;
      uniform float edge;
      void main(){
        ivec2 p = ivec2(gl_FragCoord.xy);
        bool leftSide = gl_FragCoord.x < edge;
        gl_FragColor = leftSide ? texelFetch(gt,p,0) : texelFetch(pred,p,0);
        gl_FragDepth = leftSide ? texelFetch(gtZ,p,0).r : texelFetch(predZ,p,0).r;
      }`
  }));
  backdrop.frustumCulled = false;
  scene.add(backdrop);
  const status = panel.querySelector('[data-role="map-status"], #map-status');
  const trajectory = createTrajectory(scene, invalidate);
  const expand = panel.querySelector('[data-role="map-expand"], #map-expand');
  let renderer, orbit, data, request, frame=0, capture=0, step=0, dirty=false;
  let width=0, height=0, redrawClouds=true;
  const clouds=[];
  let rotating=false;
  // Subsample across the whole observed prefix while orbiting. Never expose future captures.
  function addCloud(source,prediction){
    const cloud=pointCloud(source,prediction);
    const full=cloud.geometry, fast=new BufferGeometry();
    fast.setAttribute('position',full.attributes.position);
    fast.setAttribute('color',full.attributes.color);
    const stride=source.meta.pointStyle==='round'?2:4;
    const indices=new Uint32Array(Math.ceil(full.attributes.position.count/stride));
    for(let i=0;i<indices.length;i++)indices[i]=stride*i;
    fast.setIndex(new BufferAttribute(indices,1));
    clouds.push({cloud,full,fast,stride});
    mapScene.add(cloud);
  }

  function clear() {
    panel.classList.remove('interactive');
    for(const {cloud,full,fast} of clouds){
      mapScene.remove(cloud);
      full.dispose();
      fast.dispose();
      cloud.material.dispose();
    }
    clouds.length=0;
    trajectory.clear();
    data=null;
    frame=capture=step=0;
  }
  function invalidate(){
    redrawClouds=true;
    scheduleDraw();
  }
  function scheduleDraw(){
    if(dirty || !data)return;
    dirty=true;
    requestAnimationFrame(draw);
  }
  function resize(){
    if(!renderer || !panel.clientWidth)return;
    width=panel.clientWidth;
    height=panel.clientHeight;
    renderer.setPixelRatio(Math.min(devicePixelRatio,2,Math.sqrt(3000000/(width*height))));
    renderer.setSize(width,height,false);
    const ratio=renderer.getPixelRatio();
    for(const {cloud} of clouds)cloud.material.userData.setPixelRatio?.(ratio);
    for(const map of maps)map.setSize(canvas.width,canvas.height);
    trajectory.fit(width);
    camera.aspect=width/height;
    camera.fov=30*Math.max(1,1.15/camera.aspect);
    camera.updateProjectionMatrix();
    invalidate();
  }
  function reset(){
    if(!data)return;
    camera.position.fromArray(data.eye);
    orbit.target.fromArray(data.target);
    orbit.update();
    invalidate();
  }
  function draw(){
    dirty=false;
    if(!data)return;
    trajectory.setEnd(frame);
    if(redrawClouds){
      drawClouds();
      redrawClouds=false;
    }
    uniforms.edge.value=Math.round(canvas.width*split.valueAsNumber/100);
    renderer.render(scene,camera);
  }
  function drawClouds(){
    for(const [side,{cloud,full,fast,stride}] of clouds.entries()){
      cloud.geometry=rotating?fast:full;
      const count=side?data.prediction.prefix[step]:data.gt.prefix[capture];
      cloud.geometry.setDrawRange(0,rotating?Math.ceil(count/stride):count);
      cloud.material.size=data.pointStyle==='round'
        ?data.voxel*data.pointScale*(rotating?1.5:1)
        :data.voxel*(rotating?7:5);
      renderer.setRenderTarget(maps[side]);
      cloud.visible=true;
      clouds[1-side].cloud.visible=false;
      renderer.render(mapScene,camera);
    }
    renderer.setRenderTarget(null);
  }
  // With a narrow split, hide a label before the divider cuts it in half.
  const gtLabel = panel.querySelector('.ground-truth span');
  const predLabel = panel.querySelector('.prediction span');
  let minGT=0,maxPred=100;
  function measureLabels(){
    if(!panel.clientWidth)return;
    minGT=(gtLabel.offsetLeft+gtLabel.offsetWidth+4)*100/panel.clientWidth;
    maxPred=(predLabel.offsetLeft-4)*100/panel.clientWidth;
    fitLabels();
  }
  function fitLabels(){
    const edge=split.valueAsNumber;
    gtLabel.style.visibility = edge < minGT ? 'hidden' : '';
    predLabel.style.visibility = edge > maxPred ? 'hidden' : '';
  }
  const labels = new ResizeObserver(measureLabels);
  for(const element of [panel,gtLabel,predLabel]) labels.observe(element);
  function moveDivider(){
    fitLabels();
    panel.style.setProperty('--edge',split.value+'%');
    scheduleDraw();
  }
  split.oninput=moveDivider;
  // Capture only the narrow divider. Both map halves remain orbit targets.
  const handle=panel.querySelector('.grip');
  let dragBounds;
  handle.onpointerdown=e=>{
    dragBounds=panel.getBoundingClientRect();
    handle.setPointerCapture(e.pointerId);
    split.focus({preventScroll:true});
  };
  handle.onpointermove=e=>{
    if(!handle.hasPointerCapture(e.pointerId))return;
    split.value=100*(e.clientX-dragBounds.left)/dragBounds.width;
    moveDivider();
  };
  panel.querySelector('[data-role="map-reset"], #map-reset').onclick=reset;
  function zoom(factor){
    const delta=camera.position.clone().sub(orbit.target);
    delta.multiplyScalar(factor).clampLength(orbit.minDistance,orbit.maxDistance);
    camera.position.copy(orbit.target).add(delta);
    orbit.update();
  }
  panel.querySelector('[data-role="map-in"], #map-in').onclick=()=>zoom(.8);
  panel.querySelector('[data-role="map-out"], #map-out').onclick=()=>zoom(1.25);
  expand.hidden=!document.fullscreenEnabled;
  expand.onclick=()=>document.fullscreenElement?document.exitFullscreen():panel.requestFullscreen();
  document.addEventListener('fullscreenchange',()=>{
    const full=document.fullscreenElement===panel;
    expand.setAttribute('aria-pressed',String(full));
    if(orbit)orbit.enableZoom=full;
    resize();
  });
  function init(){
    renderer=new WebGLRenderer({canvas,antialias:true});
    renderer.outputColorSpace=LinearSRGBColorSpace;
    renderer.setClearColor(0x13171a);

    orbit=new OrbitControls(camera,canvas);
    orbit.enableZoom=false;
    orbit.minDistance=1;
    orbit.maxDistance=1e6;
    orbit.addEventListener('change',invalidate);
    orbit.addEventListener('start',()=>{rotating=true});
    orbit.addEventListener('end',()=>{rotating=false;invalidate()});
    new ResizeObserver(resize).observe(panel);
    canvas.addEventListener('webglcontextrestored',resize);
  }
  function setFrame(nextFrame,nextCapture,nextStep){
    frame=nextFrame;
    if(capture!==nextCapture || step!==nextStep)redrawClouds=true;
    capture=nextCapture;
    step=nextStep;
    if(!data)return;
    scheduleDraw();
  }
  async function load(replayAsset){
    request?.abort();
    clear();
    request=new AbortController();
    const {signal}=request;
    status.textContent='Loading 3D…';
    try{
      if(document.body.classList.contains('static')){
        status.textContent='3D unavailable';
        return;
      }
      if(!renderer)init();
      const source=await loadClouds(replayAsset,signal);
      if(signal.aborted)return;
      const {meta}=source;
      addCloud(source,false);
      addCloud(source,true);
      const distance = new Vector3().fromArray(meta.eye).distanceTo(new Vector3().fromArray(meta.target));
      orbit.minDistance=distance*.4;
      orbit.maxDistance=distance*2.6;
      camera.near=Math.max(.1,distance/200);
      camera.far=distance*30;
      camera.updateProjectionMatrix();
      trajectory.setPath(meta.path, distance * .045, distance * .00145, 2.1);
      data=meta;
      panel.classList.add('interactive');
      status.textContent='';
      resize();
      reset();
      setFrame(frame,capture,step);
    }catch(error){
      if(signal.aborted)return;
      clear();
      status.textContent='3D unavailable';
      console.warn('3D map unavailable.',error);
    }
  }
  return {load,setFrame};
}
