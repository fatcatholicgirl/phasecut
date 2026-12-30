'use strict';
const cropBuffer=document.createElement('canvas');
function sourceRect(){
  return state.crop||{x:0,y:0,w:video.videoWidth,h:video.videoHeight};
}
function croppedSource(){
  if(!state.crop)return video;
  const {x,y,w,h}=state.crop;
  if(cropBuffer.width!==displayCanvas.width||cropBuffer.height!==displayCanvas.height){
    cropBuffer.width=displayCanvas.width;cropBuffer.height=displayCanvas.height;
  }
  cropBuffer.getContext('2d').drawImage(video,x,y,w,h,0,0,cropBuffer.width,cropBuffer.height);
  return cropBuffer;
}
function syncCrop(){
  resize(previewSize());
  $('cropTool').setAttribute('aria-pressed',!!state.crop);
  $('cropTool').querySelector('span').textContent=state.crop?.ratio&&state.crop.ratio!=='Free'?state.crop.ratio:'Crop';
  if(displayCanvas.classList.contains('scaled'))$('scale-menu').firstChild.click();
}
$('cropTool').onclick=()=>{
  if(!clip()||loading||rendering)return;
  pause();
  const W=video.videoWidth,H=video.videoHeight,rect={...sourceRect()};
  const options=['Original','Free','16:9','9:16','1:1','4:5','5:4','4:3','3:4','3:2','2:3','21:9'];
  dialog('Crop & aspect ratio',`
    <div id="cropStage"><canvas id="cropImg"></canvas><div id="cropBox" aria-label="Drag to reposition crop">
      ${['nw','ne','sw','se'].map(c=>'<b data-dir="'+c+'"></b>').join('')}
    </div></div>
    <div class="cropFields"><label>Aspect ratio<select id="cropRatio">${options.map(o=>'<option>'+o+'</option>').join('')}</select></label>
    ${['Width','Height'].map(t=>'<label>'+t+'<input type="number" step="2" min="2" id="crop'+t+'"></label>').join('')}</div>
    <p>Drag inside the frame to move it or pull a corner to resize. Choose Free for custom dimensions. Applies to the full project.</p>
    <footer><button id="cropReset" class="btn">Reset</button><div class="grow"></div><button id="cropCancel">Cancel</button><button id="cropApply" class="btn primary">Apply crop</button></footer>`);
  $('modal').className='cropDialog';
  const box=$('cropBox'),stage=$('cropStage'),canvas=$('cropImg'),select=$('cropRatio');
  canvas.width=Math.min(W,1440);canvas.height=Math.round(canvas.width*H/W);
  stage.style.width='min(100%, '+(52*W/H)+'vh)';
  canvas.getContext('2d').drawImage(video,0,0,canvas.width,canvas.height);
  select.value=rect.ratio||'Original';
  $('cropWidth').max=W;$('cropHeight').max=H;
  const even=x=>Math.max(2,Math.round(x/2)*2);
  function sync(){
    rect.x=clamp(Math.round(rect.x/2)*2,0,W-rect.w);
    rect.y=clamp(Math.round(rect.y/2)*2,0,H-rect.h);
    Object.assign(box.style,{left:100*rect.x/W+'%',top:100*rect.y/H+'%',width:100*rect.w/W+'%',height:100*rect.h/H+'%'});
    $('cropWidth').value=rect.w;$('cropHeight').value=rect.h;
  }
  function fit(w,h,mw,mh){
    const ratio=select.value;
    if(ratio==='Free'){
      rect.w=clamp(even(w),Math.min(16,mw),mw);
      rect.h=clamp(even(h),Math.min(16,mh),mh);
    }else{
      let [a,b]=ratio==='Original'?[W,H]:ratio.split(':').map(Number);
      const gcd=(x,y)=>y?gcd(y,x%y):x;
      const d=gcd(a,b);a/=d;b/=d;
      const max=Math.floor(Math.min(mw/a,mh/b)/2)*2,min=2*Math.ceil(8/Math.min(a,b));
      if(max<min||Math.max(a,b)>80){
        const s=clamp(Math.min(w/a,h/b),Math.min(16/Math.min(a,b),mw/a,mh/b),Math.min(mw/a,mh/b));
        rect.w=Math.min(even(a*s),mw);rect.h=Math.min(even(b*s),mh);
      }else{
        const scale=clamp(even(Math.min(w/a,h/b)),min,max);
        rect.w=a*scale;rect.h=b*scale;
      }
    }
  }
  function center(w,h,cx,cy){
    fit(w,h,W,H);rect.x=cx-rect.w/2;rect.y=cy-rect.h/2;sync();
  }
  select.onchange=()=>{if(select.value!=='Free')center(W,H,W/2,H/2)};
  $('cropWidth').onchange=()=>center(+$('cropWidth').value,select.value==='Free'?rect.h:H,rect.x+rect.w/2,rect.y+rect.h/2);
  $('cropHeight').onchange=()=>center(select.value==='Free'?rect.w:W,+$('cropHeight').value,rect.x+rect.w/2,rect.y+rect.h/2);
  let drag;
  box.onpointerdown=e=>{
    e.preventDefault();box.setPointerCapture(e.pointerId);
    drag={...rect,dir:e.target.dataset.dir,x0:e.clientX,y0:e.clientY};
  };
  box.onlostpointercapture=()=>{drag=null};
  box.onpointermove=e=>{
    if(!drag)return;
    const dx=(e.clientX-drag.x0)*W/stage.clientWidth,dy=(e.clientY-drag.y0)*H/stage.clientHeight;
    if(!drag.dir){rect.x=drag.x+dx;rect.y=drag.y+dy}
    else{
      const west=drag.dir.includes('w'),north=drag.dir.includes('n');
      const x=drag.x+(west?drag.w:0),y=drag.y+(north?drag.h:0);
      fit(drag.w+(west?-dx:dx),drag.h+(north?-dy:dy),west?x:W-x,north?y:H-y);
      rect.x=x-(west?rect.w:0);rect.y=y-(north?rect.h:0);
    }
    sync();
  };
  $('cropReset').onclick=()=>{select.value='Original';Object.assign(rect,{x:0,y:0,w:W,h:H});sync()};
  $('cropCancel').onclick=close;
  $('cropApply').onclick=()=>{
    save();state.crop=rect.w===W&&rect.h===H?null:{...rect,ratio:select.value};
    syncCrop();render(true);close();
  };
  sync();
};
