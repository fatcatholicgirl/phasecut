'use strict';
const $=id=>document.getElementById(id);
const clamp=(v,a,b)=>Math.min(b,Math.max(a,v));
const copy=value=>JSON.parse(JSON.stringify(value));
const icon=name=>'<svg viewBox="0 0 24 24" aria-hidden="true">'+paths[name]+'</svg>';
paths.Mosh='<path d="M3 5h12m4 0h2M6 9h15M3 13h5m4 0h7M5 17h12M3 21h6m4 0h8" stroke-width="2.6"/>';
paths.CRT='<rect x="2" y="4" width="20" height="15" rx="3"/><path d="M6 9h12M6 12h12M6 15h12M9 22h6"/>';
paths.Pixel='<path d="M3 3h8v8H3zM15 3h5v5h-5zM15 13h6v7h-6zM3 15h8v6H3z" fill="currentColor" stroke="none"/>';
function setIcon(el,name,title){
  el.innerHTML=icon(name);
  if(title)el.title=title;
  if(el.title)el.setAttribute('aria-label',el.title);
}
document.querySelectorAll('[data-i]').forEach(el=>setIcon(el,el.dataset.i));
function pressed(el,v){el.setAttribute('aria-pressed',String(v))}
function flip(el){const v=el.getAttribute('aria-pressed')!=='true';pressed(el,v);return v}
function paintRange(el){
  el.style.setProperty('--value',100*(el.value-el.min)/(el.max-el.min)+'%');
}
let timer;
function toast(msg){
  clearTimeout(timer);$('toast').textContent=msg;$('toast').hidden=false;
  timer=setTimeout(()=>$('toast').hidden=true,3400);
}
function dialog(title,html){
  $('modal').className='';
  $('modalTitle').textContent=title;$('content').innerHTML=html;
  if(!$('modal').open)$('modal').showModal();
}
function close(){ $('modal').close() }
$('close').onclick=close;
const smearStyles=[
  ['Classic','Original block tearing','M3 6h12m3 0h3M7 10h13M3 14h7m3 0h5M5 18h13'],
  ['Flow','Follow motion during playback','M2 8c8 0 7-5 14-5s6 6 2 6H9c-6 0-6 5-6 5m4 2c5-5 10 2 15-4M7 21c5-5 10 2 15-4'],
  ['Streak','Stretch pixels along a direction','M3 5h11m-6 4h13M3 13h16M8 17h5m3 0h5'],
  ['Melt','Pull uneven strips like wet paint','M4 4v9M8 4v16m4-16v10m4-10v13m4-13v5'],
  ['Bloom','Spread trails toward or away from the center','M9 9 4 4m0 4V4h4m7 5 5-5m-4 0h4v4m-5 7 5 5m0-4v4h-4m-7-5-5 5m4 0H4v-4'],
  ['Echo','Repeat offset copies of past frames','M3 5h8v14H3zM14 6h2v12h-2m5-11h2v10h-2']
];
const maxLayers=smearStyles.length;
function newLayer(smear='Classic',amount=32,block=24,feedback=42){
  return {smear,amount,block,feedback,reach:128,angle:smear==='Melt'?90:0,inward:false,enabled:true};
}
const presets={
  Clean:{mosh:false,layers:[newLayer('Classic',50)],crt:false,scan:35,rgb:4,noise:12,pixels:false,size:12},
  Glitch:{mosh:true,layers:[newLayer('Classic',58,24,48)],crt:true,scan:30,rgb:5,noise:12,pixels:false,size:12},
  VHS:{mosh:true,layers:[newLayer('Classic',12,10,25)],crt:true,scan:85,rgb:10,noise:43,pixels:false,size:10},
  '8-Bit':{mosh:false,layers:[newLayer('Classic',35,20,36)],crt:false,scan:25,rgb:3,noise:10,pixels:true,size:20}
};
const sections=[
  ['mosh','Datamosh','Mosh',[
    ['amount','Intensity',0,100,'%'],['reach','Smear length',1,384,'px'],['angle','Direction',0,359,'°'],
    ['block','Block size',4,96,'px'],['feedback','Feedback',0,100,'%']
  ]],
  ['crt','CRT Texture','CRT',[['scan','Scanlines',0,100,'%'],['rgb','RGB shift',0,24,'px'],['noise','Noise',0,100,'%']]],
  ['pixels','Pixelation','Pixel',[['size','Pixel size',2,80,'px']]]
];
let video, fileName, fileURL, rawFile, sourceDuration, thumbnails=[],peaks, demo=false;
let state={clips:[],name:'Neon Drift',audio:true,visible:true},selected=0,time=0;
let loop=true,mute=false,compare=false,snap=true,playing=false,loading=false,rendering=false;
let historyBack=[],historyNext=[],frameRequest,dirty=false,revision=0;
let displayCanvas=$('screen'),draw;
function useSoftware(reason){
  console.warn('Using software effects',reason);
  displayCanvas.replaceWith(displayCanvas.cloneNode(false));
  displayCanvas=$('screen');
  displayCanvas.onclick=()=>$('play').click();
  draw=softwareRenderer(displayCanvas);
}
function watchContext(canvas){
  canvas.addEventListener('webglcontextlost',event=>{
    event.preventDefault();
    toast('The graphics preview stopped. Restoring…');
  });
  canvas.addEventListener('webglcontextrestored',()=>{
    try{
      const gl=canvas.getContext('webgl2',{alpha:false,antialias:false,preserveDrawingBuffer:true});
      if(!gl)throw Error('WebGL unavailable');
      draw=gpuRenderer(canvas,gl);render(true);
    }catch(error){
      useSoftware(error);
      toast('Using software preview after the graphics context was lost.');
      render(true);
    }
  });
}
try{
  draw=makeRenderer(displayCanvas);
  if(displayCanvas.getContext('webgl2'))watchContext(displayCanvas);
}catch(error){
  // A failed shader compile still reserves a WebGL context on that canvas.
  useSoftware(error);
}
const clip=()=>state.clips[selected];
const lengthOf=c=>c.end-c.start;
const startOf=i=>state.clips.slice(0,i).reduce((s,c)=>s+lengthOf(c),0);
const total=()=>startOf(state.clips.length);
let fps=24;
const rate=()=>fps;
function timecode(sec,frames=true){
  const pad=v=>String(v).padStart(2,'0'), n=Math.round(sec*rate()),s=Math.floor(n/rate());
  return (frames||s>=3600?pad(Math.floor(s/3600))+':':'')+pad(Math.floor(s/60)%60)+':'+pad(s%60)+(frames?':'+pad(n%rate()):'');
}
const snapshot=()=>({state:copy(state),time,selected});
function historyButtons(){
  $('undo').disabled=!historyBack.length;$('redo').disabled=!historyNext.length;
}
function save(before=snapshot()){
  historyBack.push(before);
  if(historyBack.length>80)historyBack.shift();
  historyNext=[];dirty=true;historyButtons();
}
function restore(from,to){
  if(!from.length||rendering)return;
  pause();to.push(snapshot());
  ({state,time,selected}=from.pop());dirty=true;
  historyButtons();syncCrop();refresh();seek(time);
}
$('undo').onclick=()=>restore(historyBack,historyNext);
$('redo').onclick=()=>restore(historyNext,historyBack);
function applyPreset(name){
  if(!clip())return;
  save();clip().fx=copy(presets[name]);clip().activeLayer=0;syncEffects();changed();
}
function changed(){
  if(compare)toggleCompare();
  updatePreset();
  // While playing, let the next frame pick up edits without discarding trails.
  if(!playing)render(true);
}
function updatePreset(){
  for(const el of $('presets').children)
    pressed(el,!!clip() && JSON.stringify(clip().fx)===JSON.stringify(presets[el.dataset.key]));
}
const currentLayer=()=>clip().fx.layers[clip().activeLayer];
let addingLayer=false;
function editStack(edit){
  if(!clip())return;
  save();
  edit(clip().fx.layers,clip().activeLayer);
  syncEffects();changed();
}
function editParam(key,id,value){
  const fx=clip().fx;
  fx[key]=true;
  const target=key==='mosh'?currentLayer():fx;
  if(key==='mosh')target.enabled=true;
  target[id]=value;
  syncEffects();changed();
}
function editBloom(inward){
  if(!clip())return;
  save();editParam('mosh','inward',inward);
}
function appendLayer(layers,smear){
  // Start later passes gently so stacking all styles preserves some detail.
  const initialStrength=Math.max(16,36-4*layers.length);
  clip().fx.mosh=true;
  clip().activeLayer=layers.push(newLayer(smear,initialStrength))-1;
}
function stackAll(){
  if(!clip())return;
  editStack(layers=>{
    clip().fx.mosh=true;
    for(const layer of layers)layer.enabled=true;
    for(const [name] of smearStyles){
      if(!layers.some(layer=>layer.smear===name))appendLayer(layers,name);
    }
  });
}
function chooseStyle(smear){
  if(!clip())return;
  if(addingLayer){
    if(clip().fx.layers.length>=maxLayers)return;
    editStack(layers=>appendLayer(layers,smear));
  }else{
    const layer=currentLayer();
    if(layer.smear===smear&&clip().fx.mosh&&layer.enabled)return;
    editStack(()=>{
      clip().fx.mosh=layer.enabled=true;
      if(layer.smear!==smear)layer.angle=smear==='Melt'?90:0;
      layer.smear=smear;
    });
  }
}
function syncStack(fx,active,adding=false){
  addingLayer=adding;
  const list=$('layerList'),layers=fx.layers;
  $('layerCount').textContent=layers.length+' / '+maxLayers;
  const repeats=new Set(layers.map(l=>l.smear)).size!==layers.length;
  $('stackAll').hidden=adding;
  $('stackAll').disabled=repeats||(layers.length===maxLayers&&fx.mosh&&layers.every(layer=>layer.enabled));
  $('stackAll').title=repeats?'Remove duplicate styles to fit all six':'Enable all layers and append the missing styles';
  $('addLayer').disabled=layers.length>=maxLayers;
  $('addLayer').innerHTML=adding?'Cancel':icon('Plus')+'Add layer';
  $('addLayer').setAttribute('aria-pressed',adding);
  $('smearLabel').textContent=adding?'Choose a style to add':'Layer '+(active+1)+' style';
  $('mosh').classList.toggle('adding',adding);
  for(const button of $('smears').children)
    pressed(button,!adding&&button.dataset.smear===layers[active].smear);
  // Keep the list stable while editing sliders and preserve keyboard focus.
  while(list.children.length>layers.length)list.lastChild.remove();
  layers.forEach((layer,index)=>{
    let row=list.children[index];
    if(!row){
      row=document.createElement('div');row.className='layer';
      row.innerHTML='<button class="pick"><span class="ordinal"></span><span class="layerName"></span><span class="level"></span></button><button class="bypass"></button><button class="up"></button><button class="down"></button><button class="remove"></button>';
      list.append(row);
    }
    const [pick,bypass,up,down,remove]=row.children;
    row.classList.toggle('selected',active===index);
    row.classList.toggle('bypassed',!layer.enabled);
    pick.children[0].textContent=index+1;
    pick.children[1].textContent=layer.smear;
    pick.children[2].textContent=layer.amount+'%';
    const label=layer.smear+' layer '+(index+1);
    pick.setAttribute('aria-label','Edit '+label);
    pressed(pick,index===active);
    setIcon(bypass,layer.enabled?'Eye':'EyeOff',(layer.enabled?'Bypass ':'Enable ')+label);
    setIcon(up,'ChevronUp','Move '+label+' up');
    setIcon(down,'ChevronDown','Move '+label+' down');
    setIcon(remove,'Trash2','Remove '+label);
    up.disabled=index===0;down.disabled=index===layers.length-1;
    remove.disabled=layers.length===1;
    pick.onclick=()=>{clip().activeLayer=index;syncEffects()};
    bypass.onclick=()=>editStack(()=>{
      layer.enabled=!layer.enabled;
      if(layer.enabled)fx.mosh=true;
    });
    const move=to=>editStack(stack=>{
      stack.splice(to,0,stack.splice(index,1)[0]);
      clip().activeLayer=to;
    });
    up.onclick=()=>move(index-1);down.onclick=()=>move(index+1);
    remove.onclick=()=>editStack((stack,selected)=>{
      stack.splice(index,1);
      clip().activeLayer=Math.min(stack.length-1,selected-Number(index<selected));
    });
  });
}
function buildSmears(box){
  const picker=document.createElement('div');
  picker.innerHTML=`<div class="field stackHeader"><span>Smear stack <small id="layerCount"></small></span>
    <div class="group"><button id="stackAll">Stack all</button><button id="addLayer" aria-controls="smears"></button></div></div>
    <div id="layerList" role="group" aria-label="Smear layers, applied from top to bottom"></div>
    <div class="field" id="smearLabel"></div><div id="smears" role="group" aria-labelledby="smearLabel"></div>`;
  box.append(picker);
  $('stackAll').onclick=stackAll;
  $('addLayer').onclick=()=>{
    syncStack(clip().fx,clip().activeLayer,!addingLayer);
    if(addingLayer)$('smears').scrollIntoView({block:'nearest'});
  };
  for(const [key,hint,path] of smearStyles){
    const button=document.createElement('button');
    button.title=hint;button.dataset.smear=key;
    button.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="'+path+'"/></svg>'+key;
    button.onclick=()=>chooseStyle(key);
    $('smears').append(button);
  }
}
function buildEffects(){
  for(const key in presets){
    const button=document.createElement('button');
    button.dataset.key=key;button.className='preset';button.title='Apply '+key+' preset';
    button.innerHTML='<canvas width="224" height="164"></canvas>'+key;
    button.onclick=()=>applyPreset(key);$('presets').append(button);
  }
  for(const [key,name,image,params] of sections){
    const sec=document.createElement('div');sec.id=key;sec.className='fx';
    sec.innerHTML='<div class="fx-title"><button class="fx-name" aria-expanded="true">'+icon(image)+name+icon('ChevronDown')+'</button><div class="grow"></div><button role="switch" class="switch" aria-label="'+name+'"></button></div><div class="params"></div>';
    $('effects').append(sec);
    const title=sec.querySelector('.fx-name'),box=sec.querySelector('.params');
    title.lastElementChild.classList.add('expand');
    title.onclick=()=>{box.hidden=!box.hidden;title.setAttribute('aria-expanded',!box.hidden)};
    sec.querySelector('.switch').onclick=()=>{
      if(!clip())return;
      save();clip().fx[key]=!clip().fx[key];
      if(clip().fx[key]&&box.hidden)title.click();
      syncEffects();changed();
    };
    if(key==='mosh')buildSmears(box);
    for(const [id,label,min,max,unit] of params){
      const div=document.createElement('div');div.className='param';
      const attrs=' min="'+min+'" max="'+max+'" step="1" aria-label="'+label+'"';
      div.innerHTML='<div class="field"><label for="'+id+'">'+label+'</label><div class="number"><input type="number" id="'+id+'Num"'+attrs+'><span>'+unit+'</span></div></div><input type="range" id="'+id+'"'+attrs+'>';
      box.append(div);
      if(id==='angle'){
        div.querySelector('label').insertAdjacentHTML('beforeend','<svg id="compass" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 12h18m-7-7 7 7-7 7"/></svg>');
        const bloom=document.createElement('div');bloom.className='field';bloom.id='bloomDirection';
        bloom.innerHTML='Direction<div role="group" aria-label="Bloom direction"><button id="outward">Outward</button><button id="inward">Inward</button></div>';
        box.append(bloom);
        $('outward').onclick=()=>editBloom(false);
        $('inward').onclick=()=>editBloom(true);
      }
      const slider=$(id),number=$(id+'Num');
      let before;
      slider.oninput=()=>{
        if(!clip())return;
        before??=snapshot();
        editParam(key,id,+slider.value);
      };
      slider.onchange=()=>{if(before)save(before);before=null};
      number.onfocus=()=>number.select();
      number.onchange=()=>{
        if(!clip())return;
        if(number.value==='')return syncEffects();
        save();editParam(key,id,clamp(Math.round(+number.value),min,max));
      };
      number.onkeydown=e=>{if(e.key==='Enter')number.blur()};
    }
  }
}
function syncEffects(){
  updatePreset();
  const fx=clip()?.fx||presets.Clean;
  const active=clip()?.activeLayer??0,layer=fx.layers[active];
  syncStack(fx,active);
  $('reach').parentNode.hidden=layer.smear==='Classic';
  $('angle').parentNode.hidden=!['Streak','Melt','Echo'].includes(layer.smear);
  $('compass').style.transform='rotate('+layer.angle+'deg)';
  $('bloomDirection').hidden=layer.smear!=='Bloom';
  pressed($('inward'),layer.inward);pressed($('outward'),!layer.inward);
  for(const [key,,,params] of sections){
    $(key).classList.toggle('off',!fx[key]);
    $(key).querySelector('.switch').setAttribute('aria-checked',fx[key]);
    for(const [id] of params){
      $(id).value=$(id+'Num').value=(key==='mosh'?layer:fx)[id];paintRange($(id));
    }
  }
}
$('reset').onclick=()=>applyPreset('Clean');
buildEffects();

