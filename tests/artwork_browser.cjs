// Exercise Chromium's real WebP encoder under a full queue of detailed covers.
// The only image is an in-memory test pattern. No network access is needed.
const assert=require('node:assert/strict');
const {chromium}=require(process.env.PLAYWRIGHT_CORE||'playwright-core');
const path=require('node:path');
(async()=>{
  const browser=await chromium.launch({headless:true});
  try{
    const page=await browser.newPage();
    await page.route('**/*',route=>route.abort());
    for(const file of ['protocol.js','artwork.js'])
      await page.addScriptTag({path:path.resolve('extension',file)});
    const metrics=await page.evaluate(async()=>{
      const canvas=new OffscreenCanvas(192,192),ctx=canvas.getContext('2d');
      const pixels=ctx.createImageData(192,192);
      let n=501;
      for(let i=0;i<pixels.data.length;i++){
        n=(Math.imul(n,1664525)+1013904223)>>>0;
        pixels.data[i]=i%4===3?255:n>>>24;
      }
      ctx.putImageData(pixels,0,0);
      const blob=await canvas.convertToBlob({type:'image/png'});
      let count=0;
      const sizes={};
      const convert=OffscreenCanvas.prototype.convertToBlob;
      OffscreenCanvas.prototype.convertToBlob=async function(options){
        const encoded=await convert.call(this,options);
        const data=new Uint8Array(await encoded.arrayBuffer());
        sizes[this.width]=[encoded.type,encoded.size,String.fromCharCode(...data.slice(12,16)),data[20],String.fromCharCode(...data.slice(30,34))];
        return encoded;
      };
      window.fetch=async()=>{count++;return new Response(blob);};
      const sample={art:'https://i.ytimg.com/main',rows:Array.from({length:30},(_,i)=>({art:'https://i.ytimg.com/'+i}))};
      for(let i=0;i<300;i++){
        const {art,rows}=MusicArtwork.project(sample);
        if(art&&rows.every(row=>row.art)){
          const cover=new Image();
          cover.src=art;await cover.decode();
          for(const row of rows){
            const thumbnail=new Image();
            thumbnail.src=row.art;await thumbnail.decode();
            if(thumbnail.width<18)throw Error('Invalid thumbnail dimensions');
          }
          return {covers:rows.length,requests:count,main:art.length,width:cover.width,
            thumbnails:rows.reduce((sum,row)=>sum+row.art.length,0)};
        }
        await new Promise(resolve=>setTimeout(resolve,30));
      }
      const last=MusicArtwork.project(sample);
      throw Error('Timed out preparing test covers '+JSON.stringify({count,sizes,main:last.art.length,ready:last.rows.filter(r=>r.art).length}));
    });
    console.log(metrics);
    assert.equal(metrics.requests,31);
    assert.ok(metrics.width>=96&&metrics.main<=16100&&metrics.thumbnails<=24000);
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
