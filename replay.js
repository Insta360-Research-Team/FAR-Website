import {captureAt,sceneAsset} from './clouds.js';
import {createComparison} from './comparison.js';
const $replay = id => document.getElementById(id);
const panel=document.querySelector('#replay .triptych'), seek=$replay('seek'), advance=$replay('advance'), run=$replay('run');
const video=$replay('flight-video'), overlay=$replay('overlay');
const comparison=createComparison(overlay);
const autoplay=()=>!matchMedia('(prefers-reduced-motion:reduce)').matches;
let timeline, controller, videoURL, videoRequest;
let active=false, inView=false, changingVideo=false;
let currentCapture, currentStep, requestID=0;

const replayAsset=file=>sceneAsset(run.selectedOptions[0],file);
function updateFrame(frame){
  const last=timeline.frames-1;
  frame=Math.max(0,Math.min(last,frame|0));
  seek.value=frame;
  seek.style.setProperty('--progress',frame/last*100+'%');
  const capture=captureAt(timeline,frame), step=timeline.mapSteps[frame];
  comparison.setFrame(frame,capture,step);
  const seconds=frame===last?timeline.duration_s:Math.floor(frame/timeline.fps);
  $replay('counter').value='0:'+String(seconds).padStart(2,'0')+' / 0:'+timeline.duration_s;
  seek.setAttribute('aria-valuetext',$replay('counter').value);
  if(capture===currentCapture && step===currentStep)return;
  currentCapture=capture;
  currentStep=step;
  loadCapture(capture,step);
}
const depthImage=$replay('flight-depth'), depthStatus=$replay('depth-status');
const depthURL=step=>replayAsset('depth-'+step+'.webp');

async function loadCapture(capture,step){
  const id=++requestID;
  $replay('capture-error').textContent='';
  if(!step || !timeline.captureValid[step-1]){
    depthImage.removeAttribute('src');
    depthStatus.textContent=step?'Depth unavailable':'Initializing…';
  }else{
    const image=new Image();
    image.src=depthURL(step);
    try{
      await image.decode();
    }catch{
      if(id===requestID){
        playReplay(false);
        depthImage.removeAttribute('src');
        depthStatus.textContent='Depth unavailable';
        $replay('capture-error').textContent='Capture unavailable. Select another frame.';
      }
      return;
    }
    if(id!==requestID)return;
    depthImage.src=image.src;
    depthStatus.textContent='';
  }
  for(const [,start] of timeline.anchors.slice(capture,capture+2)){
    const next=timeline.mapSteps[start];
    if(next && next!==step && timeline.captureValid[next-1])new Image().src=depthURL(next);
  }
}
function syncVideo(time){
  if(timeline && !changingVideo && !video.seeking && video.readyState>=2){
    updateFrame(Math.floor(time*timeline.fps+.0001));
  }
}
function presented(_,data){
  if(changingVideo || !timeline)return;
  if(!video.paused)syncVideo(data.mediaTime);
  videoRequest=video.requestVideoFrameCallback(presented);
}
video.onseeked=()=>syncVideo(video.currentTime);
video.onended=()=>{if(timeline && video.ended){updateFrame(timeline.frames-1);playReplay(false)}};
function videoFailed(){
  changingVideo=false;
  playReplay(false);
  $replay('capture-error').textContent='Flight video unavailable.';
}
video.onerror=()=>{if(video.error && timeline)videoFailed()};

// Static preview servers can ignore Range. Keep just the current flight as
// a seekable blob in that case. Range-capable hosts stream normally.
async function loadVideo(src,signal){
  try{
    const response=await fetch(src,{headers:{Range:'bytes=0-1'},signal});
    if(!response.ok)throw new Error('Video unavailable');
    const blob=response.status===206?null:await response.blob();
    if(signal.aborted)return;
    videoURL=blob?URL.createObjectURL(blob):src;
    video.preload='auto';
    video.src=videoURL;
    video.currentTime=(+seek.value+.1)/timeline.fps;
    if(video.requestVideoFrameCallback)videoRequest=video.requestVideoFrameCallback(presented);
    else video.ontimeupdate=()=>syncVideo(video.currentTime);
    changingVideo=false;
    playReplay(active);
  }catch{
    if(!signal.aborted)videoFailed();
  }
}
function playReplay(on){
  active=on;
  advance.textContent=on?'Pause':'Play';
  if(!on || !inView || !timeline){video.pause();return}
  if(changingVideo)return;
  if(+seek.value===timeline.frames-1)video.currentTime=0;
  const {signal}=controller;
  video.play().catch(error=>{if(!signal.aborted && error.name!=='AbortError')playReplay(false)});
}
advance.onclick=()=>playReplay(!active);
seek.oninput=()=>{
  playReplay(false);
  if(!timeline)return;
  const frame=+seek.value;
  if(!changingVideo)video.currentTime=(frame+.1)/timeline.fps;
  updateFrame(frame);
};
async function startRun(){
  controller?.abort();
  controller=new AbortController();
  const {signal}=controller;
  playReplay(false);
  changingVideo=true;
  timeline=currentCapture=currentStep=null;
  ++requestID;
  if(videoRequest)video.cancelVideoFrameCallback(videoRequest);
  video.removeAttribute('src');
  video.load();
  if(videoURL?.startsWith('blob:'))URL.revokeObjectURL(videoURL);
  videoURL=null;
  depthImage.removeAttribute('src');
  $replay('capture-error').textContent='';
  depthStatus.textContent='';
  $replay('replay-summary').textContent='Loading flight replay…';
  seek.disabled=advance.disabled=true;
  comparison.load(replayAsset);
  try{
    const response=await fetch(replayAsset('timeline.json'),{signal});
    if(!response.ok)throw new Error('Timeline unavailable');
    const data=await response.json();
    if(signal.aborted)return;
    timeline=data;
    $replay('replay-summary').textContent=`${run.selectedOptions[0].text} · Video interpolated between ${data.anchors.length} simulated captures.`;
    seek.max=data.frames-1;
    seek.disabled=advance.disabled=false;
    updateFrame(0);
    playReplay(autoplay());
    loadVideo(replayAsset('erp.mp4'),signal);
  }catch(error){
    if(signal.aborted)return;
    changingVideo=false;
    $replay('replay-summary').textContent='Flight replay unavailable for this scene.';
    console.warn(error);
  }
}
// Both layouts read the dataset and scene order from the grouped menu.
const cards=[];
function choose(index){
  const next=(index+run.length)%run.length;
  if(next===run.selectedIndex && timeline && !video.error)return;
  run.selectedIndex=next;
  run.dispatchEvent(new Event('change'));
}
function markSelection(){
  $replay('run-dataset').textContent=run.selectedOptions[0].parentElement.label;
  for(const card of cards)card.setAttribute('aria-pressed',String(card.dataset.value===run.value));
}
for(const option of run.options){
  const card=document.createElement('button');
  card.type='button';
  card.dataset.value=option.value;
  card.innerHTML='<img loading="lazy" alt="" src="'+sceneAsset(option,'thumb.webp')+'"><span>'+option.text+'</span>';
  card.onclick=()=>choose(option.index);
  $replay(option.parentElement.dataset.cards).appendChild(card);
  cards.push(card);
}
markSelection();
$replay('previous-run').onclick=()=>choose(run.selectedIndex-1);
$replay('next-run').onclick=()=>choose(run.selectedIndex+1);
run.onchange=()=>{markSelection();startRun()};
new IntersectionObserver(([entry])=>{
  inView=entry.intersectionRatio>=.15;
  if(inView&&!controller)startRun();
  else playReplay(active);
},{threshold:.15}).observe(panel);