let audioContext,audioNode,listen,record,mixdown;
function audioGraph(){
  if(!audioContext){
    audioContext=new AudioContext();
    listen=audioContext.createGain();record=audioContext.createGain();
    mixdown=audioContext.createMediaStreamDestination();
    listen.connect(audioContext.destination);record.connect(mixdown);
  }
  if(!audioNode){
    audioNode=audioContext.createMediaElementSource(video);
    audioNode.connect(listen);audioNode.connect(record);
  }
  audioContext.resume();updateSound();
}
function updateSound(){
  if(listen){
    listen.gain.value=state.audio&&!mute&&!rendering?1:0;
    record.gain.value=state.audio?1:0;
  }
  setIcon($('sound'),mute?'VolumeX':'Volume2',mute?'Unmute preview (M)':'Mute preview (M)');
  setIcon($('audioTrack'),state.audio?'AudioLines':'VolumeX',state.audio?'Mute audio track':'Enable audio track');
  setIcon($('videoTrack'),state.visible?'Video':'EyeOff',state.visible?'Hide video':'Show video');
  $('clips').querySelectorAll('.wave').forEach(el=>el.style.opacity=state.audio?1:.3);
  $('clips').querySelectorAll('.film canvas').forEach(el=>el.style.opacity=state.visible?1:.15);
}
$('sound').onclick=()=>{mute=!mute;updateSound()};
$('audioTrack').onclick=()=>{save();state.audio=!state.audio;updateSound()};
$('videoTrack').onclick=()=>{save();state.visible=!state.visible;updateSound();render(true)};
$('loop').onclick=()=>loop=flip($('loop'));
function toggleCompare(){
  compare=flip($('compare'));$('original').hidden=!compare;
  $('compare').title=compare?'Show effects (B)':'Show original (B)';
  render(true);
}
$('compare').onclick=toggleCompare;
function resize(scale=1){
  const {w,h}=sourceRect();
  displayCanvas.width=Math.max(2,Math.round(w*scale/2)*2);
  displayCanvas.height=Math.max(2,Math.round(h*scale/2)*2);
}
const previewSize=()=>Math.min(1,1440/Math.max(sourceRect().w,sourceRect().h));
let lastDrawn=-1,lastFrame=0;
function render(reset=false){
  displayCanvas.hidden=!state.visible||!clip();$('empty').hidden=!!clip();
  if(!clip()||!video||video.readyState<2||video.seeking)return;
  const index=video.getVideoPlaybackQuality?.().totalVideoFrames;
  if(reset||Math.abs(lastDrawn-video.currentTime)>=1/rate()||index!==lastFrame){
    lastFrame=index;
    draw(croppedSource(),video.currentTime,compare&&!rendering?presets.Clean:clip().fx,reset);
    lastDrawn=video.currentTime;
  }
}
function updateHead(follow=false){
  $('current').textContent=timecode(time);$('duration').textContent=timecode(total());
  const ratio=total()?time/total():0;
  $('head').style.left=ratio*100+'%';
  if(follow){
    const view=$('scroll'),x=ratio*$('track').clientWidth;
    if(x<view.scrollLeft||x>view.scrollLeft+view.clientWidth-12)view.scrollLeft=x-view.clientWidth*.32;
  }
  if(rendering&&$('progress'))$('progress').value=ratio;
}
function select(i){
  selected=i;
  Array.from($('clips').children).forEach((el,j)=>el.classList.toggle('selected',j===i));
  syncEffects();
}
function seek(value,follow=true){
  time=clamp(value,0,total());
  if(!clip()){render();updateHead();return}
  let i=0,at=0;
  while(i<state.clips.length-1&&time>=at+lengthOf(state.clips[i])-1e-6)at+=lengthOf(state.clips[i++]);
  if(selected!==i)select(i);
  const target=clamp(clip().start+time-at,clip().start,Math.max(clip().start,clip().end-.001));
  if(Math.abs(video.currentTime-target)>.0001)video.currentTime=target;
  else render(true);
  updateHead(follow);
}
let playGen=0;
function pause(){
  playGen++;
  playing=false;video?.pause();cancelAnimationFrame(frameRequest);
  setIcon($('play'),'Play','Play (Space)');
}
async function play(){
  if(!clip()||playing||loading)return;
  if(time>=total()-.002)seek(0);
  const gen=++playGen;
  try{
    audioGraph();playing=true;setIcon($('play'),'Pause','Pause (Space)');
    await video.play();
    if(gen!==playGen||!playing)return;
    cancelAnimationFrame(frameRequest);tick();
  }catch(e){
    if(gen!==playGen||!playing)return;
    pause();if(rendering)finishExport('Playback failed');else toast('This video could not play. Try an H.264 MP4.');
  }
}
function tick(){
  if(!playing)return;
  if(!video.seeking){
    if(video.currentTime>=clip().end-.001||video.ended){
      if(selected<state.clips.length-1){
        const prior=clip();select(selected+1);
        if(Math.abs(prior.end-clip().start)>.001)video.currentTime=clip().start;
        if(video.paused)video.play().catch(()=>{
          if(!playing)return;
          pause();if(rendering)finishExport('Could not resume at this cut.');
        });
      }else if(loop&&!rendering){
        seek(0);video.play().catch(()=>pause());
      }else{
        time=total();updateHead();pause();
        if(rendering)finishExport();
        return;
      }
    }
    time=startOf(selected)+clamp(video.currentTime-clip().start,0,lengthOf(clip()));
    render();updateHead(true);
  }
  frameRequest=requestAnimationFrame(tick);
}
$('play').onclick=()=>playing?pause():play();
displayCanvas.onclick=()=>$('play').click();
function step(dir){pause();seek(time+dir/rate())}
$('prev').onclick=()=>step(-1);
$('next').onclick=()=>step(1);
$('full').onclick=()=>{
  const expanded=$('viewer').classList.toggle('expanded');
  setIcon($('full'),expanded?'Minimize':'Maximize',expanded?'Exit expanded preview (F)':'Expand preview (F)');
};
function menu(button,box){
  $(button).onclick=()=>$(box).hidden=!$(box).hidden;
  document.addEventListener('click',e=>{if(!$(button).contains(e.target))$(box).hidden=true});
}
menu('project','menu');menu('fit','scale-menu');
for(const scale of ['Fit','50%','100%','150%','200%']){
  const b=document.createElement('button');b.textContent=scale;
  b.onclick=()=>{
    $('fit').firstElementChild.textContent=scale;
    displayCanvas.classList.toggle('scaled',scale!=='Fit');
    displayCanvas.style.width=scale==='Fit'?'':sourceRect().w*parseInt(scale)/100+'px';
    const el=$('stage');el.scrollTo((el.scrollWidth-el.clientWidth)/2,(el.scrollHeight-el.clientHeight)/2);
  };
  $('scale-menu').append(b);
}

