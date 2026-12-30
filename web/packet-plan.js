/* Plan in zero-based frame indices. Keep a pristine source map for every donor. */
const packetSpeeds=['ultrafast','superfast','veryfast','faster','fast','medium','slow','slower','veryslow'];
function packetRate(value){
  if(typeof value==='string'&&/^\d+\/\d+$/.test(value)){
    const [a,b]=value.split('/').map(Number);value=a/b;
  }
  if(!Number.isInteger(value)||value<1||value>120)throw Error('Choose an integer frame rate from 1 to 120 fps.');
  return value;
}
function frameAt(seconds,rate){
  if(!Number.isFinite(seconds)||seconds<0)throw Error('Times must be zero or positive seconds.');
  const v=seconds*rate,n=Math.floor(v);
  return Math.abs(v-n-.5)<1e-9?n+(n%2):Math.round(v);
}
function packetPlan(doc,n,scores){
  const fps=packetRate(doc.fps),key=new Int32Array(n),map=Int32Array.from({length:n},(_,i)=>i),report=[];
  function check(ok,msg){if(!ok)throw Error(msg)}
  const index=(x,name)=>{check(Number.isInteger(x)&&x>=0&&x<n,name+' is outside the source.');return x};
  check(n>=2&&n<=7200,'Use a source with 2 to 7,200 frames.');
  check(Array.isArray(doc.events)&&doc.events.length&&doc.events.length<=128,'Add between 1 and 128 events.');
  check(Array.isArray(doc.keyframes||[]),'Expected keyframe times in seconds.');
  const quant=doc.quality??3,intra=doc.intra_penalty??10000,crf=doc.export?.crf??18,speed=packetSpeeds.indexOf(doc.export?.preset??'superfast');
  check(Number.isInteger(quant)&&quant>=1&&quant<=31,'MPEG-4 quality must be 1–31.');
  check(Number.isInteger(intra)&&intra>=0&&intra<=1073741823,'Invalid intra penalty.');
  check(Number.isInteger(crf)&&crf>=0&&crf<=51&&speed>=0,'Invalid H.264 export settings.');
  key[0]=1;
  for(const t of doc.keyframes||[]){
    const i=frameAt(t,fps);check(i<=n,'A recovery keyframe falls past the source.');if(i<n)key[i]=1;
  }
  const windows=doc.events.map((e,i)=>{
    const start=frameAt(e.start,fps),end=frameAt(e.end,fps);
    check(start>0&&end>start&&end<=n,'Event '+(i+1)+' must start after frame 0 and end within the source.');
    if(end<n)key[end]=1;
    return {start,end,i,e};
  }).sort((a,b)=>a.start-b.start);
  let prev=-1;
  for(const {start,end,i,e} of windows){
    const verify=(ok,msg)=>check(ok,'Event '+(i+1)+' · '+msg);
    verify(start>=prev,'Overlaps another event.');prev=end;
    for(let j=start;j<end;j++)verify(!key[j],'Recovery keyframe '+j+' falls inside the effect.');
    const parts=e.type==='sequence'?e.segments:[e];
    verify(Array.isArray(parts)&&parts.length&&parts.length<=128,'Add one or more segments.');
    let at=start;
    parts.forEach((part,j)=>{
      const len=part.count??(j===parts.length-1?end-at:0);
      verify(Number.isInteger(len)&&len>0&&at+len<=end,'Check the segment lengths. Only the last count can be blank.');
      if(part.type==='bloom'){
        verify(!(part.source_frame!=null&&part.auto!=null),'Choose either automatic motion or a frame.');
        let source=part.source_frame;
        if(source==null){
          const c=frameAt(part.auto?.center??at/fps,fps),r=frameAt(part.auto?.radius??.35,fps);
          let best=-1;
          for(let k=Math.max(1,c-r);k<=Math.min(n-1,c+r);k++){
            if(!key[k]&&(scores?.[k]??0)>best){best=scores?.[k]??0;source=k}
          }
          verify(best>=0,'No P-frame in the motion search window.');
        }
        verify(!key[index(source,'Bloom frame')],'A bloom needs a P-frame, not a recovery frame.');
        map.fill(source,at,at+len);
      }else if(part.type==='melt'){
        verify((part.donor!=null)!==(part.donor_frame!=null),'Choose one donor time or frame.');
        verify(part.skip_keyframes==null||typeof part.skip_keyframes==='boolean','Invalid skip keyframes option.');
        let k=index(part.donor_frame??frameAt(part.donor,fps),'Donor');
        for(let pos=at;pos<at+len;pos++){
          if(part.skip_keyframes)while(k<n&&key[k])k++;
          verify(k<n,'Donor runs past the source.');
          verify(!key[k],'Donor crosses keyframe '+k+'. Enable Skip I-frames or move the donor.');
          map[pos]=k++;
        }
      }else verify(false,'Choose Bloom or Jump melt.');
      report.push({type:part.type,start:at,length:len,source:map[at]});
      at+=len;
    });
  }
  return {key,map,report,quant,intra,crf,speed};
}
if(typeof module==='object')module.exports={packetPlan,frameAt};
