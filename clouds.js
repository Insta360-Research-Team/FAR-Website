import {BufferGeometry, BufferAttribute, Points, PointsMaterial, CanvasTexture, LinearFilter} from 'three';

let roundTexture;
function roundPointTexture(){
  if(roundTexture)return roundTexture;
  const size=64, canvas=document.createElement('canvas');
  canvas.width=canvas.height=size;
  const ctx=canvas.getContext('2d');
  const gradient=ctx.createRadialGradient(size/2,size/2,0,size/2,size/2,size/2);
  gradient.addColorStop(0,'rgba(255,255,255,1)');
  gradient.addColorStop(.55,'rgba(255,255,255,1)');
  gradient.addColorStop(.85,'rgba(255,255,255,.85)');
  gradient.addColorStop(1,'rgba(255,255,255,0)');
  ctx.fillStyle=gradient;
  ctx.fillRect(0,0,size,size);
  roundTexture=new CanvasTexture(canvas);
  roundTexture.minFilter=roundTexture.magFilter=LinearFilter;
  roundTexture.generateMipmaps=false;
  return roundTexture;
}

function roundPointMaterial(meta){
  const scale=meta.pointScale??2;
  const minPx=meta.pointMinPx??1.4, maxPx=meta.pointMaxPx??5;
  const material=new PointsMaterial({
    size:meta.voxel*scale, vertexColors:true, map:roundPointTexture(),
    alphaTest:.35, sizeAttenuation:false
  });
  // Clamp the projected point diameter in device pixels so distant clouds keep
  // coverage and close views stay detailed instead of growing into square blobs.
  const uniforms={uMinSize:{value:minPx},uMaxSize:{value:maxPx}};
  material.userData.setPixelRatio=ratio=>{
    uniforms.uMinSize.value=minPx*ratio;
    uniforms.uMaxSize.value=maxPx*ratio;
  };
  material.onBeforeCompile=shader=>{
    shader.uniforms.uMinSize=uniforms.uMinSize;
    shader.uniforms.uMaxSize=uniforms.uMaxSize;
    shader.vertexShader=shader.vertexShader
      .replace('uniform float size;','uniform float size;\nuniform float uMinSize;\nuniform float uMaxSize;')
      .replace('gl_PointSize = size;',
        'gl_PointSize = clamp( size * scale / max( 0.001, - mvPosition.z ), uMinSize, uMaxSize );');
  };
  return material;
}

export function sceneAsset(option, file){
  return 'assets/replay/'+option.value+'/'+file+'?v='+option.dataset.version;
}

export function captureAt(timeline,frame){
  let capture=timeline.anchors[0][0];
  for(const [cap,start] of timeline.anchors){
    if(start>frame)break;
    capture=cap;
  }
  return capture;
}

async function read(url, signal, headers){
  const response=await fetch(url,{signal,headers});
  if(!response.ok)throw new Error('Map unavailable');
  return response;
}

// XYZ (uint16), RGB (uint8) and alignment padding for each side, GT first.
function bytes(side){
  const count=side.prefix.at(-1);
  return count*9+count%2;
}

export async function loadClouds(asset, signal, gtOnly=false){
  const meta=await (await read(asset('comparison.json'),signal)).json();
  const size=bytes(meta.gt);
  const headers=gtOnly?{Range:'bytes=0-'+(size-1)}:undefined;
  const response=await read(asset('comparison.bin'),signal,headers);
  const bin=await response.arrayBuffer();
  const expected=gtOnly && response.status===206?size:size+bytes(meta.prediction);
  const frames=meta.frames??600;
  if(bin.byteLength!==expected || meta.path.length!==frames || meta.gt.prefix[0]!==0 || meta.prediction.prefix[0]!==0){
    throw new Error('Inconsistent comparison data');
  }
  return {meta,bin};
}

export function pointCloud({meta,bin}, prediction=false){
  const side=prediction?meta.prediction:meta.gt;
  const offset=prediction?bytes(meta.gt):0;
  const count=side.prefix.at(-1);
  const geometry=new BufferGeometry();
  geometry.setAttribute('position',new BufferAttribute(new Uint16Array(bin,offset,count*3),3,true));
  geometry.setAttribute('color',new BufferAttribute(new Uint8Array(bin,offset+count*6,count*3),3,true));
  const material=meta.pointStyle==='round'
    ?roundPointMaterial(meta)
    :new PointsMaterial({size:meta.voxel*5,vertexColors:true});
  const cloud=new Points(geometry,material);
  cloud.position.fromArray(side.lo);
  cloud.scale.fromArray(side.hi).sub(cloud.position);
  cloud.frustumCulled=false;
  return cloud;
}