let razor=false,drag;
function drawRuler(){
  const d=total(),w=$('track').clientWidth;
  $('ticks').replaceChildren();
  if(!d)return;
  const step=[.1,.2,.5,1,2,5,10,15,30,60,120,300,600,1200,3600,7200,18000].find(n=>w*n/d>=58)||36000;
  for(let i=0;i*step/5<=d+.0001;i++){
    const t=i*step/5,el=document.createElement('span');
    el.style.left=t/d*100+'%';el.className='tick';
    if(i%5){
      if(t/d*w<40||(Math.abs(d/step-Math.round(d/step))<.001&&w-t/d*w<40))continue;
      el.classList.add('small');
    }
    else el.textContent=timecode(Math.floor(t),false)+(step<1?'.'+Math.round(t*10)%10:'');
    if(Math.abs(t-d)<.0001)el.classList.add('end');
    $('ticks').append(el);
  }
}
function paintClip(el,c){
  const film=el.querySelector('.film canvas'),wave=el.querySelector('.wave canvas');
  const width=Math.max(1,Math.min(8192,el.clientWidth)),height=film.clientHeight;
  if(!height)return;
  film.width=width*2;film.height=height*2;
  const f=film.getContext('2d');
  f.scale(2,2);
  const count=Math.max(1,Math.round(width/(height*1.52)));
  for(let i=0;i<count&&thumbnails.length;i++){
    const pos=c.start+lengthOf(c)*(i+.5)/count;
    const img=thumbnails[Math.floor(pos/sourceDuration*thumbnails.length)]||thumbnails.find(Boolean);
    if(img)f.drawImage(img,Math.floor(i*width/count),0,Math.ceil(width/count)+1,height);
  }
  const h=wave.clientHeight;wave.width=width*2;wave.height=h*2;
  const a=wave.getContext('2d');
  a.scale(2,2);a.fillStyle='#55c5a7';
  a.fillRect(0,h/2,width,.65);
  if(peaks){
    for(let i=0;i<width;i+=2){
      const index=Math.floor((c.start+lengthOf(c)*i/width)/sourceDuration*peaks.length);
      const v=Math.max(1,h*.97*(peaks[index]||0));
      a.fillRect(i,(h-v)/2,1.45,v);
    }
  }
}
function paintTracks(){
  Array.from($('clips').children).forEach((el,i)=>paintClip(el,state.clips[i]));
}
function timeline(){
  $('track').style.width='calc('+100*Math.pow(10,+$('zoom').value/100)+'% - 12px)';
  drawRuler();$('clips').replaceChildren();
  state.clips.forEach((c,i)=>{
    const el=document.createElement('div');el.className='clip'+(selected===i?' selected':'');
    el.style.width=lengthOf(c)/total()*100+'%';
    el.innerHTML='<div class="film"><canvas></canvas><div class="clip-name">'+icon('Film')+'</div><div class="handle" data-edge="start" title="Trim start"></div><div class="handle" data-edge="end" title="Trim end"></div></div><div class="wave"><canvas></canvas></div>';
    el.querySelector('.clip-name').append(document.createTextNode(fileName));
    $('clips').append(el);paintClip(el,c);
  });
  updateSound();updateHead();
}
new ResizeObserver(()=>{drawRuler();paintTracks()}).observe($('scroll'));
function refresh(){
  $('name').textContent=state.name;
  $('effects').inert=$('presets').inert=!clip();
  for(const id of ['export','split','play','next','prev','duplicate','delete','reset','cropTool','packetTool'])$(id).disabled=!clip();
  timeline();syncEffects();render(true);
}
function zoom(value){
  const view=$('scroll'),center=$('head').getBoundingClientRect().left-view.getBoundingClientRect().left;
  $('zoom').value=clamp(value,0,100);paintRange($('zoom'));timeline();
  view.scrollLeft=$('track').clientWidth*time/(total()||1)-clamp(center,0,view.clientWidth);
}
$('zoom').oninput=e=>zoom(+e.target.value);
$('less').onclick=()=>zoom(+$('zoom').value-10);
$('more').onclick=()=>zoom(+$('zoom').value+10);
$('fitTime').onclick=()=>zoom(0);
$('snap').onclick=()=>snap=flip($('snap'));
function changeTool(value){
  razor=value;
  setIcon($('pointer'),razor?'Scissors':'MousePointer2',razor?'Blade tool (V for selection)':'Selection tool · Click for blade (C)');
  $('pointer').classList.toggle('razor',razor);
  $('clips').classList.toggle('razor',razor);
}
$('pointer').onclick=()=>changeTool(!razor);
$('split').onclick=()=>{
  if(!clip())return;
  pause();
  const at=clip().start+time-startOf(selected);
  if(Math.min(at-clip().start,clip().end-at)<1/rate()-.0001)return toast('Move the playhead inside the clip to split it.');
  save();
  const right=copy(clip());clip().end=right.start=at;
  state.clips.splice(++selected,0,right);refresh();
};
$('duplicate').onclick=()=>{
  if(!clip())return;
  pause();save();const next=copy(clip());state.clips.splice(++selected,0,next);
  refresh();seek(startOf(selected));
};
$('delete').onclick=()=>{
  if(!clip())return;
  pause();save();state.clips.splice(selected,1);
  selected=clamp(selected,0,Math.max(0,state.clips.length-1));
  refresh();seek(startOf(selected));
};
function snapTime(t,width,d,points){
  if(!snap)return t;
  let best=7*d/width,value=t;
  for(const n of [...points,Math.round(t)]){
    if(Math.abs(t-n)<best){best=Math.abs(t-n);value=n}
  }
  return value;
}
function moveTimeline(e){
  if(!drag)return;
  const {width,d,x,edge,before}=drag;
  if(edge){
    const old=before.state.clips[selected],delta=(e.clientX-x)*d/width;
    const target=snapTime(old[edge]+delta,width,d,[0,sourceDuration,old[edge]]);
    clip()[edge]=edge==='start'?clamp(target,0,clip().end-1/rate()):clamp(target,clip().start+1/rate(),sourceDuration);
    timeline();seek(startOf(selected)+(edge==='end'?lengthOf(clip())-.001:0),false);
  }else{
    const t=(e.clientX-$('track').getBoundingClientRect().left)/width*d;
    seek(snapTime(t,width,d,state.clips.map((c,i)=>startOf(i))),false);
  }
}
$('track').onpointerdown=e=>{
  if(!clip()||loading||e.button!==0)return;
  pause();e.preventDefault();
  drag={width:$('track').clientWidth,d:total(),x:e.clientX,edge:e.target.dataset.edge,before:snapshot()};
  $('track').setPointerCapture(e.pointerId);
  moveTimeline(e);
  if(razor&&!drag.edge){$('split').click();drag=null}
};
$('track').onpointermove=moveTimeline;
$('track').onlostpointercapture=()=>{
  if(drag?.edge&&JSON.stringify(state)!==JSON.stringify(drag.before.state))save(drag.before);
  drag=null;
};

