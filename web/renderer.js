// All passes use source coordinates with y=0 at the top. Flip only on display.
const vertex = `#version 300 es
out vec2 uv;
void main(){
  uv = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(uv * 2. - 1.,0.,1.);
}`;
const shared = `#version 300 es
precision highp float;
in vec2 uv;
out vec4 color;
uniform sampler2D frame, last, history, vectors;
uniform vec2 size;
uniform float time, strength, block, feedback, split, lines, noiseAmount, pixel, temporal;
uniform float styleId, reach, axisX, axisY, frameStep;
float hash(vec2 p){
  vec3 p3 = fract(vec3(p.xyx) * vec3(.1031,.1030,.0973));
  p3 += dot(p3,p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
`;
// Compare four luma samples for each candidate offset in a coarse-to-fine
// diamond search. One output texel per macroblock, RG = motion, B = error.
const motion = shared + `
vec4 samples(sampler2D tex, vec2 p){
  vec2 d = vec2(.23, .19)*block / size;
  vec3 k = vec3(.27,.63,.10);
  return vec4(dot(k,texture(tex,p+d).rgb),dot(k,texture(tex,p-d).rgb),
    dot(k,texture(tex,p+vec2(d.x,-d.y)).rgb),dot(k,texture(tex,p+vec2(-d.x,d.y)).rgb));
}
void main(){
  vec2 p = gl_FragCoord.xy * block / size;
  vec4 src = samples(frame,p);
  vec2 best = vec2(0);
  float error = length(src - samples(last,p));
  for (float r = 8.; r >= 1.; r *= .5){
    vec2 center = best;
    for (int j=0; j<4; j++){
      vec2 offset = center + r * vec2((j==0?1:j==1?-1:0),(j==2?1:j==3?-1:0));
      float e = length(src - samples(last,p+offset/size)) + length(offset)*.001;
      if(e < error){best = offset; error = e;}
    }
  }
  color = vec4((best+16.)/32.,error,1.);
}`;
const mosh = shared + `
// Use the same source and history textures for all five smears. Each mode
// computes a source offset (pixels) and a shorter displacement of the history.
vec3 smearColor(vec3 base, vec2 cell, float seed){
  vec2 axis = vec2(axisX,axisY);
  vec2 p = uv*size;
  vec2 vector = vec2(0.);
  float residual = 0.;
  if(temporal>0.){
    vec3 mv = texelFetch(vectors,ivec2(cell),0).rgb;
    vector = floor(mv.xy*32.+.5)-16.;
    residual = mv.z;
  }
  vec2 offset;
  float mask = 1.;
  vec3 trail;
  if(styleId==1.){
    // Flow extends the measured backward vector. A stationary frame shows
    // short block trails so the length can also be previewed while paused.
    float travel = length(vector);
    vec2 still = vec2(-.15,.06*sin(cell.y*.35))*(.25+seed);
    offset = mix(still,vector/(travel+3.),smoothstep(0.,4.,travel))*reach;
    mask = .45+.55*max(seed,smoothstep(.02,.32,residual));
    trail = .36*texture(frame,uv+.15*offset/size).rgb
          + .27*texture(frame,uv+.34*offset/size).rgb
          + .22*texture(frame,uv+.61*offset/size).rgb
          + .15*texture(frame,uv+offset/size).rgb;
  }else if(styleId==2. || styleId==3.){
    // Project onto axes along and across the pull. Adjacent bands slide at
    // different speeds while their anchor points stay coherent over time.
    float band = floor(dot(p,vec2(-axis.y,axis.x))/max(1.,block*.38));
    float rand = hash(vec2(band,7.3));
    float along = dot(p,axis);
    float phase = time*(.65+rand*.65)+rand*27.;
    if(styleId==2.){
      float span = max(1.,reach*(.45+rand*.8));
      float distanceAlong = mod(along+span*(rand+sin(phase)*.16),span);
      offset = -axis*distanceAlong*.986;
      mask = smoothstep(.19,.55,rand);
    }else{
      float wave = sin(phase+along/max(2.,reach*.32));
      offset = -axis*reach*(.12+.88*rand)*(.76+.40*wave);
      mask = .3+.7*smoothstep(.08,.65,rand);
    }
    trail = texture(frame,uv+offset/size).rgb;
  }else if(styleId==4.){
    // Radial displacement vanishes at the center and grows toward the edges.
    offset = (.5-uv)*size*axisX*min(1.35,reach*3./size.x)*(.84+.32*seed);
    trail = .32*texture(frame,uv+.12*offset/size).rgb
          + .27*texture(frame,uv+.31*offset/size).rgb
          + .22*texture(frame,uv+.58*offset/size).rgb
          + .19*texture(frame,uv+offset/size).rgb;
  }else{
    offset = -axis*reach;
    trail = .55*texture(frame,uv+.33*offset/size).rgb
          + .29*texture(frame,uv+.66*offset/size).rgb
          + .16*texture(frame,uv+offset/size).rgb;
  }
  float amount = min(1.,strength*1.36)*mask;
  vec3 result = mix(base,trail,amount);
  if(temporal>0. && feedback>0.){
    vec2 drift = offset*(styleId==5. ? .33 : .105);
    if(styleId!=1.)drift += vector*.45;
    vec3 previous = texture(history,uv+drift*frameStep/size).rgb;
    float hold = pow(min(feedback,.989),frameStep);
    result = mix(result,previous,hold*min(1.,strength*2.)*(.6+.4*mask));
  }
  return result;
}
void main(){
  if(strength == 0.){color = texture(frame,uv);return;}
  vec2 cell = floor(uv*size/block);
  float tick = floor(time*6.);
  float seed = hash(cell+tick);
  float row = floor(uv.y*size.y/block);
  float stripe = hash(vec2(row,tick));
  vec2 group = floor(vec2((uv.x+stripe)*size.x/(block*7.),row));
  float burst = hash(group+tick*17.);
  float activeBlock = smoothstep(1.-.53*strength,1.,burst);
  float tear = step(1.-strength*.19,stripe);
  float thinRow = floor(uv.y*size.y/max(2.,block*.18));
  float line = hash(vec2(thinRow,tick));
  float thin = step(1.-strength*.17,line);
  float shift = (hash(group+tick*5.)-.5)*activeBlock*.42 +
    (hash(vec2(row,tick+4.))-.5)*tear*.36 + (line-.94)*thin*1.95;
  shift += (seed-.5)*step(1.-strength*.21,seed)*.09;
  float damage = max(max(activeBlock,tear),thin);
  float breakup = styleId==0. ? strength : strength*.30;
  vec2 q = uv + vec2(shift*breakup,0);
  if(seed>.42 && activeBlock>.23 && styleId==0.) q = (floor(q*size/(block*.5))+.5)*(block*.5)/size;
  q.x = fract(q.x);
  vec3 rgb = texture(frame,q).rgb;
  rgb.r = texture(frame,q+vec2(.05*damage*breakup,0)).r;
  rgb.b = texture(frame,q-vec2(.025*damage*breakup,0)).b;
  if(styleId>0.){
    rgb = smearColor(rgb,cell,seed);
  }else if(temporal>0.){
    vec3 mv = texelFetch(vectors,ivec2(cell),0).rgb;
    vec2 vector = floor(mv.xy*32.+.5)-16.;
    float corrupt = step(1.-strength*.64,hash(cell+floor(tick*.5)));
    vec2 drift = mix(vector,vector*2.+vec2((seed-.5)*block*1.3,0),corrupt);
    vec3 old = texture(history,uv+drift/size).rgb;
    float persistence = clamp(feedback*1.1+strength*.25,0.,.985);
    float hold = max(corrupt, smoothstep(.04,.4,mv.z)*strength);
    rgb = mix(rgb,old, min(.99,persistence*mix(.32*strength,1.,hold))*min(strength*4.,1.));
  }
  color = vec4(rgb,1);
}`;
const display = shared + `
void main(){
  vec2 p = vec2(uv.x,1.-uv.y);
  vec2 q = pixel>1. ? (floor(p*size/pixel)+.5)*pixel/size : p;
  vec2 d = vec2(split/size.x,0);
  vec3 rgb = texture(frame,q).rgb;
  if(split>0.){
    rgb.r = texture(frame,q+d).r;
    rgb.b = texture(frame,q-d).b;
  }
  float scan = cos(p.y*size.y*1.5707963);
  rgb *= 1. + lines * (.46*scan-.06);
  rgb += (hash(gl_FragCoord.xy+floor(time*24.))-.5)*noiseAmount*.6;
  color=vec4(rgb,1.);
}`;

