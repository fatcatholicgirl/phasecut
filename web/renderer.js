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
  vec2 q = uv + vec2(shift*strength,0);
  if(seed>.42 && activeBlock>.23) q = (floor(q*size/(block*.5))+.5)*(block*.5)/size;
  q.x = fract(q.x);
  vec3 rgb = texture(frame,q).rgb;
  rgb.r = texture(frame,q+vec2(.05*damage*strength,0)).r;
  rgb.b = texture(frame,q-vec2(.025*damage*strength,0)).b;
  if(temporal>0.){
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
    for(const name of 'frame last history vectors size time strength block feedback lines split pixel noiseAmount temporal'.split(' '))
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
  let src=texture(),last=texture(),out=texture(),history=texture(),vectors=texture();
  function allocate(tex,w,h){
    gl.bindTexture(gl.TEXTURE_2D,tex);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,w,h,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
  }
  let width=0,height=0,block=0,prior=-1;
  return (video,t,fx,reset)=>{
    const w=canvas.width,h=canvas.height;
    const b=Math.max(3,Math.round(fx.block*w/1280));
    const cols=Math.ceil(w/b),rows=Math.ceil(h/b);
    if(w!==width || h!==height || b!==block){
      [out,history,last].forEach(tex=>allocate(tex,w,h));
      allocate(vectors,cols,rows);
      width=w;height=h;block=b;reset=true;
    }
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D,src);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,video);
    const temporal=Number(!reset && t>prior && t-prior<.4 && prior>=0 && fx.mosh && fx.feedback>0);
    const values={time:t,strength:fx.mosh?fx.amount/100:0,block,feedback:fx.feedback/100,temporal,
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
    if(temporal)pass(search,vectors,{frame:src,last},cols,rows);
    pass(mix,out,{frame:src,history,vectors});
    pass(finish,null,{frame:out});
    [src,last]=[last,src];[out,history]=[history,out];prior=t;
  };
}

// Low-cost software renderer for machines without WebGL2 and preset tiles.
function softwareRenderer(canvas){
  const ctx=canvas.getContext('2d'), layer=document.createElement('canvas'), c=layer.getContext('2d');
  const old=document.createElement('canvas'), tmp=document.createElement('canvas'), a=tmp.getContext('2d');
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
      old.width=layer.width=tmp.width=w;old.height=layer.height=tmp.height=h;reset=true;
    }
    let seed=Math.floor(t*6)+21;
    const random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
    const scale=w/1280;
    c.drawImage(video,0,0,w,h);
    if(fx.mosh){
      const k=fx.amount/100,b=Math.max(2,Math.round(fx.block*scale));
      for(let y=0;y<h;y+=b){
        if(random()<k*.38){
          const l=random()*w*.75,d=(random()-.5)*w*k*.4;
          c.drawImage(layer,l,y,w*.38,b,l+d,y,w*.38,b);
        }
        if(random()<k*.5){
          const x=random()*w, dx=(random()-.5)*w*.42;
          c.drawImage(layer,x,y,w*.8,b*.22,x+dx,y,w*.8,b*.22);
        }
        if(!reset && t>prior && prior>=0 && random()<k*.75){
          c.globalAlpha=fx.feedback/100;
          const x=random()*w*.9;
          c.drawImage(old,x,y,w*.3,b,x+(random()-.5)*b,y,w*.3,b);
          c.globalAlpha=1;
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
