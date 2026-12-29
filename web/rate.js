// Read the video track's time-to-sample table without buffering the movie.
// Other containers and fragmented streams use the 30 fps editing grid.
async function nominalFPS(blob){
  const read=async (pos,len)=>new DataView(await blob.slice(pos,pos+len).arrayBuffer());
  const type=(d,i)=>String.fromCharCode(...new Uint8Array(d.buffer,i,4));
  function* boxes(bytes,start,end){
    for(let i=start;i+8<=end;){
      const size=bytes.getUint32(i),tag=type(bytes,i+4);
      if(size<8||i+size>end)return;
      yield {tag,start:i+8,end:i+size};
      i+=size;
    }
  }
  try{
    let pos=0;
    for(let i=0;i<64&&pos+8<=blob.size;i++){
      const header=await read(pos,16),tag=type(header,4);
      let size=header.getUint32(0),len=8;
      if(size===1){size=Number(header.getBigUint64(8));len=16}
      if(size<len||pos+size>blob.size)break;
      if(tag==='moov'&&size<=12e6){
        const bytes=await read(pos,size);
        const children=box=>boxes(bytes,box.start,box.end);
        const child=(box,tag)=>Array.from(children(box)).find(b=>b.tag===tag);
        for(const track of boxes(bytes,len,size)){
          if(track.tag!=='trak')continue;
          const media=child(track,'mdia');
          if(!media||type(bytes,child(media,'hdlr').start+8)!=='vide')continue;
          const mdhd=child(media,'mdhd').start;
          const scale=bytes.getUint32(mdhd+(bytes.getUint8(mdhd)===1?20:12));
          const table=child(child(child(media,'minf'),'stbl'),'stts');
          const n=bytes.getUint32(table.start+4);
          if(!n||n>100000||table.start+8+8*n>table.end)continue;
          let frames=0,ticks=0;
          for(let j=0;j<n;j++){
            const address=table.start+8+8*j,count=bytes.getUint32(address);
            frames+=count;ticks+=count*bytes.getUint32(address+4);
          }
          const fps=Math.round(frames*scale/ticks);
          if(fps>=1&&fps<=120)return fps;
        }
        break;
      }
      pos+=size;
    }
  }catch{/* Not an ISO base media file. */}
  return 30;
}
