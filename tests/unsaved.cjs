// Check unsaved-edit warnings, P-frame dirty tracking and stale filmstrips.
// Run after "python3 pack.py" with Playwright and CHROMIUM set.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM,args:['--enable-unsafe-swiftshader']});
  try{
    const p=await browser.newPage({viewport:{width:1280,height:800}});
    p.setDefaultTimeout(15000);
    const errors=[];
    p.on('pageerror',e=>{errors.push(e.message);console.error(e)});
    await p.addInitScript(()=>{
      const add=HTMLMediaElement.prototype.addEventListener;
      HTMLMediaElement.prototype.addEventListener=function(type,listener,opts){
        if(type==='loadeddata'&&this.muted&&this.preload==='auto'){
          return add.call(this,type,event=>setTimeout(()=>listener.call(this,event),350),opts);
        }
        return add.call(this,type,listener,opts);
      };
    });
    await p.route('http://localhost/**',r=>r.fulfill({path:'dist/Phasecut.html',contentType:'text/html'}));
    await p.goto('http://localhost/');
    await p.waitForFunction(()=>!loading&&!!clip());
    assert.equal(await p.evaluate(()=>dirty),false);
    const unload=dirty=>{
      return p.evaluate(flag=>{
        dirty=flag;
        const event=new Event('beforeunload',{cancelable:true});
        return !dispatchEvent(event);
      },dirty);
    };
    assert.equal(await unload(false),false);
    assert.equal(await unload(true),true);
    await p.evaluate(()=>{dirty=false});
    await p.click('#packetTool');
    await p.waitForSelector('#packetMode');
    assert.equal(await p.evaluate(()=>dirty),false);
    await p.click('#close');
    await p.waitForFunction(()=>!$('modal').open);
    assert.equal(await p.evaluate(()=>dirty),false);
    await p.click('#packetTool');
    await p.fill('#num-start','8');await p.press('#num-start','Enter');
    assert.equal(await p.evaluate(()=>dirty),true);
    await p.click('#close');
    execFileSync('ffmpeg',['-loglevel','error','-y','-f','lavfi','-i','testsrc2=size=320x180:rate=24:duration=2.5',
      '-c:v','libx264','-pix_fmt','yuv420p','dist/unsaved-in.mp4']);
    await p.setInputFiles('#file','dist/unsaved-in.mp4');
    await p.waitForSelector('#replace');
    await p.click('#cancel');
    assert.equal(await p.evaluate(()=>fileName),'Neon Drift.mp4');
    await p.evaluate(()=>{dirty=false;historyBack=[];historyNext=[]});
    await p.click('#packetTool');
    await p.click('#addEvent');
    assert.equal(await p.evaluate(()=>dirty),true);
    await p.click('#removeEvent');
    await p.click('#close');
    await p.evaluate(()=>{dirty=false});
    await p.click('#packetTool');
    await p.selectOption('#packetMode','1');
    assert.equal(await p.evaluate(()=>dirty),true);
    await p.click('#close');
    await p.evaluate(()=>{dirty=false});
    await p.click('#packetTool');
    await p.uncheck('#keepRecovery');
    await p.fill('#num-clearEvery','12');await p.press('#num-clearEvery','Enter');
    await p.fill('#num-repeat','2');await p.press('#num-repeat','Enter');
    assert.equal(await p.evaluate(()=>dirty),true);
    await p.click('#close');
    await p.click('#packetTool');
    assert.equal(await p.isChecked('#keepRecovery'),false);
    assert.equal(await p.inputValue('#num-clearEvery'),'12');
    assert.equal(await p.inputValue('#num-repeat'),'2');
    await p.click('#close');
    await p.evaluate(()=>{dirty=false});
    await p.setInputFiles('#file','dist/unsaved-in.mp4');
    await p.waitForFunction(()=>!loading&&fileName==='unsaved-in.mp4');
    await p.click('#packetTool');
    await p.click('#runPacket');
    await p.waitForFunction(()=>!$('savePacket').hidden||$('packetStatus').classList.contains('error'),null,{timeout:90000});
    assert.match(await p.textContent('#packetStatus'),/MP4 ready/);
    assert.equal(await p.evaluate(()=>dirty),true);
    await p.click('#close');
    await p.evaluate(()=>{dirty=false});
    await p.evaluate(()=>load());
    await p.waitForFunction(()=>!loading&&fileName==='Neon Drift.mp4');
    await p.setInputFiles('#file','dist/unsaved-in.mp4');
    await p.waitForFunction(()=>!loading&&fileName==='unsaved-in.mp4');
    await p.waitForFunction(()=>thumbnails.filter(Boolean).length===thumbnails.length&&thumbnails.length>0);
    const expected=await p.evaluate(()=>Math.min(72,Math.max(18,Math.ceil(sourceDuration*3))));
    assert.equal(await p.evaluate(()=>thumbnails.length),expected);
    assert.equal(await p.evaluate(()=>dirty),false);
    assert.deepEqual(errors,[]);
    console.log('Unsaved close warning, P-frame dirty tracking and filmstrip revision OK');
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