function activeSmears(fx){
  return fx.mosh?fx.layers.filter(layer=>layer.enabled&&layer.amount>0):[];
}

function gpuRenderer(canvas,gl) {
  const compile = (type,code)=>{
    const s=gl.createShader(type);
    gl.shaderSource(s,code);gl.compileShader(s);
    if (!gl.getShaderParameter(s,gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(s));
    return s;
  };
  function program(frag){
    const p=gl.createProgram();
    gl.attachShader(p,compile(gl.VERTEX_SHADER,vertex));
    gl.attachShader(p,compile(gl.FRAGMENT_SHADER,frag));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p,gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(p));
    const loc={};
    for(const name of 'frame last history vectors size time strength block feedback lines split pixel noiseAmount temporal styleId reach axisX axisY frameStep'.split(' '))
      loc[name]=gl.getUniformLocation(p,name);
    return {p,loc};
  }
  const search=program(motion), mix=program(mosh), finish=program(display);
  const buffer=gl.createFramebuffer();
  function texture(){
    const tex=gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D,tex);
    for(const key of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D,key,gl.CLAMP_TO_EDGE);
    for(const key of [gl.TEXTURE_MAG_FILTER,gl.TEXTURE_MIN_FILTER]) gl.texParameteri(gl.TEXTURE_2D,key,gl.LINEAR);
    return tex;
  }
  let src=texture(),last=texture(),spare=texture();
  const vectors=texture(),history=[];
  const styles={Classic:0,Flow:1,Streak:2,Melt:3,Bloom:4,Echo:5};
  function allocate(tex,w,h){
    gl.bindTexture(gl.TEXTURE_2D,tex);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,w,h,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
  }
  let width=0,height=0,minBlock=0,prior=-1;
  return (video,t,fx,reset)=>{
    const w=canvas.width,h=canvas.height;
    const layers=activeSmears(fx);
    const blocks=layers.map(layer=>Math.max(3,Math.round(layer.block*w/1280)));
    // Reserve one history texture per active pass. Recycle the previous input
    // as the next output once the motion search has finished reading it.
    while(history.length>layers.length)gl.deleteTexture(history.pop().tex);
    if(w!==width || h!==height){
      for(const tex of [spare,last,...history.map(slot=>slot.tex)])allocate(tex,w,h);
      width=w;height=h;minBlock=0;reset=true;
    }
    while(history.length<layers.length){
      const tex=texture();
      allocate(tex,w,h);history.push({tex});
    }
    // Every search writes into the upper-left portion of one vector texture.
    const smallest=Math.min(...blocks);
    if(layers.length&&(!minBlock||smallest<minBlock)){
      minBlock=smallest;
      allocate(vectors,Math.ceil(w/minBlock),Math.ceil(h/minBlock));
    }
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D,src);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,video);
    const values={time:t,frameStep:Math.max(.25,Math.min(4,(t-prior)*24)),
      split:fx.crt?fx.rgb*w/1280:0,lines:fx.crt?fx.scan/100:0,noiseAmount:fx.crt?fx.noise/100:0,
      pixel:fx.pixels?Math.max(1,Math.round(fx.size*w/1280)):1};
    function pass({p,loc},target,inputs,pw=w,ph=h){
      gl.useProgram(p);
      gl.bindFramebuffer(gl.FRAMEBUFFER,target?buffer:null);
      if(target)gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,target,0);
      gl.viewport(0,0,pw,ph);
      gl.uniform2f(loc.size,w,h);
      for(const key in values)gl.uniform1f(loc[key],values[key]);
      Object.entries(inputs).forEach(([name,tex],i)=>{
        gl.activeTexture(gl.TEXTURE0+i);gl.bindTexture(gl.TEXTURE_2D,tex);gl.uniform1i(loc[name],i);
      });
      gl.drawArrays(gl.TRIANGLES,0,3);
    }
    let frame=src,previous=last;
    let continuous=!reset&&t>prior&&t-prior<.4&&prior>=0;
    for(const [i,layer] of layers.entries()){
      const slot=history[i],block=blocks[i],angle=layer.angle*Math.PI/180;
      // A cut may keep the same stack. Changing the chain invalidates the
      // history of the changed pass and every pass downstream of it.
      continuous=continuous&&slot.style===layer.smear&&slot.block===block;
      const temporal=Number(continuous&&(layer.feedback>0||layer.smear==='Flow'));
      Object.assign(values,{block,temporal,strength:layer.amount/100,feedback:layer.feedback/100,
        styleId:styles[layer.smear],reach:layer.reach*w/1280,
        axisX:layer.smear==='Bloom'?(layer.inward?-1:1):Math.cos(angle),axisY:Math.sin(angle)});
      if(temporal)pass(search,vectors,{frame,last:previous},Math.ceil(w/block),Math.ceil(h/block));
      pass(mix,spare,{frame,history:slot.tex,vectors});
      previous=slot.tex;
      frame=slot.tex=spare;
      spare=previous;
      slot.style=layer.smear;slot.block=block;
    }
    // Pixelation and CRT are finishing effects, applied exactly once.
    pass(finish,null,{frame});
    [src,last]=[last,src];prior=t;
  };
}