function once(target,name){
  return new Promise((resolve,reject)=>{
    const done=e=>{
      target.removeEventListener(name,done);target.removeEventListener('error',done);
      if(e.type==='error')reject(new Error('Could not decode the video'));else resolve();
    };
    target.addEventListener(name,done);target.addEventListener('error',done);
  });
}
function previewTiles(){
  const still=document.createElement('canvas');still.width=224;still.height=164;
  const a=still.getContext('2d'),s=Math.max(224/video.videoWidth,164/video.videoHeight)*1.12;
  const w=video.videoWidth*s,h=video.videoHeight*s;
  a.drawImage(video,(224-w)*.57,(164-h)*.34,w,h);
  for(const el of $('presets').children){
    const fx=copy(presets[el.dataset.key]);
    if(el.dataset.key==='Glitch'){Object.assign(fx.layers[0],{amount:99,block:62});fx.rgb=20}
    if(el.dataset.key==='VHS')Object.assign(fx,{rgb:17,noise:70});
    if(fx.pixels)fx.size=66;
    softwareRenderer(el.firstChild)(still,3.23,fx,true);
  }
}
async function buildStrip(id){
  const v=document.createElement('video');
  v.muted=true;v.playsInline=true;v.preload='auto';v.src=fileURL;
  try{
    await once(v,'loadeddata');
    if(revision!==id)return;
    const n=clamp(Math.ceil(sourceDuration*3),18,72);
    thumbnails=Array(n);
    for(let i=0;i<n;i++){
      if(revision!==id)return;
      v.currentTime=(i+.5)/n*sourceDuration;await once(v,'seeked');
      if(revision!==id)return;
      const thumb=document.createElement('canvas');thumb.width=240;thumb.height=150;
      const s=Math.max(240/v.videoWidth,150/v.videoHeight),w=v.videoWidth*s,h=v.videoHeight*s;
      thumb.getContext('2d').drawImage(v,(240-w)/2,(150-h)/2,w,h);
      thumbnails[i]=thumb;
      if(i%6===0||i===n-1)paintTracks();
    }
  }catch{/* A non-seekable stream can still have a usable preview. */}
  finally{v.removeAttribute('src');v.load()}
}
async function buildWave(id){
  // Do not decode long files into an unbounded PCM allocation.
  if(rawFile.size>160e6||sourceDuration>480)return;
  try{
    const decode=new OfflineAudioContext(1,1,16000);
    const audio=await decode.decodeAudioData(await rawFile.arrayBuffer());
    if(id!==revision)return;
    const channel=audio.getChannelData(0);
    peaks=new Float32Array(4000);
    const step=channel.length/peaks.length;
    let max=.001;
    for(let i=0;i<peaks.length;i++){
      let sum=0;
      for(let j=Math.floor(i*step);j<Math.floor((i+1)*step);j++)sum+=channel[j]**2;
      peaks[i]=Math.sqrt(sum/step);max=Math.max(peaks[i],max);
    }
    for(let i=0;i<peaks.length;i++)peaks[i]/=max;
    paintTracks();
  }catch{/* Silent video or browser unable to decode this audio track. */}
}
async function load(file){
  if(loading||rendering)return;
  loading=true;pause();
  document.querySelector('main').inert=true;
  const notice=setTimeout(()=>toast('Opening video…'),500);
  let url;
  try{
    const blob=file||await getDemo();
    const v=document.createElement('video');
    v.preload='auto';v.playsInline=true;
    url=URL.createObjectURL(blob);v.src=url;
    await once(v,'loadeddata');
    if(!v.videoWidth||!Number.isFinite(v.duration)||!v.duration)throw Error('Invalid media');
    fps=file?await nominalFPS(file):24;
    if(!file){v.currentTime=3.25;await once(v,'seeked')}
    audioNode?.disconnect();audioNode=null;
    if(fileURL)URL.revokeObjectURL(fileURL);
    video=v;rawFile=blob;fileURL=url;demo=!file;fileName=file?.name||'Neon Drift.mp4';
    sourceDuration=v.duration;
    peaks=null;thumbnails=[];revision++;
    state={name:fileName.replace(/\.[^.]+$/,'')||'Untitled',audio:true,visible:true,
      clips:[{start:0,end:sourceDuration,activeLayer:0,fx:copy(file?presets.Clean:presets.Glitch)}]};
    selected=0;time=file?0:3.25;historyBack=[];historyNext=[];dirty=false;
    if(compare){compare=false;pressed($('compare'),false);$('original').hidden=true}
    v.onseeked=()=>{if(v===video)render(true)};
    v.onerror=()=>{if(v!==video)return;pause();if(rendering)finishExport('Decode failed');else toast('Could not decode this part of the video.')};
    syncCrop();$('scale-menu').firstChild.click();
    $('zoom').value=0;paintRange($('zoom'));historyButtons();refresh();previewTiles();
    buildStrip(revision);buildWave(revision);
  }catch(e){
    if(url&&url!==fileURL)URL.revokeObjectURL(url);
    console.error(e);
    toast(file?'Cannot read this video. Try an H.264 MP4 or a compatible MOV.':'Demo unavailable. Import a local video to begin.');
  }finally{
    clearTimeout(notice);
    if($('toast').textContent==='Opening video…')$('toast').hidden=true;
    loading=false;document.querySelector('main').inert=false;
  }
}
async function getDemo(){
  if(window.demoData){
    const data=atob(window.demoData),bytes=new Uint8Array(data.length);
    for(let i=0;i<data.length;i++)bytes[i]=data.charCodeAt(i);
    return new Blob([bytes],{type:'video/mp4'});
  }
  return (await fetch('drift.mp4')).blob();
}
function newSource(file){
  if(loading)return;
  if(!dirty)return load(file);
  pause();
  dialog('Replace project?','<p>Loading a video will discard the current timeline and effects.</p><footer><button id="cancel">Cancel</button><button class="btn primary" id="replace">Replace</button></footer>');
  $('cancel').onclick=close;$('replace').onclick=()=>{close();load(file)};
}
addEventListener('beforeunload',e=>{
  if(!dirty)return;
  e.preventDefault();
  e.returnValue='';
});
$('demo').onclick=()=>newSource();
$('empty').onclick=$('import').onclick=()=>{pause();$('file').click()};
$('file').onchange=()=>{if($('file').files.length)newSource($('file').files[0]);$('file').value=''};
document.ondragover=e=>{e.preventDefault();if(!rendering&&!$('modal').open)$('drop').hidden=false};
document.ondragleave=e=>{if(!e.relatedTarget)$('drop').hidden=true};
document.ondrop=e=>{
  e.preventDefault();$('drop').hidden=true;
  if(!$('modal').open&&e.dataTransfer.files[0])newSource(e.dataTransfer.files[0]);
};
$('rename').onclick=()=>{
  dialog('Rename project','<input type="text" maxlength="96" id="newName" aria-label="Project name"><footer><button id="apply" class="btn primary">Rename</button></footer>');
  const field=$('newName');field.value=state.name;field.select();
  $('apply').onclick=()=>{
    if(field.value.trim()){save();state.name=$('name').textContent=field.value.trim();close()}
  };
  field.onkeydown=e=>{if(e.key==='Enter')$('apply').click()};
};

