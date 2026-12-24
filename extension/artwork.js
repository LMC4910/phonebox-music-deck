// Only compressed pixels leave the worker. Cache by URL and size so a reordered
// queue never picks up another row's cover. Do not wait on images for commands.
globalThis.MusicArtwork=(()=>{
  const cache=new Map();
  let active=0,version=0,queue=null;
  // Runs in the music page because lazy thumbnails may be present only in
  // the queue element's own data. Return a bounded set of display fields.
  function readCovers(indices){
    if(location.origin!=='https://music.youtube.com')return [];
    const list=document.querySelector('ytmusic-player-queue');
    const text=(el,sel)=>(el.querySelector(sel)?.textContent||'').replace(/\s+/g,' ').trim().slice(0,130);
    const rows=Array.from(list?.querySelectorAll('ytmusic-player-queue-item')||[]).filter(el=>text(el,'.song-title, .title'));
    const covers=indices.map(i=>{
      const el=rows[i];
      if(!el)return null;
      const data=el.data?.playlistPanelVideoRenderer||el.data;
      const thumb=data?.thumbnail;
      const images=thumb?.thumbnails||thumb?.musicThumbnailRenderer?.thumbnail?.thumbnails;
      const url=Array.isArray(images)&&images.find(img=>typeof img?.url==='string'&&img.url.length<=2048&&
        /^https:\/\/(lh3\.googleusercontent\.com|i\.ytimg\.com)\//.test(img.url))?.url;
      const id=data?.videoId;
      const art=url||(typeof id==='string'&&/^[a-zA-Z0-9_-]{11}$/.test(id)?'https://i.ytimg.com/vi/'+id+'/default.jpg':'');
      return {title:text(el,'.song-title, .title'),artist:text(el,'.byline, .subtitle'),art};
    });
    // A queue can contain multiple versions of the same song, with different
    // covers. Ask the current player for its video ID without picking a row.
    let now=null;
    try{
      const player=document.querySelector('ytmusic-player #movie_player, #movie_player');
      const video=player?.getVideoData?.();
      const id=video?.video_id;
      const bar=document.querySelector('ytmusic-player-bar');
      if(bar&&typeof id==='string'&&/^[a-zA-Z0-9_-]{11}$/.test(id)&&!player.classList?.contains('ad-showing'))
        now={title:text(bar,'.title.ytmusic-player-bar, .title'),id};
    }catch{}
    return {covers,now};
  }
  function fillMissing(tabId,sample){
    if(!Number.isInteger(tabId)||!Array.isArray(sample.rows)||!chrome.scripting?.executeScript||
       !Number.isInteger(sample.queueOffset)||sample.queueOffset<0)return;
    const rows=sample.rows.slice(0,MusicProtocol.MAX_ROWS);
    const key=JSON.stringify([tabId,sample.queueRev,sample.queueOffset,sample.track?.title,sample.track?.artist,rows.map(r=>[r.title,r.artist])]);
    if(queue?.key!==key)queue={key,art:[],retry:0};
    const entry=queue,missing=[];
    rows.forEach((row,index)=>{
      if(!row.art&&entry.art[index])row.art=entry.art[index];
      if(!row.art)missing.push(index);
    });
    const original=cache.get('192|'+sample.art);
    const needCover=!sample.art||(original&&original.until!==Infinity&&!original.value);
    if(entry.now&&needCover)sample.art=entry.now;
    if((!missing.length&&(!sample.track?.title||!needCover||entry.now))||entry.retry>Date.now())return;
    entry.retry=Date.now()+30000;
    void chrome.scripting.executeScript({target:{tabId,frameIds:[0]},world:'MAIN',func:readCovers,
      args:[missing.map(index=>sample.queueOffset+index+(index?(sample.queuePage||0)*(MusicProtocol.MAX_ROWS-1):0))]}).then(results=>{
      if(queue!==entry)return;
      const {covers:values,now}=results?.[0]?.result||{};
      if(sample.track?.title&&now?.title===sample.track.title&&typeof now.id==='string'&&/^[a-zA-Z0-9_-]{11}$/.test(now.id))
        entry.now='https://i.ytimg.com/vi/'+now.id+'/hqdefault.jpg';
      if(!Array.isArray(values))return;
      missing.forEach((index,i)=>{
        const value=values[i],row=rows[index];
        if(value?.title===row.title&&value.artist===row.artist&&typeof value.art==='string'&&
           value.art.length<=2048&&/^https:\/\/(lh3\.googleusercontent\.com|i\.ytimg\.com)\//.test(value.art))
          entry.art[index]=value.art;
      });
    }).catch(()=>{});
  }
  // Chromium can attach a complete ICC profile to each tiny sRGB canvas.
  // For our own opaque stills, keep just the WebP header and image chunk.
  // Leave unrecognised layouts untouched.
  function compactStill(bytes){
    const tag=at=>String.fromCharCode(...bytes.subarray(at,at+4));
    if(bytes.length<30||tag(0)!=='RIFF'||tag(8)!=='WEBP'||tag(12)!=='VP8X')return bytes;
    const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
    if(view.getUint32(4,true)+8!==bytes.length||view.getUint32(16,true)!==10||bytes[20]!==0x20)return bytes;
    if(tag(30)!=='ICCP'||bytes.length<38)return bytes;
    const profile=view.getUint32(34,true);
    const start=38+profile+(profile%2);
    if(start+8>bytes.length||!['VP8 ','VP8L'].includes(tag(start)))return bytes;
    const size=view.getUint32(start+4,true);
    if(start+8+size+(size%2)!==bytes.length)return bytes;
    const still=new Uint8Array(12+bytes.length-start);
    still.set(bytes.subarray(0,12));
    still.set(bytes.subarray(start),12);
    new DataView(still.buffer).setUint32(4,still.length-8,true);
    return still;
  }
  async function render(raw,side){
    const u=new URL(raw);
    if(u.protocol!=='https:'||!['lh3.googleusercontent.com','i.ytimg.com'].includes(u.hostname)||
       u.username||u.password||u.port)return '';
    const r=await fetch(u.href,{credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',
      signal:AbortSignal.timeout(1800)});
    const mime=(r.headers.get('content-type')||'').split(';')[0].trim();
    if(!r.ok||!/^image\/(jpeg|png|webp|avif)$/i.test(mime))return '';
    const reader=r.body.getReader(),chunks=[];
    let total=0;
    for(;;){
      const {done,value}=await reader.read();
      if(done)break;
      total+=value.length;
      if(total>1200000){await reader.cancel();return '';}
      chunks.push(value);
    }
    const image=await createImageBitmap(new Blob(chunks,{type:mime}));
    try{
      // Shrink detailed covers instead of dropping them. Give each of the 30
      // thumbnails an equal share of the 24,000-character queue budget.
      const crop=Math.min(image.width,image.height),small=side===40;
      const sizes=small?[[40,.52],[32,.43],[24,.32],[18,.24]]:[[192,.74],[160,.58],[128,.46],[96,.40]];
      for(const [size,quality] of sizes){
        const canvas=new OffscreenCanvas(size,size);
        canvas.getContext('2d',{alpha:false,colorSpace:'srgb'}).drawImage(image,(image.width-crop)/2,(image.height-crop)/2,crop,crop,0,0,size,size);
        const blob=await canvas.convertToBlob({type:'image/webp',quality});
        if(blob.type!=='image/webp')continue;
        const bytes=compactStill(new Uint8Array(await blob.arrayBuffer()));
        if(bytes.length>(small?582:12000))continue;
        return 'data:image/webp;base64,'+btoa(String.fromCharCode(...bytes));
      }
      return '';
    }finally{image.close();}
  }
  function load(raw,side){
    if(typeof raw!=='string'||!raw||raw.length>2048)return '';
    const key=side+'|'+raw,old=cache.get(key);
    if(old&&old.until>Date.now()){
      cache.delete(key);cache.set(key,old);
      return old.value;
    }
    if(active>=3)return old?.value||'';
    const item={value:old?.value||'',until:Infinity};
    cache.delete(key);cache.set(key,item);
    if(cache.size>64)cache.delete(cache.keys().next().value);
    active++;
    render(raw,side).catch(()=>'').then(value=>{
      active--;
      if(cache.get(key)!==item)return;
      item.until=Date.now()+(value?300000:60000);
      if(item.value!==value){item.value=value;version++;}
    });
    return item.value;
  }
  function project(sample){
    const current=sample.rows?.find(row=>row.current);
    const art=load(sample.art||current?.art,192)||
      (current?.art&&current.art!==sample.art?load(current.art,192):'');
    let remaining=24000;
    const rows=(sample.rows||[]).slice(0,MusicProtocol.MAX_ROWS).map(row=>{
      const thumbnail=row.current&&art?'':load(row.art,40);
      const keep=thumbnail.length<=remaining;
      if(keep)remaining-=thumbnail.length;
      return {...row,art:keep?thumbnail:''};
    });
    const {recoveryIdentity,currentVideo,...panel}=sample;
    return {...panel,art,rows};
  }
  return {project,fillMissing,get version(){return version;},clear(){queue=null;cache.clear();version++;}};
})();