// Software mode uses a small luminance image for motion matching. Keep it
// separate from the painted feedback buffer so trails never track themselves.
function motionSampler(){
  const small=document.createElement('canvas');
  const c=small.getContext('2d',{willReadFrequently:true});
  let previous;
  return (video,w,h,reset)=>{
    const cols=160,rows=Math.min(320,Math.ceil(h/w*cols));
    if(small.width!==cols||small.height!==rows){
      small.width=cols;small.height=rows;reset=true;
    }
    c.drawImage(video,0,0,cols,rows);
    const pixels=c.getImageData(0,0,cols,rows).data;
    const current=new Uint8Array(cols*rows);
    for(let i=0;i<current.length;i++)
      current[i]=(pixels[i*4]+pixels[i*4+1]*2+pixels[i*4+2])>>2;
    const last=previous;previous=current;
    return (x,y)=>{
      const col=Math.floor(x*cols/w),row=Math.floor(y*rows/h);
      if(!last||reset||col<3||col>=cols-3||row<3||row>=rows-3)return [0,0];
      const i=row*cols+col;
      let best=Infinity,dx=0,dy=0;
      for(let j=-2;j<=2;j++)for(let k=-2;k<=2;k++){
        const at=i+j*cols+k;
        let error=(Math.abs(j)+Math.abs(k))*4;
        for(let v=-1;v<=1;v++)for(let u=-1;u<=1;u++){
          const d=v*cols+u;
          error+=Math.abs(current[i+d]-last[at+d]);
        }
        if(error<best){best=error;dx=k;dy=j}
      }
      return [dx,dy];
    };
  };
}

