// YouTube Music's custom element properties are visible only in the page
// world. Keep the page adapter separate from the privileged extension APIs.
(() => {
  if(location.origin!=='https://music.youtube.com')return;
  const request='music-deck-read-queue',reply='music-deck-queue-state';
  const key=Symbol.for('phonebox.musicdeck.queue');
  const moveRequest='music-deck-move-item';
  const seekRequest='music-deck-seek-track';
  if(window[key]){
    document.removeEventListener(request,window[key]);
    document.removeEventListener(moveRequest,window[key]);
    document.removeEventListener(seekRequest,window[key]);
  }
  const videoId=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{11}$/.test(v)?v:'';
  const entryId=v=>typeof v==='string'&&/^[A-Za-z0-9_=%.-]{1,160}$/.test(v)?v:'';
  const safely=fn=>{try{return fn();}catch{return null;}};
  function renderer(item){
    item=item?.content||item;
    return item?.playlistPanelVideoRenderer||item?.playlistPanelVideoWrapperRenderer?.primaryRenderer?.playlistPanelVideoRenderer||item;
  }
  function queueItems(root,video,dom){
    const q=root.queue;
    const state=safely(()=>q.store.store.getState().queue);
    const raw=state?.items||safely(()=>q.getItems());
    const mix=state?.automixItems??state?.autoMixItems??safely(()=>q.getAutomixItems());
    const auto=Array.isArray(mix)?mix:Array.isArray(mix?.items)?mix.items:null;
    const read=item=>{
      const primary=renderer(item);
      const wrapper=(item?.content||item)?.playlistPanelVideoWrapperRenderer;
      const other=Array.isArray(wrapper?.counterpart)&&wrapper.counterpart.map(renderer).find(it=>it?.videoId===video);
      return other&&primary?.videoId!==video?{...primary,...other,selected:primary?.selected||other.selected}:primary;
    };
    const main=Array.isArray(raw)?raw.map(read):[];
    const items=main.slice();
    const toggle=root.querySelector?.('#autoplay-toggle, #autoplay paper-toggle-button, #autoplay tp-yt-paper-toggle-button');
    const disabled=state?.autoplay===false||state?.autoplayEnabled===false||toggle?.getAttribute('aria-checked')==='false';
    // Automix is a separate ordered list. Never interpret a recommendation
    // as an index in the main queue, even when both lists share a video.
    let autoplayState=disabled?'off':state?.isGenerating?'loading':state?.isInfinite?'radio':'empty';
    if(!disabled){
      const entries=new Set(main.map(item=>item?.playlistSetVideoId).filter(Boolean));
      for(const rawItem of auto||[]){
        const item=read(rawItem);
        if(!videoId(item?.videoId)||!label(item.title))continue;
        const id=item.playlistSetVideoId;
        if(id&&entries.has(id))continue;
        if(id)entries.add(id);
        items.push(item);
      }
      if(items.length>main.length)autoplayState='queue';
      // Some layouts render a separate autoplay section before the player
      // store exposes automixItems. Ignore unrelated or stale mounted rows.
      else if(!Array.isArray(auto)){
        for(const row of dom){
          if(!row.autoplay||!row.visible||!row.video||row.entry&&entries.has(row.entry))continue;
          if(row.entry)entries.add(row.entry);
          items.push({videoId:row.video,playlistSetVideoId:row.entry,
            title:{simpleText:row.name},selected:row.selected});
          autoplayState='section';
        }
      }
    }
    return {items,mainCount:main.length,selected:state?.selectedItemIndex,autoplayState};
  }
  const label=value=>{
    const text=value?.simpleText||(Array.isArray(value?.runs)?value.runs.map(run=>run?.text||'').join(''):'');
    return typeof text==='string'?text.replace(/\s+/g,' ').trim().slice(0,130):'';
  };
  // The UI can keep extra rows mounted, or recycle them out of order.
  // Follow the actual queue, binding buttons only to identifiable elements.
  function project(items,dom,video,mainCount){
    if(!video||!items.some(item=>item?.videoId===video)||items.length>10000)return null;
    const groups=new Map(),counts=new Map(),mainCounts=new Map();
    for(const row of dom){
      if(!row.visible||!row.video)continue;
      if(!groups.has(row.video))groups.set(row.video,[]);
      groups.get(row.video).push(row);
    }
    for(const [i,item] of items.entries()){
      if(!videoId(item?.videoId)||!label(item.title))return null;
      counts.set(item.videoId,(counts.get(item.videoId)||0)+1);
      if(i<mainCount)mainCounts.set(item.videoId,(mainCounts.get(item.videoId)||0)+1);
    }
    return items.map((item,modelIndex)=>{
      const video=item.videoId,entry=entryId(item.playlistSetVideoId||item.setVideoId);
      const candidates=groups.get(video)||[];
      const separated=candidates.some(r=>r.autoplay),isAuto=modelIndex>=mainCount;
      const section=separated?candidates.filter(r=>r.autoplay===isAuto):candidates;
      const exact=entry?section.filter(r=>r.entry===entry):[];
      const count=counts.get(video),inMain=mainCounts.get(video)||0;
      const unique=(separated?(isAuto?count-inMain:inMain):count)===1;
      const row=exact.length===1?exact[0]:section.length===1&&unique&&
        (!entry||!section[0].entry||entry===section[0].entry)?section[0]:null;
      return {video,entry:entry||row?.entry||'',selected:item.selected===true||!!row?.selected,
        modelIndex,domIndex:row?.domIndex??-1,conflict:row?.conflict===true,title:label(item.title),
        artist:label(item.longBylineText)||label(item.shortBylineText)};
    });
  }
  function align(rows,items,video){
    const match=(row,item)=>row?.video&&row.video===item?.videoId&&
      (!item.playlistSetVideoId||!row.entry||row.entry===item.playlistSetVideoId);
    // Some layouts include placeholder elements, already played entries, or
    // a separate autoplay section. Only map a contiguous, verified run.
    const visible=rows.filter(row=>row.visible);
    const unique=(list,selected)=>{
      const picked=list.filter(selected);
      return picked.length===1?picked[0]:list.length===1?list[0]:null;
    };
    const active=video&&unique(visible.filter(row=>row.video===video),r=>r.selected);
    const playing=video&&unique(items.filter(item=>item?.videoId===video),it=>it.selected===true);
    const from=active&&playing?visible.indexOf(active):0;
    const start=active&&playing?items.indexOf(playing):0;
    let matched=0;
    for(let i=from,j=start;i<visible.length&&j<items.length;i++,j++){
      const row=visible[i],item=items[j];
      if(!match(row,item))break;
      row.modelIndex=j;
      row.entry||=entryId(item.playlistSetVideoId);
      row.selected||=item.selected===true;
      matched++;
    }
    return matched;
  }
  let previous=null;
  function read(event){
    const root=event.target;
    if(root!==document.querySelector('ytmusic-player-queue'))return;
    const player=document.querySelector('ytmusic-player #movie_player, #movie_player');
    const active=safely(()=>player.getVideoData());
    const video=videoId(active?.video_id||active?.videoId);
    const entry=entryId(active?.playlist_set_video_id||active?.playlistSetVideoId);
    const ad=!!player?.classList?.contains('ad-showing');
    const position=safely(()=>player.getCurrentTime());
    const duration=safely(()=>player.getDuration());
    if(event.type===seekRequest){
      const command=safely(()=>JSON.parse(event.detail));
      if(ad||!video||command?.video!==video||command.entry!==entry||
         !Number.isFinite(duration)||duration<=0||duration!==command.duration||
         !Number.isFinite(command.target)||command.target<0||command.target>duration)return;
      safely(()=>player.seekTo(command.target,true));
      return;
    }
    const dom=Array.from(root.querySelectorAll('ytmusic-player-queue-item'),(el,domIndex)=>{
      const data=renderer(el.data);
      const endpoint=data?.navigationEndpoint?.watchEndpoint;
      const button=el.querySelector('ytmusic-play-button-renderer, .play-button');
      const control=button?.data?.playNavigationEndpoint?.watchEndpoint||button?.data?.navigationEndpoint?.watchEndpoint;
      const ids=[data?.videoId,endpoint?.videoId,el.getAttribute('video-id'),control?.videoId].map(videoId).filter(Boolean);
      const entries=[data?.playlistSetVideoId,data?.setVideoId,endpoint?.playlistSetVideoId,control?.playlistSetVideoId].map(entryId).filter(Boolean);
      const name=el.querySelector('.song-title, .title')?.textContent?.trim();
      const autoplay=!!el.closest?.('#automix-contents, #automix, #autoplay-contents, [is-automix]:not([is-automix="false"])');
      return {
        video:ids[0]||'',entry:entries[0]||'',
        conflict:new Set(ids).size>1||new Set(entries).size>1,
        selected:data?.selected===true||el.selected===true,
        visible:!!name,autoplay,name:autoplay?name?.slice(0,130):undefined,modelIndex:-1,domIndex
      };
    });
    const {items,mainCount,selected,autoplayState}=queueItems(root,video,dom);
    const projected=project(items,dom,video,mainCount);
    const rows=projected||dom;
    if(projected){
      for(let i=mainCount;i<rows.length;i++)rows[i].autoplay=true;
      if(Number.isInteger(selected)&&rows[selected]?.video===video&&!rows.some(row=>row.selected))
        rows[selected].selected=true;
    }
    const matched=projected?rows.filter(r=>r.domIndex>=0).length:align(rows,items.slice(0,mainCount),video);
    const moveLimit=matched>1&&typeof root.dispatch==='function'?mainCount:0;
    // A player index alone may refer to a different playlist, a trimmed
    // list, or an earlier shuffle. Require an exact ordered ID match.
    let index=-1;
    const pos=safely(()=>player.getPlaylistIndex());
    if(video&&Number.isInteger(pos)&&rows[pos]?.video===video){
      const playlist=safely(()=>player.getPlaylist());
      if(Array.isArray(playlist)&&pos<playlist.length&&
        (playlist.length===rows.length||projected&&playlist.length===mainCount)&&
        playlist.every((id,i)=>id&&rows[i]?.video===id))index=pos;
    }
    const order=projected?'player':!items.length?'unavailable':matched<2?'different':moveLimit?'matched':'read-only';
    const snapshot={video,entry,index,rows,ad,moveLimit,order,matched,modelTotal:mainCount,
      autoplayState,autoplayTotal:projected?rows.length-mainCount:
        autoplayState==='off'?0:dom.filter(row=>row.autoplay&&row.visible).length};
    if(event.type===moveRequest){
      const expected=previous;previous=null;
      if(ad||!moveLimit||!expected||expected.root!==root||JSON.stringify(expected.snapshot)!==JSON.stringify(snapshot))return;
      const move=safely(()=>JSON.parse(event.detail));
      if(!move)return;
      const {from,to,current}=move;
      if(![from,to,current].every(Number.isInteger)||current<0||from<=current||to<=current||
          from===to||from>=rows.length||to>=rows.length||rows[current]?.video!==video)return;
      const fromIndex=rows[from].modelIndex,toIndex=rows[to].modelIndex,now=rows[current].modelIndex;
      if(now<0||fromIndex<=now||toIndex<=now||fromIndex>=moveLimit||toIndex>=moveLimit)return;
      root.dispatch({type:'MOVE_ITEM',payload:{fromIndex,toIndex}});
      return;
    }
    previous=moveLimit?{root,snapshot}:null;
    // The media element can span several gapless tracks. Read both song
    // times in this same task, outside the queue snapshot used for moves.
    const clock=Number.isFinite(position)&&Number.isFinite(duration)&&!ad?
      {position,duration,seek:!!video&&typeof player.seekTo==='function'}:null;
    const hasSongClock=typeof player?.getCurrentTime==='function'&&typeof player?.getDuration==='function';
    root.dispatchEvent(new CustomEvent(reply,{detail:JSON.stringify({...snapshot,clock,hasSongClock})}));
  }
  window[key]=read;
  document.addEventListener(request,read);
  document.addEventListener(moveRequest,read);
  document.addEventListener(seekRequest,read);
})();
