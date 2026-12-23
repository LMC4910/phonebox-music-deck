// Optional, capability-limited YouTube web adapter. No account API,
// cookies, ad skipping or page data outside the active watch player.
globalThis.createYouTubeWebProvider=(doc,mediaSession=()=>null,wait=ms=>new Promise(r=>setTimeout(r,ms)))=>{
  const {OP,MAX_REV,clean,version,unpack}=MusicProtocol;
  let rev=version(),serial=version(),signature='',lastVideo='',localActionAt=0,ack=null,busy=false;
  const rotate=()=>{rev=rev===MAX_REV?1:rev+1;};
  function localAction(){localActionAt=Date.now();rotate();}
  function playerId(){
    if(!doc.dispatchEvent||!doc.addEventListener)return null;
    let id=null;const receive=e=>{if(typeof e.detail==='string'&&/^[A-Za-z0-9_-]{11}$/.test(e.detail))id=e.detail;};
    doc.addEventListener('music-deck-youtube-identity',receive);
    try{doc.dispatchEvent(new CustomEvent('music-deck-read-youtube'));}
    catch{}
    finally{doc.removeEventListener('music-deck-youtube-identity',receive);}
    return id;
  }
  function snapshot(){
    const path=doc.location?.pathname,id=new URLSearchParams(doc.location?.search||'').get('v');
    const validId=path==='/watch'&&/^[A-Za-z0-9_-]{11}$/.test(id||'')&&playerId()===id;
    const player=validId?doc.querySelector('#movie_player'):null;
    const videos=Array.from(player?.querySelectorAll?.('video.html5-main-video')||[]);
    const ad=!!player&&(player.classList?.contains('ad-showing')||player.classList?.contains('ad-interrupting'));
    const video=!ad&&videos.length===1?videos[0]:null;
    const meta=video?mediaSession():null;
    const title=video?clean(doc.querySelector('ytd-watch-metadata h1, #info h1')?.textContent||meta?.title):'';
    const artist=video?clean(doc.querySelector('ytd-watch-metadata #channel-name a, #owner #channel-name a')?.textContent||meta?.artist):'';
    const valid=!!video&&!!title&&validId&&video.readyState>=1;
    if(valid&&id!==lastVideo){lastVideo=id;serial=version();}
    const duration=valid&&Number.isFinite(video.duration)&&video.duration>0&&video.duration<=86400?video.duration:0;
    const playback=valid?(video.paused?'paused':video.readyState<3?'buffering':'playing'):'unknown';
    const cap={refresh:valid,play:valid,seek:valid&&duration>0&&Number.isFinite(video.currentTime),volume:valid};
    const key=JSON.stringify([validId?id:null,title,artist,valid,cap,ad,serial]);
    if(key!==signature){signature=key;rotate();}
    const observedAt=Date.now();
    return {video:valid?video:null,id:valid?id:null,payload:{schema:2,rev,state:valid?'queue-unavailable':'waiting',
      provider:'YouTube',track:{title,artist,album:''},cap,trackSerial:serial,localActionAt,
      clockSource:duration?'media':'pending',playback,playbackRate:valid&&video.playbackRate>0?video.playbackRate:1,
      position:valid&&duration?Math.max(0,Math.min(duration,Number(video.currentTime)||0)):0,duration,
      volume:valid?Math.round(video.volume*100):0,rows:[],art:valid?'https://i.ytimg.com/vi/'+id+'/hqdefault.jpg':'',
      notice:ad?'YouTube video controls unavailable during ads.':'YouTube video playback; queue controls unavailable.',ack,observedAt}};
  }
  async function confirmed(fn){
    if(fn())return true;
    for(let i=0;i<8;i++){await wait(200);if(fn())return true;}
    return false;
  }
  async function sleepPause({rev:expected,deadline}){
    if(busy||!Number.isSafeInteger(deadline))return false;
    busy=true;
    try{
      const s=snapshot(),now=Date.now();
      if(!s.video||s.payload.rev!==expected||now<deadline||now-deadline>30000||localActionAt>deadline)return false;
      if(!s.video.paused)s.video.pause();
      const next=snapshot();return next.id===s.id&&next.video===s.video&&next.video.paused===true;
    }catch{return false;}
    finally{busy=false;rotate();}
  }
  async function perform(token){
    if(busy)return null;
    busy=true;let status='error',detail='';
    try{
      const cmd=unpack(token),s=snapshot();
      if(!cmd||cmd.rev!==s.payload.rev||!s.id||!s.video)throw Error('YouTube player changed or unavailable.');
      const {op,arg}=cmd,video=s.video;
      const same=()=>{const current=snapshot();return current.id===s.id&&current.video===video;};
      if(op===OP.REFRESH&&arg===0){}
      else if(op===OP.PLAYBACK&&arg<=1){
        if(arg===0)video.pause();
        else if(video.paused)await Promise.race([Promise.resolve(video.play()),wait(2000)]);
        if(!await confirmed(()=>same()&&video.paused===(arg===0)&&(arg===0||video.readyState>=3)))throw Error('YouTube playback was not confirmed.');
      }else if(op===OP.SEEK&&arg<=100&&s.payload.cap.seek){
        const target=s.payload.duration*arg/100;video.currentTime=target;
        if(!await confirmed(()=>same()&&Math.abs(video.currentTime-target)<1.5))throw Error('YouTube seek was not confirmed.');
      }else if(op===OP.VOLUME&&arg<=100&&s.payload.cap.volume){
        video.volume=arg/100;if(arg>0)video.muted=false;
        if(!await confirmed(()=>same()&&Math.abs(video.volume-arg/100)<.015))throw Error('YouTube volume was not confirmed.');
      }else throw Error('This control is unavailable for YouTube video.');
      status='ok';detail='Applied';
    }catch(error){detail=clean(error.message,145)||'YouTube control failed';}
    finally{rotate();ack={token,status,detail};busy=false;}
    return snapshot().payload;
  }
  return {capture:()=>snapshot().payload,perform,localAction,sleepPause};
};
