// Per-panel UI choices only. No track, account, or device identifiers.
globalThis.MusicAppearance=(()=>{
  const layouts=['standard','compact','full','landscape','artwork'];
  const controls=['shuffle','repeat','seek','volume','extras','queue'];
  const defaultAccent='#ff7894';
  function normalize(value){
    return {layout:layouts.includes(value?.layout)?value.layout:'standard',
      hidden:controls.filter(id=>Array.isArray(value?.hidden)&&value.hidden.includes(id)),
      swipe:value?.swipe===true,accent:value?.accent===true,awake:value?.awake===true};
  }
  function luminance(rgb){
    const channel=x=>{x=x/255;return x<=.04045?x/12.92:((x+.055)/1.055)**2.4;};
    return .2126*channel(rgb[0])+.7152*channel(rgb[1])+.0722*channel(rgb[2]);
  }
  function contrast(a,b){const x=luminance(a),y=luminance(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05);}
  function accent(pixels){
    if(!pixels||pixels.length<4)return defaultAccent;
    const bins=new Map();
    for(let i=0;i+3<pixels.length;i+=4){
      const r=pixels[i],g=pixels[i+1],b=pixels[i+2];
      if(pixels[i+3]<128||![r,g,b].every(c=>Number.isInteger(c)&&c>=0&&c<=255))continue;
      const chroma=Math.max(r,g,b)-Math.min(r,g,b);
      if(chroma<28)continue;
      const key=(r>>4)*256+(g>>4)*16+(b>>4),bin=bins.get(key)||{rgb:[0,0,0],n:0,weight:0};
      bin.rgb[0]+=r;bin.rgb[1]+=g;bin.rgb[2]+=b;bin.n++;bin.weight+=chroma;bins.set(key,bin);
    }
    const top=[...bins.values()].sort((a,b)=>b.weight-a.weight)[0];
    if(!top)return defaultAccent;
    let rgb=top.rgb.map(c=>Math.round(c/top.n));
    // Contrast on both the dark background and raised controls. The
    // lighter field is the more demanding background in this theme.
    for(let i=0;i<25&&contrast(rgb,[33,33,33])<4.5;i++)rgb=rgb.map(c=>Math.min(255,Math.ceil(c+(255-c)*.10)));
    if(contrast(rgb,[33,33,33])<4.5)return defaultAccent;
    return '#'+rgb.map(c=>c.toString(16).padStart(2,'0')).join('');
  }
  function gesture(dx,dy,elapsed){
    if(![dx,dy,elapsed].every(Number.isFinite)||elapsed<0||elapsed>700||Math.abs(dx)<65||Math.abs(dx)<Math.abs(dy)*1.6)return null;
    return dx<0?'next':'previous';
  }
  return {layouts,controls,normalize,accent,contrast,gesture,defaultAccent};
})();
