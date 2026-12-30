/* Plan in zero-based frame indices. Keep a pristine source map for every donor. */
const packetSpeeds=['ultrafast','superfast','veryfast','faster','fast','medium','slow','slower','veryslow'];
// A held output slot: the decoder receives nothing and repeats its last picture.
const PACKET_HOLD=-1;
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
  const keepKeys=doc.keepKeys!==false,clearEvery=doc.clearEvery??0;
  check(Number.isInteger(clearEvery)&&clearEvery>=0&&clearEvery<=7200,'Clean-frame cadence must be a whole number of frames.');
  const windows=doc.events.map((e,i)=>{
    const verify=(ok,msg)=>check(ok,'Event '+(i+1)+' · '+msg);
    const parts=e.type==='sequence'?e.segments:[e];
    verify(Array.isArray(parts)&&parts.length&&parts.length<=128,'Add one or more segments.');
    const repeat=e.repeat??1;
    verify(Number.isInteger(repeat)&&repeat>=1&&repeat<=64,'Check the repeat count.');
    const start=frameAt(e.start,fps),cycle=frameAt(e.end,fps)-start,end=start+cycle*repeat;
    verify(start>0&&cycle>0&&end<=n,'The event must start after frame 0 and end within the source.');
    return {start,cycle,end,repeat,i,parts};
  }).sort((a,b)=>a.start-b.start);
  key[0]=1;
  for(const t of doc.keyframes||[]){
    const i=frameAt(t,fps);check(i<=n,'A recovery keyframe falls past the source.');if(i<n)key[i]=1;
  }
  let prev=-1;
  for(const {start,end,i} of windows){
    check(start>=prev,'Event '+(i+1)+' · Overlaps another event.');prev=end;
  }
  // Recovery frames of the private stream: frame 0, the end of an event and
  // each repeat boundary, the start of a keyframe-repeat event, and the
  // optional clean-frame cadence outside events. A Break (hold) never resets,
  // and keepKeys:false keeps every effect on one dirty decode chain.
  const reserved=new Uint8Array(n); // slots that intentionally show a clean picture
  for(const {start,cycle,repeat,parts} of windows){
    const recovers=parts[parts.length-1].type!=='hold';
    if(parts[0].type==='key'){key[start]=1;reserved[start]=1}
    if(recovers&&keepKeys){
      for(let k=1;k<repeat;k++){key[start+k*cycle]=1;reserved[start+k*cycle]=1}
      if(start+cycle*repeat<n)key[start+cycle*repeat]=1;
    }
  }
  if(clearEvery>0)for(let i=clearEvery;i<n;i+=clearEvery)
    if(!windows.some(w=>i>=w.start&&i<w.end))key[i]=1;
  for(const {start,end,i} of windows){
    const verify=(ok,msg)=>check(ok,'Event '+(i+1)+' · '+msg);
    for(let j=start;j<end;j++)verify(reserved[j]||!key[j],'Recovery keyframe '+j+' falls inside the effect.');
  }
  function fitCounts(counts,avail){
    const n=counts.length,sum=counts.reduce((s,c)=>s+c,0);
    if(sum<=avail)return counts;
    check(avail>=n,'The segments run past the event.');
    const raw=counts.map(c=>c*avail/sum),out=raw.map(v=>Math.max(1,Math.floor(v)));
    let total=out.reduce((s,c)=>s+c,0);
    while(total>avail){
      const i=out.indexOf(Math.max(...out));
      if(out[i]<=1)break;
      out[i]--;total--;
    }
    raw.map((v,i)=>({i,f:v-Math.floor(v)})).sort((a,b)=>b.f-a.f).forEach(({i})=>{
      if(total<avail){out[i]++;total++}
    });
    return out;
  }
  for(const {start,cycle,end,repeat,i,parts} of windows){
    const verify=(ok,msg)=>check(ok,'Event '+(i+1)+' · '+msg);
    for(let c=0;c<repeat;c++){
      const from=start+c*cycle,to=from+cycle;
      let at=reserved[from]?from+1:from;
      const avail=to-at;
      const counts=parts.map((part,j)=>part.count??(j===parts.length-1?null:0));
      const blank=counts[counts.length-1]==null;
      const known=counts.map((count,j)=>count==null?0:count);
      if(blank){
        const used=known.slice(0,-1).reduce((s,c)=>s+c,0);
        if(used>=avail&&avail>=parts.length){
          const fitted=fitCounts(known.slice(0,-1),avail-1);
          fitted.forEach((count,j)=>known[j]=count);
        }
        known[known.length-1]=Math.max(1,avail-known.slice(0,-1).reduce((s,c)=>s+c,0));
      }
      const fitted=fitCounts(known,avail);
      parts.forEach((part,j)=>{
        const remaining=to-at;
        if(remaining<=0)return;
        let len=fitted[j];
        verify(part.count==null?j===parts.length-1:Number.isInteger(part.count)&&part.count>0,'Check the segment lengths. Only the last count can be blank.');
        verify(Number.isInteger(len)&&len>0,'Check the segment lengths. Only the last count can be blank.');
        if(len>remaining){
          verify(j===parts.length-1,'Check the segment lengths. Only the last segment can be clipped.');
          len=remaining;
        }
        if(part.type==='bloom'){
          verify(!(part.source_frame!=null&&part.auto!=null),'Choose either automatic motion or a frame.');
          let source=part.source_frame;
          if(source==null){
            const c0=frameAt(part.auto?.center??at/fps,fps),r=frameAt(part.auto?.radius??.35,fps);
            let best=-1;
            for(let k=Math.max(1,c0-r);k<=Math.min(n-1,c0+r);k++){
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
            verify(!key[k],'Donor crosses keyframe '+k+'. Move the donor or shorten the jump.');
            map[pos]=k++;
          }
        }else if(part.type==='hold'){
          // Break: no decoder input. The following mapped packets reference
          // frames that were skipped, so the resume smears the last picture.
          verify(at>0,'Hold needs a decoded picture before it.');
          map.fill(PACKET_HOLD,at,at+len);
        }else if(part.type==='key'){
          // Keyframe repeat: decode a recovery frame again and again.
          const k=index(part.frame??at,'Key frame');
          verify(key[k]===1,'Keyframe repeat needs a recovery frame.');
          map.fill(k,at,at+len);
        }else verify(false,'Choose Glide, Jump melt, Break or Keyframe repeat.');
        report.push({type:part.type,start:at,length:len,source:map[at]});
        at+=len;
      });
      verify(at<=to,'The segments run past the event.');
    }
  }
  return {key,map,report,quant,intra,crf,speed};
}
if(typeof module==='object')module.exports={packetPlan,frameAt,PACKET_HOLD};