function canvasSmears(c,old){
  const plane=document.createElement('canvas'),band=plane.getContext('2d');
  const motionAt=motionSampler();
  let previousStyle;
  return (video,fx,t,delta,b,random)=>{
    const {width:w,height:h}=c.canvas;
    const angle=fx.angle*Math.PI/180,x=Math.cos(angle),y=Math.sin(angle);
    const reach=fx.reach*w/1280,strength=fx.amount/100,mix=Math.min(1,1.36*strength);
    const step=Math.max(.25,Math.min(4,delta*24));
    const feedback=delta>0?Math.pow(Math.min(.989,fx.feedback/100),step)*Math.min(1,strength*2):0;
    const flow=fx.smear==='Flow';
    c.save();
    if(flow){
      const sample=motionAt(video,w,h,!delta||previousStyle!=='Flow');
      const sw=video.videoWidth||video.width,sh=video.videoHeight||video.height;
      const grid=Math.max(b,Math.ceil(w/65),Math.ceil(h/65));
      for(let top=0;top<h;top+=grid)for(let left=0;left<w;left+=grid){
        const [dx,dy]=sample(left+grid/2,top+grid/2);
        const speed=Math.hypot(dx,dy);
        const u=reach*(speed?dx/(speed+1):-(random()*.15+.05));
        const v=reach*(speed?dy/(speed+1):.06*Math.sin(top/grid*.35));
        c.globalAlpha=mix*(speed ? .48 : .32);
        c.drawImage(video,(left+u*.4)*sw/w,(top+v*.4)*sh/h,
          grid*sw/w,grid*sh/h,left,top,grid,grid);
        if(feedback){
          c.globalAlpha=feedback;
          c.drawImage(old,left+u*.105*step,top+v*.105*step,grid,grid,left,top,grid,grid);
        }
      }
    }else if(fx.smear==='Streak'||fx.smear==='Melt'){
      // Work in a rotated copy, then draw the rows back at their real angle.
      const width=Math.ceil(w*Math.abs(x)+h*Math.abs(y));
      const height=Math.ceil(w*Math.abs(y)+h*Math.abs(x));
      if(plane.width!==width||plane.height!==height){plane.width=width;plane.height=height}
      band.clearRect(0,0,width,height);
      band.save();band.translate(width/2,height/2);band.rotate(-angle);
      band.drawImage(video,-w/2,-h/2,w,h);band.restore();
      c.save();c.translate(w/2,h/2);c.rotate(angle);c.translate(-width/2,-height/2);
      const stripe=Math.max(2,Math.round(.38*b),Math.ceil(height/320));
      for(let top=0;top<height;top+=stripe){
        const rand=(Math.sin(top*91.17+7.3)*43758.5453%1+1)%1;
        const phase=t*(.65+rand*.65)+rand*27;
        c.globalAlpha=mix*(.28+.72*rand);
        if(fx.smear==='Streak'){
          const span=Math.max(6,reach*(.45+rand*.8));
          for(let left=0;left<width;left+=span){
            const anchor=left+span*.15*(1+Math.sin(phase));
            c.drawImage(plane,anchor,top,Math.max(1,span*.02),stripe,left,top,span,stripe);
          }
        }else{
          const shift=reach*(.12+.88*rand)*(.76+.4*Math.sin(phase));
          c.drawImage(plane,0,top,width,stripe,shift,top,width,stripe);
        }
      }
      c.restore();
    }else{
      const bloom=fx.smear==='Bloom';
      for(let i=3;i>=1;i--){
        const scale=bloom?1+(fx.inward?-1:1)*reach/w*i:1;
        const offset=bloom?0:reach*i/3;
        c.globalAlpha=mix*(.54-.1*i);
        c.drawImage(video,w*(1-scale)/2+offset*x,h*(1-scale)/2+offset*y,w*scale,h*scale);
      }
    }
    if(feedback&&!flow){
      c.globalAlpha=feedback;
      if(fx.smear==='Bloom'){
        const spread=reach*.16*step*(fx.inward?-1:1);
        c.drawImage(old,-spread,-spread*h/w,w+2*spread,h*(1+2*spread/w));
      }else{
        const d=reach*step*(fx.smear==='Echo' ? .33 : .08);
        c.drawImage(old,x*d,y*d);
      }
    }
    c.restore();previousStyle=fx.smear;
  };
}

