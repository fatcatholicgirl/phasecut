// Check rapid play/pause handling and WebGL context recovery.
// Run after "python3 pack.py" with Playwright and CHROMIUM set.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM,args:['--enable-unsafe-swiftshader']});
  try{
    const p=await browser.newPage({viewport:{width:1280,height:800}});
    p.setDefaultTimeout(15000);
    const errors=[];
    p.on('pageerror',e=>{errors.push(e.message);console.error(e)});
    await p.addInitScript(()=>{
      const play=HTMLMediaElement.prototype.play;
      HTMLMediaElement.prototype.play=function(){
        return new Promise((resolve,reject)=>setTimeout(()=>play.call(this).then(resolve,reject),180));
      };
    });
    await p.route('http://localhost/**',r=>r.fulfill({path:'dist/Phasecut.html',contentType:'text/html'}));
    await p.goto('http://localhost/');
    await p.waitForFunction(()=>!loading&&!!clip());
    await p.click('#play');
    await p.click('#play');
    await p.click('#play');
    await p.waitForTimeout(400);
    assert.equal(await p.evaluate(()=>playing),true);
    assert.equal(await p.getAttribute('#play','aria-label'),'Pause (Space)');
    await p.click('#play');
    await p.waitForTimeout(250);
    assert.equal(await p.evaluate(()=>playing),false);
    const lost=await p.evaluate(()=>{
      const gl=$('screen').getContext('webgl2');
      const ext=gl&&gl.getExtension('WEBGL_lose_context');
      if(!ext)return false;
      window.previewLose=ext;
      ext.loseContext();
      return true;
    });
    assert.equal(lost,true);
    await p.waitForFunction(()=>$('toast').textContent.includes('graphics preview'));
    await p.evaluate(()=>window.previewLose.restoreContext());
    await p.waitForFunction(()=>{
      try{return !!$('screen').getContext('webgl2')&&!$('screen').getContext('webgl2').isContextLost()}
      catch{return false}
    });
    await p.evaluate(()=>render(true));
    assert.equal(await p.evaluate(()=>$('screen').getContext('webgl2')?.getError()||0),0);
    assert.deepEqual(errors,[]);
    console.log('Play/pause race and WebGL context restore OK');
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
