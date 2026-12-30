'use strict';
// Each source owns a set of frame ranges. Sliders are stored in frame units,
// so reopening the panel never changes the selected donor by a rounding step.
const packetEdits=new WeakMap();
const packetModes=['Bloom','Jump melt','Bloom → Jump','Jump → Bloom'];
function editDocument(events,fps){
  const doc={fps,events:[],quality:3,intra_penalty:10000,export:{preset:'superfast',crf:18}};
  for(const e of events){
    const bloom={type:'bloom',count:e.copies};
    if(e.auto)bloom.auto={center:e.source/fps,radius:e.radius/fps};
    else bloom.source_frame=e.source;
    const jump={type:'melt',donor_frame:e.donor,count:e.jump,skip_keyframes:true};
    const segments=e.mode===0?[bloom]:e.mode===1?[jump]:e.mode===2?[bloom,jump]:[jump,bloom];
    if(e.mode===3&&e.resume&&e.jump+e.copies<e.length){
      let from=e.donor,used=0;
      const keys=new Set(events.map(x=>x.start+x.length));
      while(used<e.jump){if(!keys.has(from))used++;from++}
      segments.push({type:'melt',donor_frame:from,skip_keyframes:true});
    }
    doc.events.push({start:e.start/fps,end:(e.start+e.length)/fps,type:'sequence',segments});
  }
  return doc;
}
async function packetRuntime(){
  const embedded=$('codecSource');
  if(embedded)return {body:embedded.textContent,wasm:$('codecBinary').textContent};
  const files=await Promise.all(['packet-engine.js','packet-plan.js','packet-worker.js','packet-engine.wasm'].map(async name=>{
    const res=await fetch(name.startsWith('packet-engine')?'../dist/'+name:name);
    if(!res.ok)throw Error('Build the packet engine with pack.py first.');
    return name.endsWith('.wasm')?res.arrayBuffer():res.text();
  }));
  return {wasm:files.pop(),body:files.join('\n')};
}
function outputShape(w,h,edge){
  // Prefer even dimensions that preserve exact common aspect ratios.
  const gcd=(a,b)=>b?gcd(b,a%b):a,d=gcd(w,h);
  if(d>=16&&edge*d/Math.max(w,h)>=2){
    const factor=Math.floor(edge*d/Math.max(w,h)/2)*2;
    return [w/d*factor,h/d*factor];
  }
  return [w,h].map(x=>2*Math.round(x*edge/Math.max(w,h)/2));
}
$('packetTool').onclick=()=>{
  if(!clip()||rendering||loading)return;
  pause();
  const n=Math.round(sourceDuration*fps),bounds=sourceRect(),vw=video.videoWidth,vh=video.videoHeight;
  if(n<3||n>7200)return toast('P-frame mosh supports 3–7,200 frames per source.');
  const edge=Math.min(1920,Math.max(bounds.w,bounds.h));
  const resolutions=[...new Set([edge,1280,854,640,384].filter(x=>x<=edge))].map(x=>outputShape(bounds.w,bounds.h,x)).filter(([w,h])=>Math.min(w,h)>=16);
  if(!resolutions.length)return toast('Choose a crop at least 16 pixels wide and high.');
  const makeEvent=(at,space)=>{
    const length=Math.min(space,Math.max(2,Math.min(fps,Math.floor(n/2))));
    return {mode:0,start:at,length,source:at,auto:true,radius:Math.max(1,Math.round(fps*.35)),
      copies:Math.min(length,Math.max(1,Math.round(fps/4))),jump:length,
      donor:clamp(at+2*fps,1,Math.max(1,n-length-1)),resume:true};
  };
  const cursor=clamp(Math.round((clip().start+time-startOf(selected))*fps),1,n-2);
  const events=packetEdits.get(rawFile)||[makeEvent(cursor,n-cursor)];
  packetEdits.set(rawFile,events);
  let e=events[0],run=null,result=null,resultURL,focus=e.start;
  const fields=[['start','Start'],['length','Duration'],['source','Motion frame'],['radius','Search radius'],['copies','Repeats'],['donor','Jump source'],['jump','Jump length']];
  dialog('P-frame datamosh',`
  <div class="packetGrid">
    <div class="packetLeft">
      <div id="packetMonitor"><canvas id="packetCanvas"></canvas><video hidden id="moshedVideo" controls playsinline loop></video></div>
      <div class="packetMeta"><span id="monitorLabel">Source</span><span id="frameLabel"></span></div>
      <div id="packetStrip"><canvas id="packetFrames" width="960" height="84"></canvas><div id="zones"></div><i id="frameCursor"></i></div>
      <input id="jog" type="range" aria-label="Scrub original source" min="0" max="${n-1}">
      <p id="packetNote">Sliders use frames. Render processes the full source with your crop, before timeline cuts and live effects. Choose Draft for a faster preview.</p>
    </div>
    <div class="packetRight">
      <div class="packetActions"><select id="chooseEvent" aria-label="Active event"></select><button id="addEvent" class="mini">+ Event</button><button id="removeEvent" title="Remove event" aria-label="Remove event">${icon('Trash2')}</button></div>
      <select id="packetMode" aria-label="Technique">${packetModes.map((v,i)=>'<option value="'+i+'">'+v+'</option>').join('')}</select>
      <div id="eventSummary"></div>
      ${fields.map(([k,label])=>`<div id="row-${k}" class="packetRow"><label for="p-${k}">${label}</label><input type="range" id="p-${k}" step="1"><input type="number" id="num-${k}" step="1" aria-label="${label} in frames"></div>`).join('')}
      <label class="packetCheck" id="autoRow"><input type="checkbox" id="autoMotion">Pick strongest motion near frame</label>
      <label class="packetCheck" id="resumeRow"><input type="checkbox" id="resumeJump">Continue the jump after Bloom</label>
      <p id="effectHelp"></p>
    </div>
  </div>
  <div id="packetStatus" role="status" hidden></div>
  <progress id="packetProgress" hidden value="0" max="1"></progress>
  <footer class="packetFooter">
    <select id="packetSize" aria-label="Render resolution">${resolutions.map(([w,h],i)=>'<option value="'+i+'">'+w+' × '+h+(i===resolutions.length-1&&i?' · Draft':'')+'</option>').join('')}</select>
    <label class="packetCheck"><input id="packetSilent" type="checkbox">Mute audio</label>
    <div class="grow"></div>
    <button id="usePacket" class="btn" hidden>Use in editor</button>
    <button id="savePacket" class="btn primary" hidden>Save MP4</button>
    <button id="runPacket" class="btn primary">Render mosh</button>
    <button id="cancelPacket" class="btn" hidden>Cancel render</button>
  </footer>`);
  const modal=$('modal');modal.className='packetDialog';
  const source=document.createElement('video'),canvas=$('packetCanvas'),player=$('moshedVideo');
  const dims=outputShape(bounds.w,bounds.h,Math.min(edge,900));
  canvas.width=dims[0];canvas.height=dims[1];
  source.muted=true;source.playsInline=true;source.preload='auto';
  $('packetSilent').checked=!state.audio;
  $('packetSize').value=Math.max(0,resolutions.findIndex(a=>Math.max(...a)<=1280));
  const strip=$('packetFrames').getContext('2d');
  const paintStrip=()=>{
    for(let i=0;i<8;i++){
      const img=thumbnails[Math.floor((i+.5)*thumbnails.length/8)];
      if(img)strip.drawImage(img,0,9,240,132,i*120,0,120,84);
    }
  };
  paintStrip();
  function drawSource(){
    if(source.readyState>=2&&!source.seeking)canvas.getContext('2d').drawImage(source,bounds.x,bounds.y,bounds.w,bounds.h,0,0,...dims);
  }
  source.onseeked=drawSource;
  source.onloadeddata=()=>scrub(focus);
  source.src=fileURL;
  function scrub(i){
    focus=clamp(Math.round(i),0,n-1);
    paintStrip();$('jog').value=focus;paintRange($('jog'));
    $('frameCursor').style.left=100*focus/n+'%';
    $('frameLabel').textContent='Frame '+focus+' / '+n+' · '+fps+' fps';
    if(source.readyState>=1)source.currentTime=Math.min((focus+.25)/fps,sourceDuration-.001);
    drawSource();
  }
  function status(msg,err=false){
    $('packetStatus').hidden=!msg;$('packetStatus').textContent=msg;
    $('packetStatus').classList.toggle('error',err);
  }
  function discard(){
    if(resultURL){player.pause();player.removeAttribute('src');player.load();URL.revokeObjectURL(resultURL)}
    resultURL=null;result=null;player.hidden=true;canvas.hidden=false;
    $('monitorLabel').textContent=state.crop?'Cropped source':'Source';
    $('savePacket').hidden=$('usePacket').hidden=true;$('runPacket').hidden=false;
    $('jog').disabled=false;status('');
  }
  function eventChoices(){
    $('chooseEvent').innerHTML=events.map((item,i)=>'<option value="'+i+'">Event '+(i+1)+' of '+events.length+'</option>').join('');
    $('chooseEvent').value=events.indexOf(e);
    $('removeEvent').disabled=events.length===1;
  }
  function update(key){
    discard();
    const hasBloom=e.mode!==1,hasJump=e.mode!==0,mix=hasBloom&&hasJump,min=mix?2:1;
    const prev=events[events.indexOf(e)-1],next=events[events.indexOf(e)+1];
    const lower=prev?prev.start+prev.length+1:1,upper=next?next.start-1:n;
    if(upper-lower<min){e.mode=0;update('start');return}
    for(const opt of $('packetMode').options)opt.disabled=+opt.value>=2&&upper-lower<2;
    function range(k,lo,hi,show=true){
      hi=Math.max(hi,lo);
      e[k]=clamp(Math.round(e[k]),lo,hi);
      $('row-'+k).hidden=!show;
      for(const prefix of ['p-','num-']){
        const el=$(prefix+k);el.min=lo;el.max=hi;el.value=e[k];el.disabled=hi===lo;
        if(prefix==='p-'){if(hi>lo)paintRange(el);else el.style.setProperty('--value','100%')}
      }
    }
    range('start',lower,Math.max(lower,upper-Math.max(e.length,min)));
    range('length',min,upper-e.start);
    range('source',1,n-1,hasBloom);
    range('radius',0,Math.min(n-1,fps*3),hasBloom&&e.auto);
    range('copies',1,e.length-(mix?1:0),hasBloom);
    range('jump',1,e.length-(mix?e.copies:0),hasJump);
    range('donor',1,n-1,hasJump);
    $('packetMode').value=e.mode;$('autoMotion').checked=e.auto;
    $('autoRow').hidden=!hasBloom;$('resumeRow').hidden=e.mode!==3;$('resumeJump').checked=e.resume;
    const end=e.start+e.length;
    $('eventSummary').textContent=(e.start/fps).toFixed(2)+' – '+(end/fps).toFixed(2)+' s  ·  '+(end===n?'Ends with video':'Reset at frame '+end);
    $('effectHelp').textContent=['Repeat one P-frame. The following frames carry the distortion until the reset.',
      'Borrow a run of motion from another moment. Donor keyframes are skipped.',
      'Repeat one P-frame, then switch to motion from the jump source.',
      'Borrow motion, repeat a P-frame, then optionally resume the borrowed motion.'][e.mode];
    $('zones').innerHTML=events.map((v,i)=>'<button class="'+(v===e?'active':'')+'" aria-label="Select event '+(i+1)+'" data-event="'+i+'" style="left:'+100*v.start/n+'%;width:'+100*v.length/n+'%"></button>').join('');
    scrub(({source:e.source,radius:e.source,donor:e.donor,jump:e.donor+e.jump-1,length:end-1,copies:e.source})[key]??e.start);
    try{packetPlan(editDocument(events,fps),n);$('runPacket').disabled=false}
    catch(err){status(err.message,true);$('runPacket').disabled=true}
  }
  for(const [k] of fields){
    const set=val=>{e[k]=Number(val);dirty=true;update(k)};
    $('p-'+k).oninput=ev=>set(ev.target.value);
    $('num-'+k).onchange=ev=>set(ev.target.value);
    $('num-'+k).onkeydown=ev=>{if(ev.key==='Enter')ev.target.blur()};
  }
  $('packetMode').onchange=ev=>{e.mode=+ev.target.value;dirty=true;update('start')};
  $('autoMotion').onchange=ev=>{e.auto=ev.target.checked;dirty=true;update('source')};
  $('resumeJump').onchange=ev=>{e.resume=ev.target.checked;dirty=true;update('donor')};
  $('jog').oninput=ev=>scrub(+ev.target.value);
  $('chooseEvent').onchange=ev=>{e=events[+ev.target.value];update('start')};
  $('packetStrip').onclick=ev=>{
    if(ev.target.dataset.event){e=events[+ev.target.dataset.event];eventChoices();update('start')}
    else if(!result){const r=$('packetStrip').getBoundingClientRect();scrub(n*(ev.clientX-r.left)/r.width)}
  };
  $('addEvent').onclick=()=>{
    const gaps=[];let pos=1;
    for(const zone of events){gaps.push([pos,zone.start-1]);pos=zone.start+zone.length+1}
    gaps.push([pos,n]);
    const gap=gaps.find(([a,b])=>a<=focus&&focus<b-1)||gaps.sort((a,b)=>b[1]-b[0]-a[1]+a[0])[0];
    if(gap[1]-gap[0]<2||events.length>=128)return status('Shorten an existing event to make room.',true);
    const at=focus>=gap[0]&&focus<gap[1]-1?focus:gap[0]+Math.floor((gap[1]-gap[0])/4);
    e=makeEvent(at,gap[1]-at);
    events.push(e);events.sort((a,b)=>a.start-b.start);dirty=true;eventChoices();update('start');
  };
  $('removeEvent').onclick=()=>{events.splice(events.indexOf(e),1);e=events[0];dirty=true;eventChoices();update('start')};
  $('packetSize').onchange=$('packetSilent').onchange=discard;
  function stop(){
    run?.worker?.terminate();
    if(run?.url)URL.revokeObjectURL(run.url);
    run=null;
    $('packetProgress').hidden=$('cancelPacket').hidden=true;
    $('runPacket').hidden=!!result;
    $('packetSize').disabled=$('packetSilent').disabled=false;
    modal.querySelector('.packetGrid').inert=false;
    for(const el of modal.querySelectorAll('.packetGrid input,.packetGrid select,.packetGrid button')){
      if(el.dataset.busy){el.disabled=false;delete el.dataset.busy}
    }
  }
  $('cancelPacket').onclick=()=>{stop();status('Render canceled.')};
  modal.addEventListener('close',()=>{
    stop();discard();source.removeAttribute('src');source.load();
  },{once:true});
  $('runPacket').onclick=async()=>{
    if(run)return;
    const token=run={};
    const [w,h]=resolutions[+$('packetSize').value],doc=editDocument(events,fps);
    const bar=$('packetProgress');
    bar.value=0;bar.hidden=$('cancelPacket').hidden=false;
    $('runPacket').hidden=true;
    $('packetSize').disabled=$('packetSilent').disabled=true;
    modal.querySelector('.packetGrid').inert=true;
    for(const el of modal.querySelectorAll('.packetGrid input,.packetGrid select,.packetGrid button')){
      if(!el.disabled){el.dataset.busy='1';el.disabled=true}
    }
    status('Starting the offline encoder…');
    const fail=msg=>{if(token===run){stop();status(msg,true)}};
    try{
      const {body,wasm}=await packetRuntime();
      if(run!==token)return;
      const u=URL.createObjectURL(new Blob([body],{type:'text/javascript'}));
      token.url=u; // Older WebKit may still be loading the worker after construction.
      token.worker=new Worker(u);
      token.worker.onerror=ev=>fail(ev.message||'Could not start the packet processor.');
      token.worker.onmessage=({data:d})=>{
        if(run!==token)return;
        if(d.error)return fail(d.error);
        if(d.pass){
          bar.value=(d.pass-1+d.done/d.total)/2;
          status((d.pass===1?'Encoding MPEG-4':'Decoding edits and saving H.264')+' · '+d.done+' / '+d.total+' frames');return;
        }
        if(!d.ok)return;
        result=new Blob([d.out],{type:'video/mp4'});dirty=true;stop();
        resultURL=URL.createObjectURL(result);player.src=resultURL;
        canvas.hidden=true;player.hidden=false;$('jog').disabled=true;
        $('savePacket').hidden=$('usePacket').hidden=false;
        $('monitorLabel').textContent='Rendered · '+w+' × '+h;
        $('frameLabel').textContent=n+' frames · '+fps+' fps';
        player.onloadedmetadata=()=>{player.currentTime=Math.max(0,e.start/fps-.35)};
        const picks=d.report.filter(x=>x.type==='bloom').map(x=>x.source);
        status('MP4 ready'+(picks.length?' · Bloom frames '+picks.join(', '):'')+'. Adjust any setting to render again.');
      };
      // WebKit file pages can fail synchronous Blob reads from a blob worker.
      // Transfer ownership of a single buffer on this path to avoid a second copy.
      const file=location.protocol==='file:'?await rawFile.arrayBuffer():rawFile;
      if(token!==run)return;
      token.worker.postMessage({file,doc,n,w,h,crop:bounds,vw,vh,muted:$('packetSilent').checked,wasm},
        file instanceof ArrayBuffer?[file]:[]);
    }catch(err){fail(err.message)}
  };
  const filename=state.name.replace(/[\\/:*?"<>|]/g,'-')+'-mosh.mp4';
  $('savePacket').onclick=async()=>{
    player.pause();
    try{if(await saveResult(result,filename))status('Saved '+filename)}
    catch{status('Could not save the file. Check the destination and free space.',true)}
  };
  $('usePacket').onclick=()=>{
    const file=new File([result],filename,{type:'video/mp4'});
    modal.addEventListener('close',()=>newSource(file),{once:true});
    close();
  };
  eventChoices();update('start');
};
$('codecInfo').onclick=()=>{
  dialog('Codec licenses','<p>The P-frame worker uses FFmpeg 7.1.3 and x264, compiled with Emscripten 3.1.69. The worker is distributed under GNU GPL version 2 or later, without warranty. Corresponding source and build scripts are in the Phasecut source download.</p><textarea id="notices" readonly rows="12" aria-label="License notices"></textarea>');
  $('notices').value=$('licenseText')?.textContent||'See codec/COPYING and codec/emscripten-notices.txt';
};