// The Mac shell implements a WebKit reply handler for chunked local saves.
// In a browser, keep the same workflow using an object URL download.
async function saveResult(blob,name){
  const bridge=window.webkit?.messageHandlers?.saveVideo;
  if(bridge){
    if(!await bridge.postMessage({name}))return false;
    try{
      for(let i=0;i<blob.size;i+=524288){
        const data=await new Promise((resolve,reject)=>{
          const reader=new FileReader();
          reader.onerror=reject;reader.onload=()=>resolve(reader.result.split(',')[1]);
          reader.readAsDataURL(blob.slice(i,i+524288));
        });
        await bridge.postMessage({data});
      }
      await bridge.postMessage({finish:true});
    }catch(e){await bridge.postMessage({cancel:true});throw e}
  }else{
    const link=document.createElement('a');link.download=name;link.href=URL.createObjectURL(blob);
    document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(link.href),60000);
  }
  return true;
}
let job;
$('export').onclick=()=>{
  if(!clip()||loading)return;
  pause();
  if(!state.visible)return toast('Enable the video track before exporting.');
  if(!window.MediaRecorder||!displayCanvas.captureStream)return toast('Video recording is unavailable in this browser.');
  const types=['video/mp4;codecs=avc1.640033,mp4a.40.2','video/mp4','video/webm;codecs=vp9,opus','video/webm'];
  const formats={};
  for(const type of types)if(MediaRecorder.isTypeSupported(type))formats[type.split(';')[0].slice(6)]??=type;
  if(!Object.keys(formats).length)return toast('No video encoder is available.');
  const {w,h}=sourceRect(),longest=Math.max(w,h);
  const sizes=[...new Set([Math.min(longest,3840),1920,1280,854].filter(n=>n<=longest))];
  const options=sizes.map(n=>{
    const s=n/longest;
    const label=[w,h].map(v=>Math.max(2,Math.round(v*s/2)*2)).join(' × ');
    return '<option value="'+s+'" '+(n===Math.min(longest,1920)?'selected':'')+'>'+label+'</option>';
  });
  dialog('Export video',`
    <label for="outputName">File name<input id="outputName" type="text" maxlength="108"></label>
    <label>Format<select id="format">${Object.keys(formats).map(f=>'<option value="'+f+'">'+f.toUpperCase()+'</option>').join('')}</select></label>
    <label>Resolution<select id="resolution">${options.join('')}</select></label>
    <label>Quality<select id="quality"><option value="4">Compact · 4 Mbps</option><option selected value="10">High · 10 Mbps</option><option value="24">Ultra · 24 Mbps</option></select></label>
    <p>${timecode(total(),false)} · ${state.audio?'Audio enabled':'Audio muted'}<br>Export runs in real time. Keep Phasecut in the foreground.</p>
    <footer><button class="btn primary" id="startExport">Export video</button></footer>`);
  $('outputName').value=state.name+'-phasecut';
  $('startExport').onclick=()=>{
    const ext=$('format').value,base=$('outputName').value.trim().replace(/[\\/:*?"<>|]/g,'-').replace(/\.(mp4|webm)$/i,'')||'Phasecut';
    beginExport(base+'.'+ext,formats[ext],+$('resolution').value,+$('quality').value*1e6);
  };
};
async function beginExport(name,mimeType,scale,videoBitsPerSecond){
  const session=job={time,name,chunks:[],cancelled:false};
  rendering=true;
  dialog('Exporting video','<progress id="progress" max="1" value="0"></progress><p>Rendering effects and audio…</p><footer><button class="btn" id="cancelExport">Cancel</button></footer>');
  $('close').hidden=true;$('cancelExport').onclick=()=>finishExport('cancel');
  try{
    audioGraph();resize(scale);
    seek(0);if(video.seeking)await once(video,'seeked');
    if(session!==job||session.done)return;
    render(true);
    await new Promise(resolve=>requestAnimationFrame(resolve));
    if(session!==job||session.done)return;
    const stream=session.stream=displayCanvas.captureStream(rate());
    if(state.audio)stream.addTrack(mixdown.stream.getAudioTracks()[0].clone());
    const recorder=session.recorder=new MediaRecorder(stream,{mimeType,videoBitsPerSecond});
    recorder.ondataavailable=e=>{if(e.data.size)session.chunks.push(e.data)};
    recorder.onerror=()=>finishExport('Encoding failed. Try a smaller resolution or different format.');
    recorder.onstop=()=>complete(session);
    recorder.start(1000);play();
  }catch(e){console.error(e);finishExport('Could not start the encoder. Try another format or resolution.')}
}
function finishExport(error){
  if(!job||job.done)return;
  pause();job.done=true;job.error=error;
  if(job.recorder&&job.recorder.state!=='inactive')job.recorder.stop();
  else complete(job);
}
async function complete(session){
  if(session!==job||session.completing)return;
  session.completing=true;
  session.stream?.getTracks().forEach(t=>t.stop());
  let message;
  if(!session.done) {pause();session.error='Recording stopped early.'}
  if(!session.error&&session.chunks.length){
    dialog('Saving video','<p>Preparing your file…</p>');
    const blob=new Blob(session.chunks,{type:session.recorder.mimeType.split(';')[0]});
    try{
      if(await saveResult(blob,session.name))message='Exported '+session.name;
    }catch{message='Could not save the video. Check free space and permissions.'}
  }else message=session.error==='cancel'?'Export canceled':session.error||'The encoder produced an empty file.';
  rendering=false;job=null;$('close').hidden=false;close();updateSound();
  resize(previewSize());seek(session.time);render(true);
  if(message)toast(message);
}
$('modal').oncancel=e=>{if(rendering){e.preventDefault();finishExport('cancel')}};
const keys=[['Play / Pause','Space'],['Step through timeline','←  →'],['Jump to start / end','Home / End'],['Selection / Blade','V / C'],['Split','S'],['Duplicate','⌘D'],['Delete clip','Delete'],['Original / Effects','B'],['Loop','L'],['Mute preview','M'],['Expand preview','F'],['Undo / Redo','⌘Z / ⇧⌘Z'],['Import / Export','⌘O / ⌘E']];
$('shortcuts').onclick=()=>dialog('Keyboard shortcuts',keys.map(([a,b])=>'<div class="shortcut">'+a+'<kbd>'+b+'</kbd></div>').join(''));
document.onkeydown=e=>{
  if($('modal').open||loading||rendering||e.target.matches('input:not([type=range]),select'))return;
  const key=e.key.toLowerCase(),cmd=e.metaKey||e.ctrlKey;
  if(e.target.matches('input[type=range]')&&['arrowleft','arrowright','home','end'].includes(key))return;
  const action=cmd?{o:'import',e:'export',z:e.shiftKey?'redo':'undo',d:'duplicate'}[key]:
    {' ':'play',s:'split',backspace:'delete',delete:'delete',b:'compare',m:'sound',l:'loop',f:'full',arrowleft:'prev',arrowright:'next'}[key];
  if(action){e.preventDefault();$(action).click();return}
  if(cmd)return;
  if(key==='home'||key==='end'){e.preventDefault();pause();seek(key==='home'?0:total())}
  if(key==='v'||key==='c')changeTool(key==='c');
  if(key==='escape'){
    if(addingLayer){syncEffects();return}
    $('menu').hidden=$('scale-menu').hidden=true;
    if($('viewer').classList.contains('expanded'))$('full').click();
    else changeTool(false);
  }
};
