// Isolated, single-use codec runtime. WORKERFS reads from the original Blob
// on demand. Terminating the worker releases all packets on cancel or finish.
self.onmessage=async({data})=>{
  try{
    const {file,doc,n,w,h,crop,vw,vh,muted}=data;
    const plan=packetPlan(doc,n);
    const wasmBinary=typeof data.wasm==='string'?Uint8Array.from(atob(data.wasm),c=>c.charCodeAt(0)):data.wasm;
    const m=await PhaseCodec({wasmBinary});
    m.FS.mkdir('/source');
    if(file instanceof ArrayBuffer)m.FS.writeFile('/source/video',new Uint8Array(file),{canOwn:true});
    else m.FS.mount(m.WORKERFS,{blobs:[{name:'video',data:file}]},'/source');
    const ptr=m._malloc(n*4);
    if(!ptr)throw Error('Insufficient memory for frame map.');
    m.HEAPU32.set(plan.key,ptr>>>2);
    const count=m._prepare(doc.fps,n,+muted,w,h,crop.x,crop.y,crop.w,crop.h,vw,vh,ptr,plan.quant,plan.intra);
    if(count===-2)throw Error('Could not decode this audio track. Enable Mute audio or import an MP4 with AAC sound.');
    if(count===-3)throw Error('The compressed stream exceeds 256 MB. Choose a smaller resolution.');
    if(count!==n)throw Error('Could not prepare the source. Try an H.264 MP4 with a constant frame rate.');
    const start=m._scores()>>>2;
    const edit=packetPlan(doc,n,m.HEAPU32.subarray(start,start+n));
    m.HEAPU32.set(edit.map,ptr>>>2);
    if(m._bake(ptr,edit.crf,edit.speed)!==n)throw Error('The decoder could not rebuild every frame. Try a different donor.');
    const out=m.FS.readFile('/output.mp4');
    self.postMessage({ok:true,out,report:edit.report},[out.buffer]);
  }catch(e){self.postMessage({error:e.message||'Could not process the source.'})}
};
