// Smoke-test the exact file bundled inside the app using Playwright WebKit.
// A Linux WebKit run does not exercise AppKit, Gatekeeper, or Apple's codecs.
const {webkit}=require('playwright');
const {pathToFileURL}=require('node:url');
const assert=require('node:assert/strict');
(async()=>{
  const browser=await webkit.launch({executablePath:process.env.WEBKIT});
  try{
    const page=await browser.newPage({viewport:{width:1280,height:800}});
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    const waitForVideo=()=>page.waitForFunction(()=>!loading&&!!peaks&&thumbnails.filter(Boolean).length===36);
    const entry=pathToFileURL('dist/Phasecut.app/Contents/Resources/Phasecut.html').href;
    await page.goto(entry);
    await waitForVideo();
    assert.equal(await page.evaluate(()=>video.currentTime),3.25);
    await page.setInputFiles('#file','web/drift.mp4');
    await page.waitForFunction(()=>fileName==='drift.mp4');
    await waitForVideo();
    assert.equal(await page.evaluate(()=>video.currentTime),0);
    await page.click('#play');
    await page.waitForFunction(()=>time>.3);
    await page.click('#play');
    await page.click('#stackAll');
    assert.equal(await page.evaluate(()=>activeSmears(clip().fx).length),6);
    await page.click('#split');
    assert.equal(await page.evaluate(()=>state.clips.length),2);
    await page.click('#undo');
    assert.equal(await page.evaluate(()=>state.clips.length),1);
    await page.click('#project');
    await page.click('#rename');
    await page.fill('#newName','Monterey test');
    await page.click('#apply');
    assert.equal(await page.textContent('#name'),'Monterey test');
    assert.deepEqual(errors,[]);
    console.log('WebKit file load, filmstrip, audio waveform, import, playback, layers, split, undo and dialog OK');
    console.log('MediaRecorder available:',await page.evaluate(()=>!!window.MediaRecorder));
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
