// Compare rendered pixels rather than PNG encoding. Chromium can round the
// same antialiased border differently after a compositing pass (one RGB unit).
// No geometry shift or visually meaningful channel change is permitted.
const assert=require('node:assert/strict');

async function compareScreenshots(page,before,after,label,logoRegion=null){
  if(before.equals(after))return;
  const result=await page.evaluate(async({before,after,logoRegion})=>{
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
    let changed=0,maxDelta=0,logoEdgePixels=0;
    for(let i=0;i<a.pixels.length;i+=4){
      let delta=0;
      for(let c=0;c<4;c++)delta=Math.max(delta,Math.abs(a.pixels[i+c]-b.pixels[i+c]));
      if(delta)changed++;
      // The restored widget's SVG mark can quantize two antialiased edge
      // pixels differently on the same Chromium build. Never exempt a
      // pixel outside the measured, unchanged mark or allow >6 RGB units.
      const pixel=i/4,x=pixel%a.width,y=Math.floor(pixel/a.width);
      if(delta>1&&delta<=6&&logoRegion&&x>=logoRegion.x&&x<logoRegion.x+logoRegion.width&&y>=logoRegion.y&&y<logoRegion.y+logoRegion.height){
        logoEdgePixels++;
      }else maxDelta=Math.max(maxDelta,delta);
    }
    return {changed,maxDelta,logoEdgePixels,pixels:a.width*a.height};
  },{before:before.toString('base64'),after:after.toString('base64'),logoRegion});
  assert.ok(!result.dimensions&&result.maxDelta<=1&&result.logoEdgePixels<=2&&result.changed<=Math.max(1,Math.floor(result.pixels/1000)),
    label+': '+JSON.stringify(result));
  console.log(label+' (subpixel rounding only): '+JSON.stringify(result));
}
module.exports={compareScreenshots};
