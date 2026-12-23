// Compare rendered pixels rather than PNG encoding. Chromium can round the
// same antialiased border differently after a compositing pass (one RGB unit).
// No geometry shift or visually meaningful channel change is permitted.
const assert=require('node:assert/strict');

async function compareScreenshots(page,before,after,label){
  if(before.equals(after))return;
  const result=await page.evaluate(async({before,after})=>{
    async function decode(base64){
      const image=new Image();
      image.src='data:image/png;base64,'+base64;
      await image.decode();
      const canvas=document.createElement('canvas');
      canvas.width=image.naturalWidth;canvas.height=image.naturalHeight;
      const ctx=canvas.getContext('2d');
      ctx.drawImage(image,0,0);
      return {width:canvas.width,height:canvas.height,pixels:ctx.getImageData(0,0,canvas.width,canvas.height).data};
    }
    const a=await decode(before),b=await decode(after);
    if(a.width!==b.width||a.height!==b.height)return {dimensions:[a.width,a.height,b.width,b.height]};
    let changed=0,maxDelta=0;
    for(let i=0;i<a.pixels.length;i+=4){
      let delta=0;
      for(let c=0;c<4;c++)delta=Math.max(delta,Math.abs(a.pixels[i+c]-b.pixels[i+c]));
      if(delta)changed++;
      maxDelta=Math.max(maxDelta,delta);
    }
    return {changed,maxDelta,pixels:a.width*a.height};
  },{before:before.toString('base64'),after:after.toString('base64')});
  assert.ok(!result.dimensions&&result.maxDelta<=1&&result.changed<=Math.max(1,Math.floor(result.pixels/1000)),
    label+': '+JSON.stringify(result));
  console.log(label+' (subpixel rounding only): '+JSON.stringify(result));
}
module.exports={compareScreenshots};
