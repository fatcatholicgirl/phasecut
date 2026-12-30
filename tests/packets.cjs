/* Check donor mapping, slider interactions and the actual standalone encoder.
 * Run after packing, with Playwright and ffmpeg/ffprobe on PATH. */
const assert=require('node:assert/strict');
const {chromium,webkit}=require('playwright');
const {pathToFileURL}=require('node:url');
const {execFileSync:run}=require('node:child_process');
const {packetPlan,frameAt}=require('../web/packet-plan');
assert.equal(frameAt(.25,10),2);
assert.equal(frameAt(.35,10),4);
const doc={fps:10,events:[
  {type:'bloom',start:.2,end:1,count:3,auto:{center:.5,radius:.3}},
  {type:'sequence',start:1.6,end:2.7,segments:[
    {type:'melt',donor_frame:8,skip_keyframes:true,count:4},
    {type:'bloom',source_frame:2,count:3},
    {type:'melt',donor:1.2}
  ]}
]};
const scores=new Uint32Array(30);
scores[4]=scores[6]=15;scores[10]=100;
const plan=packetPlan(doc,30,scores);
assert.deepEqual(Array.from(plan.key.keys()).filter(i=>plan.key[i]),[0,10,27]);
assert.deepEqual([...plan.map.slice(2,10)],[4,4,4,5,6,7,8,9]);
assert.deepEqual([...plan.map.slice(16,27)],[8,9,11,12,2,2,2,12,13,14,15]);
assert.throws(()=>packetPlan({...doc,keyframes:[.6]},30),/Recovery/);
assert.throws(()=>packetPlan({...doc,events:[...doc.events,doc.events[0]]},30),/Overlaps/);
console.log('Packet mapping, original donors, skipped keyframes and recovery OK');
(async()=>{
  const file='dist/motion.mp4',out='dist/motion-out.mp4';
  run('ffmpeg',['-v','error','-y','-f','lavfi','-i','testsrc2=size=320x180:rate=24:duration=3',
    '-f','lavfi','-i','sine=frequency=510:sample_rate=48000:duration=3','-c:v','libx264','-c:a','aac',file]);
  const wk=process.env.WEBKIT;
  const b=wk?await webkit.launch({executablePath:wk}):await chromium.launch({executablePath:process.env.CHROMIUM,args:['--enable-unsafe-swiftshader']});
  try{
    const p=await b.newPage({viewport:{width:1280,height:800}});
    const errors=[];p.on('pageerror',e=>errors.push(e.message));
    if(wk)await p.goto(pathToFileURL('dist/Phasecut.app/Contents/Resources/Phasecut.html').href);
    else{
      await p.route('http://localhost/**',r=>r.fulfill({path:'dist/Phasecut.html',contentType:'text/html'}));
      await p.goto('http://localhost/');
    }
    await p.waitForFunction(()=>!loading&&!!clip());
    await p.setInputFiles('#file',file);
    await p.waitForFunction(()=>!loading&&fileName==='motion.mp4');
    await p.click('#cropTool');await p.selectOption('#cropRatio','9:16');
    const pos=await p.locator('#cropBox').boundingBox();
    await p.mouse.move(pos.x+25,pos.y+50);await p.mouse.down();
    await p.mouse.move(pos.x+105,pos.y+50,{steps:6});await p.mouse.up();
    await p.click('#cropApply');
    const crop=await p.evaluate(()=>sourceRect());
    assert(crop.x>(320-crop.w)/2);
    assert.equal(crop.w*16,crop.h*9);
    await p.click('#undo');assert.equal(await p.evaluate(()=>displayCanvas.width),320);
    await p.click('#redo');assert.equal(await p.evaluate(()=>displayCanvas.width),crop.w);
    await p.click('#packetTool');
    await p.selectOption('#packetMode','3');
    const set=async(id,value)=>{await p.fill('#num-'+id,String(value));await p.press('#num-'+id,'Enter')};
    await set('start',6);await set('copies',4);await set('jump',6);await set('donor',36);
    await p.uncheck('#autoMotion');await set('source',15);
    await p.click('#addEvent');await p.selectOption('#packetMode','1');
    await p.click('#removeEvent');
    await p.click('#runPacket');await p.click('#cancelPacket');
    await p.click('#runPacket');
    await p.waitForFunction(()=>!$('savePacket').hidden||$('packetStatus').classList.contains('error'),null,{timeout:90000});
    assert.match(await p.textContent('#packetStatus'),/Bloom frames 15/);
    const [down]=await Promise.all([p.waitForEvent('download'),p.click('#savePacket')]);
    await down.saveAs(out);
    const probe=JSON.parse(run('ffprobe',['-v','error','-show_streams','-of','json',out]));
    const [v,a]=probe.streams;
    assert.equal(v.codec_name,'h264');assert.equal(v.profile,'High');
    assert.equal(+v.nb_frames,72);assert.equal(v.width,crop.w);assert.equal(v.height,crop.h);
    assert.equal(a.codec_name,'aac');assert(Math.abs(+v.duration-Number(a.duration))<.025);
    const hash=f=>run('ffmpeg',['-v','error','-i',f,'-map','0:a','-c','copy','-f','hash','-']).toString();
    assert.equal(hash(file),hash(out));
    // Mosh must persist between replacements and recovery, then snap back.
    function raw(src,filter){
      return run('ffmpeg',['-v','error','-i',src,'-vf',filter+'scale=64:72','-pix_fmt','gray','-f','rawvideo','-']);
    }
    const clean=raw(file,`crop=${crop.w}:${crop.h}:${crop.x}:${crop.y},`),damaged=raw(out,'');
    function diff(i){
      let d=0;
      for(let p=i*4608;p<(i+1)*4608;p++)d+=Math.abs(clean[p]-damaged[p]);
      return d/4608;
    }
    assert(diff(29)>diff(30)+1,'Effect should end on the recovery I-frame');
    assert(diff(30)<4,'Recovery must restore a clean picture');
    await p.click('#usePacket');await p.click('#replace');
    await p.waitForFunction(()=>!loading&&fileName==='motion-mosh.mp4');
    assert.equal(await p.evaluate(()=>displayCanvas.height),crop.h);
    assert.deepEqual(errors,[]);
    console.log('Crop, undo, multiple events, cancellation, rendering, AAC copy, recovery and reimport OK');
  }finally{await b.close()}
})().catch(err=>{console.error(err);process.exitCode=1});
