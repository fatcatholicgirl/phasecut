// Run after "python3 pack.py". Playwright serves the file from memory so tests
// don't depend on browser policy for navigating to file: URLs or an HTTP server.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM,args:['--enable-unsafe-swiftshader']});
  try{
    const p=await browser.newPage({viewport:{width:1280,height:800}});
    p.setDefaultTimeout(12000);
    const errors=[];
    p.on('pageerror',e=>{errors.push(e.message);console.error(e)});
    p.on('console',e=>{if(e.type()==='error')console.error(e.text())});
    if(process.env.SOFTWARE)await p.addInitScript(()=>{
      const get=HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext=function(type,...args){return type==='webgl2'?null:get.call(this,type,...args)};
    });
    await p.route('http://localhost/**',r=>r.fulfill({path:'dist/Phasecut.html',contentType:'text/html'}));
    await p.goto('http://localhost/');
    await p.waitForFunction(()=>!!peaks&&thumbnails.filter(Boolean).length>=12);
    assert.equal(await p.evaluate(()=>total()),12);
    const frame=()=>p.evaluate(()=>$('screen').toDataURL('image/jpeg').slice(0,8000));
    const initial=await frame();
    await p.click('#compare');assert.notEqual(await frame(),initial);
    await p.click('#compare');
    assert.equal(await p.evaluate(()=>!!$('screen').getContext('webgl2')),!process.env.SOFTWARE);
    const style=name=>p.click('button[data-smear="'+name+'"]');
    const number=async(id,value)=>{
      await p.fill('#'+id+'Num',String(value));await p.press('#'+id+'Num','Enter');
    };
    await p.click('#crt .switch');
    const results=new Set();
    for(const mode of ['Classic','Flow','Streak','Melt','Bloom','Echo']){
      await style(mode);
      assert.equal(await p.locator('#reach').isVisible(),mode!=='Classic');
      assert.equal(await p.locator('#angle').isVisible(),['Streak','Melt','Echo'].includes(mode));
      const image=await frame();
      results.add(image);
      if(mode==='Melt')assert.equal(await p.inputValue('#angle'),'90');
      if(mode==='Bloom'){
        await p.click('#inward');assert.notEqual(await frame(),image);
        await p.click('#outward');assert.equal(await frame(),image);
      }
      if(mode==='Classic')continue;
      await number('reach',285);assert.notEqual(await frame(),image);
      await number('reach',128);
      if(await p.locator('#angle').isVisible()){
        await number('angle',211);assert.notEqual(await frame(),image);
        await p.click('#undo');assert.equal(await frame(),image);
      }
      await p.click('#play');
      await p.waitForFunction(start=>time>start+.18,await p.evaluate(()=>time));
      await p.click('#play');
      assert.equal(await p.evaluate(()=>$('screen').getContext('webgl2')?.getError()||0),0);
      await p.evaluate(async()=>{
        seek(3.25);
        if(video.seeking)await once(video,'seeked');
      });
    }
    assert.equal(results.size,6);
    await p.click('#reset');assert.equal(await p.evaluate(()=>clip().fx.smear),'Classic');
    await p.click('button[data-key="Glitch"]');
    await style('Streak');await number('angle',43);
    console.log('Six distinct styles, playback, reach, direction and reset OK');
    await p.click('#split');
    await style('Melt');
    assert.deepEqual(await p.evaluate(()=>state.clips.map(c=>[c.fx.smear,c.fx.angle])),[['Streak',43],['Melt',90]]);
    await p.click('button[data-key="8-Bit"]');
    assert.deepEqual(await p.evaluate(()=>state.clips.map(c=>c.fx.pixels)),[false,true]);
    await p.click('#duplicate');assert.equal(await p.evaluate(()=>state.clips.length),3);
    await p.click('#delete');await p.click('#undo');await p.click('#redo');
    assert.equal(await p.evaluate(()=>state.clips.length),2);
    await p.click('#more');await p.click('#fitTime');
    await p.click('#play');await p.waitForTimeout(700);
    await p.click('#play');
    assert.ok(await p.evaluate(()=>time>3.25));
    assert.equal(await p.evaluate(()=>$('screen').getContext('webgl2')?.getError()||0),0);
    console.log('Demo, playback, effects, split and history OK');
    execFileSync('ffmpeg',['-loglevel','error','-y','-ss','2','-t','2.5','-i','web/drift.mp4','-vf','scale=640:360','-c:v','libx264','-c:a','aac','dist/test-in.mp4']);
    await p.setInputFiles('#file','dist/test-in.mp4');await p.click('#replace');
    await p.waitForFunction(()=>fileName==='test-in.mp4'&&!!peaks);
    assert.equal(await p.evaluate(()=>clip().fx.mosh),false);
    assert.equal(await p.evaluate(()=>rate()),24);
    await p.click('button[data-key="Glitch"]');
    await style('Melt');await number('reach',165);
    await p.fill('#amountNum','77');await p.press('#amountNum','Enter');
    assert.equal(await p.evaluate(()=>clip().fx.amount),77);
    const box=await p.locator('.handle[data-edge=end]').boundingBox();
    await p.mouse.move(box.x+4,box.y+21);await p.mouse.down();
    await p.mouse.move(box.x-165,box.y+21,{steps:5});await p.mouse.up();
    const d=await p.evaluate(()=>total());assert.ok(d<2.2&&d>1.8,d);
    await p.evaluate(()=>seek(1));
    await p.click('#split');await style('Echo');
    assert.deepEqual(await p.evaluate(()=>state.clips.map(c=>[c.fx.smear,c.fx.reach])),[['Melt',165],['Echo',165]]);
    await p.click('#export');await p.click('#startExport');await p.click('#cancelExport');
    await p.waitForFunction(()=>!rendering);assert.equal(await p.evaluate(()=>time),1);
    await p.click('#export');console.log(await p.locator('#format').textContent());
    const downloaded=p.waitForEvent('download');
    await p.click('#startExport');const download=await downloaded;
    const path='dist/export-'+download.suggestedFilename();await download.saveAs(path);
    const media=JSON.parse(execFileSync('ffprobe',['-v','error','-show_streams','-show_format','-of','json',path]));
    assert.equal(media.streams.length,2);
    const v=media.streams.find(stream=>stream.codec_type==='video');
    assert.equal(v.width,640);assert.equal(v.height,360);
    console.log('Exported',v.codec_name,'duration',media.format.duration,'target',d,'frames',v.nb_frames);
    assert.ok(Math.abs(+media.format.duration-d)<.5);
    execFileSync('ffmpeg',['-v','error','-xerror','-i',path,'-enc_time_base:v','demux','-fps_mode','passthrough','-f','null','-']);
    const pcm=execFileSync('ffmpeg',['-v','error','-i',path,'-vn','-ac','1','-ar','8000','-f','s16le','-']);
    assert.ok(pcm.some(b=>b>0),'Output audio must contain nonzero samples');
    await p.waitForFunction(()=>!rendering);
    console.log('Import, trimming, cancel and export OK');
    await p.click('#audioTrack');
    await p.click('#videoTrack');
    assert.equal(await p.locator('#screen').isVisible(),false);
    await p.click('#videoTrack');
    await p.evaluate(()=>{
      window.saved=[];
      window.webkit={messageHandlers:{saveVideo:{postMessage:async msg=>{
        if(msg.name)window.exportName=msg.name;
        if(msg.data)window.saved.push(msg.data);
        if(msg.finish)window.didSave=true;
        return true;
      }}}};
    });
    await p.click('#export');await p.click('#startExport');
    await p.waitForFunction(()=>window.didSave&&!rendering);
    const chunks=await p.evaluate(()=>window.saved);
    const silent='dist/muted.mp4';
    require('fs').writeFileSync(silent,Buffer.concat(chunks.map(d=>Buffer.from(d,'base64'))));
    const saved=JSON.parse(execFileSync('ffprobe',['-v','error','-show_streams','-of','json',silent]));
    assert.equal(saved.streams.length,1);assert.equal(saved.streams[0].codec_type,'video');
    assert.deepEqual(errors,[]);console.log('Muted export via simulated save bridge OK');
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