// Low-cost software renderer for machines without WebGL2 and preset tiles.
function softwareRenderer(canvas){
  const ctx=canvas.getContext('2d'), layer=document.createElement('canvas'), c=layer.getContext('2d');
  const tmp=document.createElement('canvas'),a=tmp.getContext('2d'),history=[];
  const grain=document.createElement('canvas');grain.width=grain.height=128;
  const g=grain.getContext('2d'),data=g.createImageData(128,128);
  for(let i=0;i<data.data.length;i+=4){
    data.data[i]=data.data[i+1]=data.data[i+2]=Math.random()*255;data.data[i+3]=255;
  }
  g.putImageData(data,0,0);
  let prior=-1;
  return (video,t,fx,reset)=>{
    const w=canvas.width,h=canvas.height;
    if(layer.width!==w||layer.height!==h){
      layer.width=tmp.width=w;layer.height=tmp.height=h;
      history.length=0;reset=true;
    }
    let seed=Math.floor(t*6)+21;
    const random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
    const scale=w/1280;
    c.drawImage(video,0,0,w,h);
    let delta=!reset&&prior>=0&&t>prior&&t-prior<.4?t-prior:0;
    const layers=activeSmears(fx);
    history.length=layers.length;
    for(const [index,effect] of layers.entries()){
      if(!history[index]){
        const old=document.createElement('canvas');old.width=w;old.height=h;
        history[index]={old,smear:canvasSmears(c,old)};
      }
      const slot=history[index],old=slot.old;
      if(slot.style!==effect.smear||slot.block!==effect.block)delta=0;
      slot.style=effect.smear;slot.block=effect.block;
      if(effect.smear!=='Classic'){
        // Snapshot the last pass before drawing back into the same surface.
        if(index)a.drawImage(layer,0,0);
        slot.smear(index?tmp:video,effect,t,delta,Math.max(2,Math.round(effect.block*scale)),random);
      }else{
        const k=effect.amount/100,b=Math.max(2,Math.round(effect.block*scale));
        for(let y=0;y<h;y+=b){
          if(random()<k*.38){
            const l=random()*w*.75,d=(random()-.5)*w*k*.4;
            c.drawImage(layer,l,y,w*.38,b,l+d,y,w*.38,b);
          }
          if(random()<k*.5){
            const x=random()*w, dx=(random()-.5)*w*.42;
            c.drawImage(layer,x,y,w*.8,b*.22,x+dx,y,w*.8,b*.22);
          }
          if(delta && random()<k*.75){
            c.globalAlpha=effect.feedback/100;
            const x=random()*w*.9;
            c.drawImage(old,x,y,w*.3,b,x+(random()-.5)*b,y,w*.3,b);
            c.globalAlpha=1;
          }
        }
      }
      old.getContext('2d').drawImage(layer,0,0);
    }
    prior=t;
    if(fx.pixels){
      const p=Math.max(1,fx.size*scale),pw=Math.ceil(w/p),ph=Math.ceil(h/p);
      c.imageSmoothingEnabled=true;c.drawImage(layer,0,0,pw,ph);
      c.imageSmoothingEnabled=false;c.drawImage(layer,0,0,pw,ph,0,0,w,h);c.imageSmoothingEnabled=true;
    }
    ctx.drawImage(layer,0,0);
    if(!fx.crt)return;
    if(fx.rgb){
      ctx.fillStyle='black';ctx.fillRect(0,0,w,h);ctx.globalCompositeOperation='lighter';
      for(const [color,dir] of [['#f00',-1],['#0ff',1]]){
        a.drawImage(layer,0,0);a.globalCompositeOperation='multiply';a.fillStyle=color;a.fillRect(0,0,w,h);
        a.globalCompositeOperation='source-over';ctx.drawImage(tmp,dir*fx.rgb*scale,0);
      }
      ctx.globalCompositeOperation='source-over';
    }
    ctx.fillStyle='rgba(0,0,0,'+fx.scan*.007+')';
    for(let y=0;y<h;y+=4)ctx.fillRect(0,y,w,2);
    ctx.globalAlpha=fx.noise*.004;ctx.fillStyle=ctx.createPattern(grain,'repeat');
    ctx.save();ctx.translate(-random()*128,0);ctx.fillRect(0,0,w+128,h);ctx.restore();ctx.globalAlpha=1;
  };
}
function makeRenderer(canvas){
  const gl=canvas.getContext('webgl2',{alpha:false,antialias:false,preserveDrawingBuffer:true});
  return gl?gpuRenderer(canvas,gl):softwareRenderer(canvas);
}
