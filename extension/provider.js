globalThis.createMusicProvider = (doc, mediaSession = () => null, wait = ms => new Promise(r=>setTimeout(r,ms))) => {
  const { OP, MAX_ROWS, MAX_REV, clean, version, unpack } = MusicProtocol;
  const Q = (root, selector) => root?.querySelector(selector) || null;
  const qa = (root, selector) => Array.from(root?.querySelectorAll?.(selector) || []);
  const text = (root,sel) => clean(Q(root,sel)?.textContent);
  const aria = e => e?.getAttribute('aria-label') || e?.getAttribute('title') || '';
  const enabled = e => !!e && !e.disabled && e.getAttribute?.('aria-disabled') !== 'true';
  function coverURL(img,extra=[]){
    const candidates=[img?.currentSrc,img?.src,img?.getAttribute?.('data-src'),...extra];
    return candidates.find(url=>typeof url==='string'&&url.length<=2048&&
      /^https:\/\/(?:lh3\.googleusercontent\.com|i\.ytimg\.com)\//i.test(url))||'';
  }
  const isMarked = el => (el.hasAttribute('selected') && el.getAttribute('selected') !== 'false')
    || /^(?:playing|paused)$/i.test(el.getAttribute('play-button-state')) || el.getAttribute('aria-current') === 'true'
    || el.getAttribute('aria-selected')==='true';
  function readQueue(root,nodes){
    if(!root?.dispatchEvent)return null;
    let raw;
    const receive=e=>{raw=e.detail;};
    root.addEventListener('music-deck-queue-state',receive);
    try{
      // Read during the same task as the DOM snapshot, including immediately
      // before a command. Never reuse a previous selection during navigation.
      root.dispatchEvent(new CustomEvent('music-deck-read-queue',{bubbles:true}));
      if(typeof raw!=='string'||raw.length>12*1024*1024)return null;
      const data=JSON.parse(raw);
      const valid=r=>r&&typeof r.video==='string'&&/^(?:[A-Za-z0-9_-]{11})?$/.test(r.video)&&
        typeof r.entry==='string'&&/^[A-Za-z0-9_=%.-]{0,160}$/.test(r.entry);
      if(!valid(data)||!Array.isArray(data.rows)||
         !data.rows.every(r=>valid(r)&&typeof r.selected==='boolean')||
         !Number.isInteger(data.index)||data.index< -1||data.index>=data.rows.length)return null;
      if(data.order==='player'){
        if(data.rows.length>10000||!Number.isInteger(data.modelTotal)||data.modelTotal<0||
          !Number.isInteger(data.autoplayTotal)||data.autoplayTotal<0||data.rows.length!==data.modelTotal+data.autoplayTotal||
          !data.rows.every((r,i)=>r.modelIndex===i&&!!r.autoplay===(i>=data.modelTotal)&&r.video&&clean(r.title)&&Number.isInteger(r.domIndex)&&
            r.domIndex>=-1&&r.domIndex<nodes.length))return null;
      }else if(data.rows.length!==nodes.length)return null;
      return data;
    }catch{return null;}
    finally{root.removeEventListener('music-deck-queue-state',receive);}
  }
  function resolveCurrent(all,model,title){
    if(!title||model?.ad)return {};
    const active=model?.video;
    const byVideo=active?all.filter(r=>r.videoId===active):[];
    const byEntry=model?.entry?all.filter(r=>r.entryId===model.entry):[];
    const flags=all.filter(r=>r.chosen);
    const marked=all.filter(r=>r.current);
    const indexed=model?.index>=0?all.find(r=>r.index===model.index):null;
    const exact=byEntry.length===1?byEntry[0]:null;
    const chosen=flags.length===1?flags[0]:null;
    // Multiple occurrences of the same video need an occurrence-level
    // signal. Never use a title, album cover or the first row as a tie-break.
    let row=exact||indexed||chosen;
    let source=exact?'entry':indexed?'playlist':chosen?'selection':'';
    if(!row&&byVideo.length===1&&!all.some(r=>!r.videoId&&r.title===title)){
      row=byVideo[0];source='video';
    }
    if(!row&&marked.length===1){row=marked[0];source='marker';}
    if(!row||row.title!==title||[exact,indexed,chosen].some(r=>r&&r!==row))return {};
    if(active&&((row.videoId&&row.videoId!==active)||(byVideo.length&&!byVideo.includes(row))))return {};
    if(model?.entry&&row.entryId&&row.entryId!==model.entry)return {};
    return {selected:row,source};
  }
  const identity = new WeakMap();
  const getId = el => { if (!identity.has(el)) identity.set(el,++nodeSeq); return identity.get(el); };
  let nodeSeq=0, rev=version(), signature,queueRev=0,ack=null,busy=false;
  let localActionAt=0,catalogFence=null;
  function localAction(){
    // Invalidate phone commands from before a real desktop interaction,
    // even when the player has not finished updating its queue yet.
    localActionAt=Date.now();catalogFence=null;
    rev=rev===MAX_REV?1:rev+1;
  }
  let page=0,anchor=null;
  const span=MAX_ROWS-1;
  let trackSerial=version(),lastTrack,lastClock,previousClock,transitionUntil=0;
  const continuousMedia=new WeakSet();
  function songTime(bar,model,video,changed){
    // A gapless stream's media time includes earlier songs and its duration
    // may be just the buffered range. Never mix the two timelines.
    const usable=c=>Number.isFinite(c?.position)&&Number.isFinite(c.duration)&&
      c.position>=0&&c.duration>0&&c.duration<=86400&&c.position<=c.duration+1;
    const api=model?.clock;
    const media={position:video?.currentTime,duration:video?.duration};
    const times=text(bar,'.time-info').match(/\d+(?::[0-5]\d){1,2}/g);
    const seconds=s=>s.split(':').reduce((n,v)=>n*60+Number(v),0);
    const display=times?.length===2?{position:seconds(times[0]),duration:seconds(times[1])}:null;
    if(changed){
      previousClock=lastClock;
      lastClock=null;
      transitionUntil=Date.now()+2500;
    }
    // The title, player clock and rendered time label can change on
    // different frames. Reject a lingering end time from the previous song.
    const switching=previousClock&&Date.now()<transitionUntil;
    const stale=c=>switching&&previousClock.position>2&&
      Math.abs(c.duration-previousClock.duration)<1.5&&Math.abs(c.position-previousClock.position)<2.5;
    const active=c=>usable(c)&&!stale(c);
    let clock;
    if(active(api))clock={...api,source:'player'};
    else if(active(display))clock={...display,source:'bar'};
    if(clock){
      if(video&&media.position-clock.position>3)continuousMedia.add(video);
    }else if(model?.hasSongClock||continuousMedia.has(video)||switching&&stale(media)||
             lastClock&&lastClock.source!=='media'){
      // Never substitute a cumulative stream time for a missing song time.
      return {position:lastClock?.position??0,duration:lastClock?.duration??0,source:'pending'};
    }else{
      clock={position:Number.isFinite(media.position)?Math.max(0,media.position):0,
        duration:usable(media)?media.duration:0,source:'media'};
    }
    lastClock=clock;
    return clock;
  }
  // Account-state changes are exposed only if the actual current player
  // provides an unambiguous like state and an explicit like control.
  function likeControl(bar){
    const root=Q(bar,'ytmusic-like-button-renderer');
    const status=root?.getAttribute('like-status');
    if(!['LIKE','DISLIKE','INDIFFERENT'].includes(status))return null;
    const buttons=qa(root,'#button-shape-like button, #like-button button, button[aria-label="Like"], button[aria-label="Unlike"], button[aria-label="Like this song"], button[aria-label="Unlike this song"]');
    const candidates=buttons.filter(b=>enabled(b)&&b.isConnected&&b.getClientRects?.().length>0&&
      b.checkVisibility?.({checkOpacity:true,checkVisibilityCSS:true})!==false);
    if(candidates.length!==1)return null;
    const button=candidates[0],pressed=button.getAttribute('aria-pressed');
    if(pressed!==null&&pressed!==String(status==='LIKE'))return null;
    const label=aria(button).toLowerCase();
    if(status==='LIKE'&&['like','like this song'].includes(label)||status!=='LIKE'&&['unlike','unlike this song'].includes(label))return null;
    return {button,status};
  }
  function visible(node){
    return enabled(node)&&node.isConnected&&node.getClientRects?.().length>0&&
      node.checkVisibility?.({checkOpacity:true,checkVisibilityCSS:true})!==false&&
      !node.closest?.('[hidden],[inert],[aria-hidden="true"]');
  }
  function searchBox(){
    const box=Q(doc,'ytmusic-search-box');
    const fields=qa(box,'input').filter(e=>visible(e)&&!e.readOnly&&['text','search'].includes(e.type));
    if(fields.length!==1)return null;
    const input=fields[0];
    if(!input.dispatchEvent)return null;
    // The Polymer search box handles Enter; a dedicated visible search
    // button is preferred only when its intent is unambiguous.
    const buttons=qa(box,'button[aria-label="Search"]').filter(visible);
    return {input,button:buttons.length===1?buttons[0]:null};
  }
  const libraryRoutes={28:'/library',29:'/playlist?list=LM',30:'/library/playlists',31:'/library/albums'};
  function libraryURL(anchor){
    try{
      const url=new URL(anchor?.getAttribute('href'),'https://music.youtube.com/');
      if(url.origin!=='https://music.youtube.com'||url.hash)return null;
      if(['/library','/library/playlists','/library/albums','/library/songs'].includes(url.pathname)&&!url.search)return {kind:'library',path:url.pathname};
      if(url.pathname==='/playlist'&&/^[A-Za-z0-9_-]{2,100}$/.test(url.searchParams.get('list'))&&[...url.searchParams.keys()].length===1)
        return {kind:'playlist',path:url.pathname+url.search};
      if(/^\/browse\/MPREb[A-Za-z0-9_-]{1,90}$/.test(url.pathname)&&!url.search)return {kind:'album',path:url.pathname};
    }catch{}
    return null;
  }
  function libraryLinks(){
    // Only actual visible links to the exact fixed library routes. No data
    // endpoints, account IDs, arbitrary URI or desktop commands.
    const anchors=qa(doc,'ytmusic-guide-entry-renderer a[href], ytmusic-nav-bar a[href], ytmusic-chip-cloud-chip-renderer a[href], ytmusic-two-row-item-renderer a[href], ytmusic-responsive-list-item-renderer a[href]').filter(visible);
    const links={};
    for(const [arg,path] of Object.entries(libraryRoutes)){
      const candidates=anchors.filter(a=>libraryURL(a)?.path===path);
      if(candidates.length)links[arg]=candidates[0];
    }
    return links;
  }
  function songLinks(row){
    return qa(row,'a[href]').map(a=>{
      try{
        const u=new URL(a.getAttribute('href'),'https://music.youtube.com/');
        return u.origin==='https://music.youtube.com'&&u.pathname==='/watch'&&u.searchParams.getAll('v').length===1&&
          /^[A-Za-z0-9_-]{11}$/.test(u.searchParams.get('v'))?{a,id:u.searchParams.get('v')}:null;
      }catch{return null;}
    }).filter(Boolean);
  }
  function catalogMenu(row){
    // YTM's row action button is often transparent until mouse hover.
    // Require one attached menu control in the visible result row,
    // not hover-dependent geometry or opacity. Explicit hidden/inert/disabled controls still refuse.
    const candidates=qa(row,'ytmusic-menu-renderer button, ytmusic-menu-renderer tp-yt-paper-icon-button, ytmusic-menu-renderer yt-icon-button')
      .filter(b=>enabled(b)&&b.isConnected&&
        !b.closest?.('[hidden],[inert],[aria-hidden="true"],[disabled],[aria-disabled="true"]'));
    const leaves=candidates.filter(b=>!candidates.some(c=>c!==b&&b.contains?.(c)));
    return leaves.length===1?leaves[0]:null;
  }
  function resultRows(){
    const path=doc.location?.pathname||'';
    if(path!=='/search'&&!/^\/library(?:\/(?:playlists|albums|songs))?$/.test(path)&&path!=='/playlist'&&!/^\/browse\/MPREb[A-Za-z0-9_-]+$/.test(path))return [];
    const root=Q(doc,path==='/search'?'ytmusic-search-page':'ytmusic-browse-response');
    const nodes=qa(root,'ytmusic-responsive-list-item-renderer').filter(visible),seen=new Set(),results=[];
    if(catalogFence){
      if(doc.location.pathname!=='/search'||new URLSearchParams(doc.location.search).get('q')!==catalogFence.query)return [];
      // Search route/DOM change need not be atomic. Never present stale
      // nodes from the preceding query even after the URL has changed.
      if(nodes.some(node=>catalogFence.nodes.has(node)))return [];
      if(nodes.length)catalogFence=null;
    }
    for(const row of nodes){
      const links=songLinks(row);
      const ids=[...new Set(links.map(l=>l.id))];
      if(ids.length!==1||seen.has(ids[0]))continue;
      const title=clean(links.find(l=>clean(l.a.textContent))?.a.textContent||text(row,'.title'));
      if(!title)continue;
      const play=links.find(l=>visible(l.a)&&clean(l.a.textContent))?.a;
      seen.add(ids[0]);
      results.push({row,id:ids[0],title,artist:text(row,'.secondary-flex-columns, .subtitle'),
        menu:catalogMenu(row),play});
      if(results.length>=12)break;
    }
    // Collections are local navigational links; their IDs stay in this
    // provider and are never accepted from the phone.
    if(path!=='/search'&&results.length<12){
      const cards=[...nodes,...qa(root,'ytmusic-two-row-item-renderer').filter(visible)];
      for(const row of cards){
        const choices=qa(row,'a[href]').map(a=>({a,target:libraryURL(a)})).filter(x=>x.target&&x.target.kind!=='library');
        const paths=[...new Set(choices.map(x=>x.target.path))];
        if(paths.length!==1||seen.has(paths[0]))continue;
        const choice=choices.find(x=>clean(x.a.textContent));
        if(!choice)continue;
        const title=clean(choice.a.textContent);seen.add(paths[0]);
        results.push({id:paths[0],kind:choice.target.kind,row,link:choice.a,title,artist:text(row,'.subtitle, .secondary-flex-columns')});
        if(results.length>=12)break;
      }
    }
    return results;
  }
  let lyricTrack=null,oldLyricNodes=new Set(),previousLyricNodes=new Set();
  function lyricsView(identity,serial,trackChanged){
    const tabs=qa(doc,'ytmusic-player-page tp-yt-paper-tab, ytmusic-player-page [role="tab"]').filter(visible);
    const choice=name=>{
      const matches=tabs.filter(t=>String(t.textContent||aria(t)).trim().toLowerCase()===name);
      return matches.length===1?matches[0]:null;
    };
    const tab=choice('lyrics'),upNext=choice('up next');
    const selected=t=>!!(t?.getAttribute('aria-selected')==='true'||t?.hasAttribute?.('selected')&&t.getAttribute('selected')!=='false');
    const open=!!tab&&selected(tab);
    const root=Q(doc,'ytmusic-player-lyrics-renderer, ytmusic-timed-lyrics-renderer');
    const lines=qa(root,'ytmusic-timed-lyrics-line-renderer, [aria-current="true"]').filter(visible);
    if(trackChanged&&lyricTrack!==null)oldLyricNodes=previousLyricNodes;
    lyricTrack=serial;previousLyricNodes=new Set(lines);
    const claimed=root?.getAttribute?.('video-id');
    const marked=lines.filter(line=>line.getAttribute('aria-current')==='true'||line.hasAttribute?.('is-active')&&line.getAttribute('is-active')!=='false');
    let line='';
    if(open&&identity&&(!claimed||claimed===identity)&&marked.length===1&&(claimed===identity||!oldLyricNodes.has(marked[0]))){
      line=clean(marked[0].textContent,240);
      oldLyricNodes.clear();
    }
    return {tab,upNext,open,upNextOpen:!!upNext&&selected(upNext),line};
  }
  function snapshot() {
    const bar=Q(doc,'ytmusic-player-bar'), video=Q(doc,'video.html5-main-video, ytmusic-player video');
    const meta=mediaSession();
    const title=text(bar,'.title.ytmusic-player-bar, .title') || clean(meta?.title);
    const byline=text(bar,'.byline.ytmusic-player-bar, .byline');
    const artist=clean(meta?.artist) || byline;
    const album=clean(meta?.album) || text(bar,'.byline a[href*="MPREb"]');
    const img=Q(bar,'img.image, .thumbnail img, img');
    const art=coverURL(img,Array.from(meta?.artwork||[],item=>item.src).reverse());
    const root=Q(doc,'ytmusic-player-queue');
    const nodes=qa(root,'ytmusic-player-queue-item'),model=readQueue(root,nodes);
    const projected=model?.order==='player';
    const all=(projected?model.rows:nodes).map((_,index) => {
      const item=model?.rows[index],videoId=item?.video||'',entryId=item?.entry||'';
      let el=nodes[projected?item.domIndex:index];
      const name=projected?clean(item.title):text(el,'.song-title, .title');
      if(item?.conflict||projected&&name!==text(el,'.song-title, .title'))el=null;
      const autoplay=item?.autoplay===true;
      const menu=autoplay?null:Q(el,'ytmusic-menu-renderer button, #menu button, button[aria-label="More actions"]');
      const handle=autoplay?null:Q(el,'#drag-handle, .drag-handle, [draggable="true"], [aria-label*="Drag"], #reorder, .reorder, #reorder-icon');
      // A combined selector picks whichever matches first in document order,
      // which may be a navigational title link instead of the play control.
      const control=Q(el,'ytmusic-play-button-renderer, .play-button');
      const label=Q(el,'.song-title, .title');
      const play=control||(label?.closest?.('a[href]')||label?.querySelector?.('a[href]')?null:label);
      return {el,index,autoplay,modelIndex:item?.modelIndex,videoId,entryId,chosen:item?.selected===true,id:(el?getId(el):'model'+index)+':'+videoId+':'+entryId,
        title:name, artist:(projected&&clean(item.artist))||text(el,'.byline, .subtitle'), current:!!el&&isMarked(el), menu, handle, play};
    }).filter(r=>r.title&&!(r.autoplay&&model?.autoplayState==='off'));
    const {selected,source}=resolveCurrent(all,model,title);
    for(const r of all){
      if(!selected||model&&!r.videoId||!enabled(r.play)||r.play.isConnected===false)r.play=null;
    }
    const currentIndex=selected ? all.indexOf(selected) : -1;
    const id=model?.video||'',entry=selected?.entryId||model?.entry||'';
    const changed=!!lastTrack&&(id&&lastTrack.id?
      id!==lastTrack.id||!!(entry&&lastTrack.entry&&entry!==lastTrack.entry):
      !!(title&&lastTrack.title&&title!==lastTrack.title));
    if(changed)trackSerial=trackSerial===MAX_REV?1:trackSerial+1;
    if(id||title){
      const prior=changed?null:lastTrack;
      lastTrack={title:title||prior?.title,id:id||prior?.id,entry:entry||prior?.entry};
    }
    const timing=songTime(bar,model,video,changed);
    if(anchor!==selected?.id){page=0;anchor=selected?.id;}
    const lastPage=selected?Math.max(0,Math.ceil((all.length-currentIndex-1)/span)-1):0;
    page=Math.min(page,lastPage);
    const start=currentIndex+1+page*span;
    const rows=selected?[selected,...all.slice(start,start+span)]:all.slice(0,MAX_ROWS);
    const limit=model?.moveLimit;
    const canDispatch=!!selected&&!!model?.video&&selected.videoId===model.video&&
      Number.isInteger(limit)&&selected.modelIndex>=0&&limit>selected.modelIndex+1;
    for(const row of all)row.direct=canDispatch&&!row.autoplay&&row.modelIndex>selected.modelIndex&&row.modelIndex<limit;
    const buttons={
      playback:Q(bar,'#play-pause-button, .play-pause-button'), previous:Q(bar,'.previous-button, #previous-button'),
      next:Q(bar,'.next-button, #next-button'), shuffle:Q(bar,'.shuffle, #shuffle, [aria-label*="Shuffle"]'),
      repeat:Q(bar,'.repeat, #repeat, [aria-label*="Repeat"]')
    };
    const identified=!model?.ad&&model?.video&&selected?.videoId===model.video&&source!=='marker';
    const like=identified&&!Q(doc,'ytmusic-nav-bar a[href*="accounts.google.com"], ytmusic-nav-bar .sign-in-link')?likeControl(bar):null;
    const menuButtons=identified?qa(bar,'ytmusic-menu-renderer button').filter(b=>enabled(b)&&b.isConnected&&
      b.getClientRects?.().length>0&&b.checkVisibility?.({checkOpacity:true,checkVisibilityCSS:true})!==false):[];
    const radio=menuButtons.length===1?menuButtons[0]:null;
    const search=searchBox(),catalog=resultRows(),library=libraryLinks();
    const lyrics=lyricsView(identified?model.video:null,trackSerial,changed);
    const cap={lyrics:!!lyrics.tab,upNext:!!lyrics.upNext,catalogSearch:!!search,libraryHome:!!library[28],libraryLiked:!!library[29],libraryPlaylists:!!library[30],libraryAlbums:!!library[31],like:!!like,radio:!!radio,refresh:true, play:!!video || enabled(buttons.playback), previous:enabled(buttons.previous), next:enabled(buttons.next),
      seek:timing.source!=='pending'&&timing.duration>0&&(timing.seek===true||!!video&&Number.isFinite(video.currentTime)), volume:!!video,
      shuffle:enabled(buttons.shuffle), repeat:enabled(buttons.repeat)};
    const queueMode=currentIndex>=0?'up-next':'loaded';
    const state=!title?'waiting':!rows.length?'queue-unavailable':'ready';
    const sig=JSON.stringify([locationKey(),title,artist,state,queueMode,page,limit,trackSerial,model?.video,model?.entry,model?.index,model?.autoplayState,selected?.id,source,like?.status,
      all.map(r=>[r.id,r.modelIndex,r.autoplay,r.current,r.chosen,r.title,r.artist,!!r.play,!!r.handle,enabled(r.menu)]),catalog.map(r=>[r.id,r.kind,r.title,r.artist,!!r.menu,!!r.link,!!r.play,getId(r.row)]),lyrics.open,cap]);
    if(sig!==signature){rev=rev===MAX_REV ? 1 : rev+1;signature=sig;queueRev=rev;}
    // Exact queue entry is an internal checkpoint identity, never a panel field.
    const recoveryIdentity=model?.order==='player'&&!model.ad&&model.video&&model.entry&&selected?.videoId===model.video&&
      selected.entryId===model.entry&&all.filter(r=>r.entryId===model.entry).length===1?{video:model.video,entry:model.entry}:null;
    const payload={schema:2,rev,state,queueMode,cap,provider:'YouTube Music',track:{title,artist,album},localActionAt,recoveryIdentity,currentVideo:identified?model.video:null,liked:like?.status==='LIKE',lyricsOpen:lyrics.open,lyricLine:lyrics.line,catalog:catalog.map(r=>({title:r.title,artist:r.artist,kind:r.kind||'song',add:!!r.menu&&projected&&!!model?.video&&!model?.ad,addUnavailable:r.menu?(projected&&model?.video&&!model?.ad?'':'queue'):'menu',open:!!r.link,play:!!r.play&&!model?.ad})),
      hidden:doc.visibilityState==='hidden',queueOffset:Math.max(0,currentIndex),queueTotal:all.length,queuePage:page,queueRev,queueOrder:model?.order,
      queueMatched:model?.matched,queueModelTotal:model?.modelTotal,autoplayTotal:model?.autoplayTotal||0,autoplayState:model?.autoplayState,
      queueSource:source||(!model?'no-model':model.ad?'ad':!model.video?'no-video':
        all.some(r=>r.videoId===model.video)?'ambiguous':'unmatched'),
      standalone:!!doc.defaultView?.matchMedia?.('(display-mode: standalone), (display-mode: minimal-ui), (display-mode: window-controls-overlay)').matches,
      signedOut:!!Q(doc,'ytmusic-nav-bar a[href*="accounts.google.com"], ytmusic-nav-bar .sign-in-link'),
      playback:video?.paused===true?'paused':video?.paused===false?(video.readyState<3?'buffering':'playing'):'unknown',
      trackSerial,clockSource:timing.source,playbackRate:video?.playbackRate||1,
      position:Math.round(timing.position*10)/10,duration:Math.round(timing.duration*10)/10,
      volume:video?Math.round(video.volume*100):0, shuffleOn:buttons.shuffle?.getAttribute('aria-pressed')==='true',
      repeatMode:clean(aria(buttons.repeat),30),
      partial:(selected?page<lastPage:all.length>MAX_ROWS)||!!Q(root,'ytmusic-automix-preview-video-renderer, ytmusic-continuation-item-renderer'),
      rows:rows.map(r=>{
        const cover=Q(r.el,'ytmusic-thumbnail-renderer img, .thumbnail img, img#img, yt-img-shadow img, img.image');
        return {title:r.title,artist:r.artist,current:r===selected,autoplay:r.autoplay,art:coverURL(cover)||(projected?'https://i.ytimg.com/vi/'+r.videoId+'/default.jpg':''),
          play:r!==selected&&!!r.play,remove:!!selected&&r!==selected&&enabled(r.menu),move:!!selected&&r!==selected&&(r.direct||!!r.handle)};
      }),
      ack,art,observedAt:Date.now()};
    return {payload,rows,all,video,buttons,like,radio,search,catalog,library,lyrics,selected,root,lastPage,currentIndex,activeVideo:model?.video,activeEntry:model?.entry,timing};
  }
  function locationKey(){return doc.location?.pathname + (doc.location?.search || '');}
  // Library and playlist removal can appear in the same popup. Match the
  // complete queue action only, without truncating labels or guessing by icon.
  const menuSelector='ytmusic-menu-popup-renderer ytmusic-menu-service-item-renderer, ytmusic-menu-popup-renderer [role="menuitem"]';
  const menuLabel=value=>String(value||'').normalize('NFC').replace(/[\u061c\u200e\u200f\u2066-\u2069]/g,'')
    .replace(/'/g,'’').replace(/\s+/g,' ').trim().toLowerCase();
  const queueActions=new Set([
    'Remove from queue',
    'Aus der Warteschlange entfernen',
    'Quitar de la cola','Eliminar de la cola','Quitar de la cola de reproducción',
    'Retirer de la file d’attente','Supprimer de la file d’attente',
    'Rimuovi dalla coda','Remover da fila','Uit wachtrij verwijderen','Uit de wachtrij verwijderen',
    'Usuń z kolejki','Удалить из очереди','Вилучити з черги','Sıradan kaldır',
    'कतार से हटाएं','कतार से हटाएँ','क्यू से हटाएं','क्यू से हटाएँ',
    'إزالة من قائمة المحتوى التالي','إزالة من قائمة الانتظار',
    'キューから削除','재생목록 대기열에서 삭제','대기열에서 삭제',
    '从队列中移除','从队列中删除','從佇列中移除','從播放佇列中移除'
  ].map(menuLabel));
  function visibleActions(){
    const items=qa(doc,menuSelector).filter(e=>e.isConnected&&e.getClientRects().length>0&&
      e.checkVisibility?.({checkOpacity:true,checkVisibilityCSS:true})!==false&&
      !e.closest?.('[hidden],[inert],[aria-hidden="true"]'));
    // A service renderer can contain its own role=menuitem control.
    return items.filter(e=>!items.some(parent=>parent!==e&&parent.contains?.(e)));
  }
  function removalAction(){
    const items=visibleActions();
    const popups=new Set(items.map(e=>e.closest?.('ytmusic-menu-popup-renderer')));
    if(popups.size>1)throw Error('Multiple menus are open. Close them and try again.');
    const matches=items.filter(e=>{
      const labels=[e.textContent,e.getAttribute('aria-label'),e.querySelector?.('[role="menuitem"]')?.getAttribute('aria-label')]
        .map(menuLabel).filter(Boolean);
      return labels.length>0&&labels.every(label=>queueActions.has(label));
    });
    if(matches.length>1)throw Error('Multiple queue actions found. Check the player.');
    const item=matches[0];
    const disabled='[disabled],[aria-disabled="true"]';
    return enabled(item)&&!item.closest?.(disabled)&&!item.querySelector?.(disabled)?item:null;
  }
  // Only an explicit navigation control with the current video's radio
  // destination is safe. Never invoke arbitrary menu actions or site APIs.
  function radioAction(video){
    const items=qa(doc,'ytmusic-menu-popup-renderer ytmusic-menu-navigation-item-renderer')
      .filter(e=>e.isConnected&&e.getClientRects?.().length>0&&
        e.checkVisibility?.({checkOpacity:true,checkVisibilityCSS:true})!==false&&
        !e.closest?.('[hidden],[inert],[aria-hidden="true"]'));
    if(new Set(items.map(e=>e.closest?.('ytmusic-menu-popup-renderer'))).size>1)return null;
    const choices=items.filter(e=>{const labels=[e.textContent,aria(e)].map(menuLabel).filter(Boolean);return labels.length>0&&labels.every(label=>label==='start radio');});
    if(choices.length!==1)return null;
    const item=choices[0],link=Q(item,'a[href]');
    try{
      const url=new URL(link?.getAttribute('href'),'https://music.youtube.com/');
      const id=url.searchParams.get('list');
      if(url.origin!=='https://music.youtube.com'||url.pathname!=='/watch'||url.searchParams.get('v')!==video||
         id!=='RDAMVM'+video||!enabled(link)||!enabled(item))return null;
      return {item,link,id};
    }catch{return null;}
  }
  function click(node) { if (!enabled(node)) throw Error('Control unavailable in this player layout.'); node.click(); }
  async function confirm(fn) {
    if(fn())return true;
    for(let i=0;i<10;i++){await wait(220);if(fn())return true;}
    return false;
  }
  function drag(source,target) {
    const view=doc.defaultView, start=source.getBoundingClientRect(), end=target.getBoundingClientRect();
    if (!start.width || !end.width || !view?.PointerEvent) return false;
    const x=start.left+start.width/2, y=start.top+start.height/2;
    const x2=end.left+end.width/2, y2=end.top+end.height/2;
    const at=(el,type,clientX,clientY,buttons) => el.dispatchEvent(new view.PointerEvent(type,
      {bubbles:true,composed:true,cancelable:true,pointerId:1,pointerType:'mouse',isPrimary:true,clientX,clientY,button:0,buttons}));
    at(source,'pointerdown',x,y,1);
    for(let i=1;i<=7;i++){const xx=x+(x2-x)*i/7, yy=y+(y2-y)*i/7;
      at(doc.elementFromPoint(xx,yy)||target,'pointermove',xx,yy,1);}
    at(doc.elementFromPoint(x2,y2)||target,'pointerup',x2,y2,0);
    return true;
  }
  function htmlDrag(source,target) {
    const w=doc.defaultView;
    if(!w?.DragEvent || !w?.DataTransfer)return false;
    const dt=new w.DataTransfer();
    const send=(el,type)=>el.dispatchEvent(new w.DragEvent(type,{bubbles:true,composed:true,cancelable:true,dataTransfer:dt}));
    send(source,'dragstart');send(target,'dragenter');send(target,'dragover');send(target,'drop');send(source,'dragend');
    return true;
  }
  function seekTo(s,target){
    if(s.timing.source==='player'&&s.timing.seek===true){
      s.root.dispatchEvent(new CustomEvent('music-deck-seek-track',{bubbles:true,detail:JSON.stringify({
        video:s.activeVideo,entry:s.activeEntry,duration:s.timing.duration,target
      })}));
    }else{
      const offset=Math.max(0,s.video.currentTime-s.timing.position);
      s.video.currentTime=offset+target;
    }
  }
  async function restorePosition(message,saved,profile){
    if(busy)return false;
    busy=true;
    try{
      const s=snapshot(),now=Date.now();
      if(message.rev!==s.payload.rev||message.savedAt!==saved?.savedAt)return false;
      const target=MusicRecovery.target(saved,s.payload,{profile,now,sent:message.sent,single:true,cold:true});
      if(target===null)return false;
      seekTo(s,target);
      return !!await confirm(()=>{
        const t=snapshot().payload,id=t.recoveryIdentity;
        return t.trackSerial===s.payload.trackSerial&&id?.video===saved.video&&id?.entry===saved.entry&&
          t.localActionAt<=saved.savedAt&&t.playback==='paused'&&t.clockSource!=='pending'&&Math.abs(t.position-target)<1.5;
      });
    }catch{return false;}
    finally{busy=false;rev=rev===MAX_REV?1:rev+1;}
  }
  async function searchCatalog(query,expectedRev,desktopActionAt){
    if(busy||typeof query!=='string'||!query.trim()||
       /[\p{Cc}\p{Cf}\p{Cs}]/u.test(query)||new TextEncoder().encode(query).length>96)return null;
    busy=true;
    try{
      const s=snapshot();
      if(s.payload.rev!==expectedRev||s.payload.localActionAt!==desktopActionAt||!s.search)return null;
      const {input,button}=s.search,win=doc.defaultView;
      if(doc.location?.pathname!=='/search'||new URLSearchParams(doc.location.search).get('q')!==query){
        const old=Q(doc,'ytmusic-search-page');
        catalogFence={query,nodes:new Set(qa(old,'ytmusic-responsive-list-item-renderer'))};
      }
      if(!visible(input)||!win?.Event||!win.KeyboardEvent)return null;
      const setter=Object.getOwnPropertyDescriptor(win.HTMLInputElement?.prototype||{},'value')?.set;
      if(setter)setter.call(input,query);
      else input.value=query;
      input.dispatchEvent(new win.Event('input',{bubbles:true,composed:true}));
      if(input.value!==query||!visible(input))return null;
      if(button&&visible(button))click(button);
      else input.dispatchEvent(new win.KeyboardEvent('keydown',{key:'Enter',code:'Enter',keyCode:13,which:13,bubbles:true,composed:true,cancelable:true}));
      // Do not report a search until the actual site is on the exact query.
      // Never navigate to an invented endpoint or open a new tab.
      if(!await confirm(()=>doc.location?.pathname==='/search'&&
        new URLSearchParams(doc.location.search).get('q')===query&&Q(doc,'ytmusic-search-page')))return null;
      return snapshot().payload;
    }catch{return null;}
    finally{busy=false;rev=rev===MAX_REV?1:rev+1;}
  }
  // Sleep is an explicit, non-toggling pause of the same fresh capture.
  async function sleepPause({rev:expected,deadline}){
    if(busy||!Number.isSafeInteger(deadline))return false;
    busy=true;
    try{
      const now=Date.now(),s=snapshot();
      if(now<deadline||now-deadline>30000||s.payload.rev!==expected||
        s.payload.localActionAt>deadline||!s.video||s.payload.signedOut)return false;
      if(s.video.paused)return true;
      s.video.pause();
      return !!await confirm(()=>s.video.paused);
    }catch{return false;}
    finally{busy=false;rev=rev===MAX_REV?1:rev+1;}
  }
  async function perform(token,resuming=false) {
    if(busy)return null;
    busy=true;
    let status='error',detail='';
    try {
      const cmd=unpack(token),s=snapshot();
      if(!cmd || cmd.rev!==s.payload.rev) throw Error('Player changed. Refresh and try again.');
      const {op,arg}=cmd;
      const {video,buttons,rows,selected}=s;
      const target=rows[arg];
      if(s.payload.state==='waiting' && op!==OP.REFRESH && !(op===OP.SELECT&&arg>=30&&arg<42))throw Error('Start a track in YouTube Music first.');
      switch(op){
        case OP.REFRESH: {
          if(arg===0)break;
          if(arg>=28&&arg<=31){
            const a=s.library[arg],target=libraryURL(a);
            if(!target||target.path!==libraryRoutes[arg]||!visible(a))throw Error('Library navigation unavailable in this layout.');
            if(locationKey()===target.path)break;
            click(a);
            if(!await confirm(()=>locationKey()===target.path))throw Error('Library navigation was not confirmed.');
            catalogFence=null;
            break;
          }
          if(arg>=16&&arg<=27){
            const index=arg-16,target=s.catalog[index],view=s.payload.catalog[index];
            if(!view?.add||!target?.menu||visibleActions().length)throw Error('Catalog add is unavailable. Close any open menu.');
            const before=s.all.filter(r=>!r.autoplay&&r.videoId===target.id).length;
            const oldLocation=locationKey(),queueKey=t=>JSON.stringify(t.all.filter(r=>!r.autoplay).map(r=>[r.videoId,r.entryId]));
            const oldQueue=queueKey(s);
            click(target.menu);
            const addAction=()=>{
              const candidates=visibleActions().filter(e=>{
                const labels=[e.textContent,aria(e),e.querySelector?.('[role="menuitem"]')?.getAttribute('aria-label')].map(menuLabel).filter(Boolean);
                return labels.length>0&&labels.every(label=>label==='add to queue');
              });
              if(new Set(visibleActions().map(e=>e.closest?.('ytmusic-menu-popup-renderer'))).size>1)return null;
              return candidates.length===1&&enabled(candidates[0])&&!candidates[0].closest?.('[disabled],[aria-disabled="true"]')&&!candidates[0].querySelector?.('[disabled],[aria-disabled="true"]')?candidates[0]:null;
            };
            let choice=null;
            await confirm(()=>{choice=addAction();return !!choice;});
            const current=snapshot(),fresh=addAction();
            // Opening the popup may hide the result container or change
            // hover controls; validate the original row/route and queue instead.
            const ids=[...new Set(songLinks(target.row).map(l=>l.id))];
            if(!choice||choice!==fresh||locationKey()!==oldLocation||!target.row.isConnected||
               ids.length!==1||ids[0]!==target.id||current.activeVideo!==s.activeVideo||
               current.activeEntry!==s.activeEntry||current.payload.queueOrder!=='player'||queueKey(current)!==oldQueue||
               current.payload.localActionAt!==s.payload.localActionAt)
              throw Error('Catalog result changed or queue action is unavailable.');
            click(fresh);
            if(!await confirm(()=>{
              const t=snapshot();
              return t.activeVideo===s.activeVideo&&t.activeEntry===s.activeEntry&&t.payload.queueOrder==='player'&&
                t.payload.localActionAt===s.payload.localActionAt&&t.all.filter(r=>!r.autoplay&&r.videoId===target.id).length===before+1;
            }))throw Error('YouTube Music did not confirm the added song.');
            break;
          }
          if(arg===11){
            const identity=s.activeVideo;
            if(!identity||!s.radio||!s.payload.cap.radio||visibleActions().length||
               qa(doc,'ytmusic-menu-popup-renderer ytmusic-menu-navigation-item-renderer').some(e=>e.getClientRects?.().length>0))
              throw Error('Close any open menu and check the current player.');
            click(s.radio);
            let choice=null;
            await confirm(()=>{choice=radioAction(identity);return !!choice;});
            const current=snapshot(),fresh=radioAction(identity);
            if(!choice||!fresh||fresh.item!==choice.item||fresh.link!==choice.link||current.payload.rev!==cmd.rev||
               current.activeVideo!==identity||current.payload.trackSerial!==s.payload.trackSerial||current.payload.localActionAt!==s.payload.localActionAt)
              throw Error('Could not identify a radio action for this song.');
            const oldLocation=locationKey(),oldQueue=s.all.map(r=>r.videoId).join(',');
            click(fresh.link);
            if(!await confirm(()=>{
              const t=snapshot();
              return t.payload.localActionAt===s.payload.localActionAt&&locationKey()!==oldLocation&&
                (new URLSearchParams(doc.location?.search||'')).get('list')===fresh.id&&t.activeVideo===identity&&
                t.all.length>1&&t.all.map(r=>r.videoId).join(',')!==oldQueue;
            }))throw Error('YouTube Music did not confirm the new radio queue. Check the player.');
            break;
          }
          if(arg!==9&&arg!==10)throw Error('Invalid refresh command.');
          const want=arg===9, identity=s.activeVideo;
          if(!s.like||!identity||!s.payload.cap.like)throw Error('Like control unavailable in this player.');
          if(s.payload.liked===want)break; // explicit desired state, not a blind toggle
          const current=snapshot();
          if(current.payload.rev!==cmd.rev||current.activeVideo!==identity||current.like?.button!==s.like.button||
             current.payload.trackSerial!==s.payload.trackSerial||!current.payload.cap.like)
            throw Error('Player changed. Refresh and try again.');
          click(current.like.button);
          if(!await confirm(()=>{
            const t=snapshot();
            return t.activeVideo===identity&&t.payload.trackSerial===s.payload.trackSerial&&t.payload.cap.like&&t.payload.liked===want;
          }))throw Error('The player did not confirm the like change.');
          break;
        }
        case OP.PLAYER: {
          // Low player indices are handled by the worker. High indices
          // represent only visible catalog collection navigation.
          if(arg===28||arg===29){
            const opening=arg===28,tab=opening?s.lyrics.tab:s.lyrics.upNext;
            if(!tab||!visible(tab))throw Error('Player view is unavailable.');
            if(opening&&s.lyrics.open||!opening&&s.lyrics.upNextOpen)break;
            click(tab);
            if(!await confirm(()=>{const view=snapshot().lyrics;return opening?view.open:view.upNextOpen;}))throw Error('Player view change not confirmed.');
            break;
          }
          if(arg<16||arg>=28)throw Error('Invalid library selection.');
          const target=s.catalog[arg-16],link=target?.link;
          if(!link||!visible(link)||libraryURL(link)?.path!==target.id)throw Error('Collection unavailable.');
          const t=snapshot();
          if(t.payload.rev!==cmd.rev||t.catalog[arg-16]?.id!==target.id||t.catalog[arg-16]?.link!==link)
            throw Error('Collection changed. Refresh and try again.');
          click(link);
          if(!await confirm(()=>locationKey()===target.id))throw Error('Collection navigation was not confirmed.');
          catalogFence=null;
          break;
        }
        case OP.PAGE:
          if(!selected||arg>s.lastPage)throw Error('The queue page is no longer available.');
          page=arg;break;
        case OP.PLAYBACK:
          if(arg!==0&&arg!==1)throw Error('Invalid playback command.');
          // On a restored session the site may still be loading the saved
          // track. Let its controller load and play it instead of racing the
          // site's pause/reset of the underlying video element.
          if(resuming&&arg===1){
            if(!video)throw Error('Waiting for the player.');
            if(!video.paused)break;
            if(enabled(buttons.playback)&&!/^pause\b/i.test(aria(buttons.playback))){
              click(buttons.playback);
              // The worker checks the actual media clock before acknowledging
              // Resume. Never click a toggle twice during asynchronous startup.
              break;
            }
          }
          if(video){
            if(arg===1){
              const started=await Promise.race([
                Promise.resolve(video.play()).then(()=>true),wait(2400).then(()=>false)
              ]);
              if(!started||video.paused||video.readyState<3)throw Error('Playback has not started yet.');
            }else video.pause();
          }
          else click(buttons.playback);
          if(!await confirm(()=>video ? video.paused===(arg===0) : (arg===1?/pause/i:/play/i).test(aria(buttons.playback))))
            throw Error('The player did not confirm the playback change.');
          break;
        case OP.PREVIOUS: case OP.NEXT: {
          const before=JSON.stringify([s.payload.track.title,selected?.id,locationKey()]), previous=s.payload.position;
          click(op===OP.NEXT?buttons.next:buttons.previous);
          if(!await confirm(()=>{const t=snapshot();return JSON.stringify([t.payload.track.title,t.selected?.id,locationKey()])!==before ||
            (op===OP.PREVIOUS && previous>3 && t.payload.position<2);})) throw Error('No track change confirmed.');
          break;
        }
        case OP.SEEK:{
          if(!s.payload.cap.seek||arg>100)throw Error('Seeking unavailable.');
          const target=s.timing.duration*(arg/100);
          seekTo(s,target);
          if(!await confirm(()=>{
            const t=snapshot().payload;
            return t.trackSerial===s.payload.trackSerial&&Math.abs(t.position-target)<1.5;
          }))throw Error('Seek was not confirmed.');
          break;}
        case OP.VOLUME:
          if(!video||arg>100)throw Error('Volume unavailable.');
          video.volume=arg/100;if(arg>0)video.muted=false;
          if(!await confirm(()=>Math.abs(video.volume-arg/100)<0.015))throw Error('Volume change not confirmed.');
          break;
        case OP.SHUFFLE: case OP.REPEAT: {
          const b=op===OP.SHUFFLE?buttons.shuffle:buttons.repeat;
          const mode=()=>[aria(b),b?.getAttribute('aria-pressed'),b?.getAttribute('class')].join('|');
          const before=mode(); click(b);
          if(!await confirm(()=>mode()!==before || (op===OP.SHUFFLE && snapshot().payload.rev!==cmd.rev)))throw Error('Mode change not confirmed.');
          break;
        }
        case OP.SELECT: {
          if(arg>=30&&arg<42){
            const index=arg-30,result=s.catalog[index];
            if(!s.payload.catalog[index]?.play||!result?.play||visibleActions().length)
              throw Error('Catalog playback is unavailable. Close any open menu.');
            const current=snapshot(),fresh=current.catalog[index];
            // Only the exact same visible watch link on the current result
            // row may start playback. No URL or video ID comes from the panel.
            if(current.payload.rev!==cmd.rev||fresh?.row!==result.row||fresh?.id!==result.id||
               fresh?.play!==result.play||!visible(fresh.play)||current.payload.localActionAt!==s.payload.localActionAt)
              throw Error('Catalog result changed. Search again.');
            if(s.activeVideo===result.id&&s.payload.playback==='playing')break;
            click(fresh.play);
            if(!await confirm(()=>{
              const t=snapshot();
              return t.activeVideo===result.id&&t.payload.queueSource!=='ad'&&t.payload.playback==='playing'&&
                t.payload.localActionAt===s.payload.localActionAt;
            }))throw Error('Catalog playback was not confirmed. Check YouTube Music on your PC.');
            break;
          }
          if(!selected||!target?.play||target===selected)throw Error('Track cannot be selected.');
          const check=snapshot(),live=check.rows[arg];
          if(check.payload.rev!==cmd.rev||live?.id!==target.id||live.el!==target.el||!live.play)
            throw Error('Queue changed. Tap the track again.');
          click(live.play);
          if(!await confirm(()=>{
            const t=snapshot(),marked=t.selected;
            if(!marked)return false;
            if(!target.videoId)return marked.id===target.id;
            if(t.activeVideo!==target.videoId||marked.videoId!==target.videoId)return false;
            if(target.entryId&&marked.entryId&&!target.autoplay)return target.entryId===marked.entryId;
            return marked.id===target.id||s.all.filter(r=>r.videoId===target.videoId).length===1;
          }))throw Error('YouTube Music did not confirm the selected track. Check the player.');
          break;
        }
        case OP.REMOVE: {
          if(!selected||!target||target===selected||target.autoplay)throw Error('Track cannot be removed.');
          if(visibleActions().length)throw Error('Close the open YouTube Music menu before removing a track.');
          click(target.menu);
          let candidate;
          await confirm(()=>{candidate=removalAction();return !!candidate;});
          const recheck=snapshot();
          if(recheck.payload.rev!==cmd.rev || recheck.selected?.id!==selected.id || recheck.rows[arg]?.id!==target.id ||
             !target.el.isConnected || !enabled(recheck.rows[arg]?.menu))
            throw Error('The queue changed while opening the menu.');
          const item=removalAction();
          if(!candidate||!item||candidate.isSameNode?.(item)===false)
            throw Error('Could not identify a queue removal action. Check the menu on your computer.');
          click(item);
          if(!await confirm(()=>{const t=snapshot();return t.all.length===s.all.length-1&&!t.all.some(r=>r.id===target.id);}))
            throw Error('YouTube Music did not confirm removal.');
          break;
        }
        case OP.PLAY_NEXT:
        case OP.MOVE: {
          const next=op===OP.PLAY_NEXT;
          const a=next?target:rows[Math.floor(arg/32)], b=next?s.all[s.currentIndex+1]:rows[arg%32];
          if(!selected||!a||!b||a.autoplay||b.autoplay||a===selected||b===selected||a===b)throw Error('These rows cannot be reordered.');
          if(a.direct&&b.direct){
            // Compare player IDs in order, including entry IDs when available.
            // The PWA may replace the actual DOM nodes during a reorder.
            const key=r=>JSON.stringify([r.videoId,r.entryId]);
            const expected=s.all.map(key);
            const original=JSON.stringify(expected);
            expected.splice(s.all.indexOf(a),1);
            expected.splice(s.all.indexOf(b),0,key(a));
            if(JSON.stringify(expected)===original)throw Error('These entries have identical player IDs.');
            s.root.dispatchEvent(new CustomEvent('music-deck-move-item',{bubbles:true,
              detail:JSON.stringify({from:a.index,to:b.index,current:selected.index})}));
            if(!await confirm(()=>{
              const t=snapshot();
              return t.currentIndex===s.currentIndex&&t.all.length===expected.length&&
                t.all.every((row,i)=>key(row)===expected[i]);
            }))throw Error('YouTube Music did not confirm the new order. Refresh the queue.');
            if(next)page=0;
            break;
          }
          if(!a.handle||!b.handle)throw Error('These rows cannot be reordered.');
          const ids=s.all.map(r=>r.id), original=ids.join(','), expected=ids.slice();
          const src=expected.indexOf(a.id),dst=expected.indexOf(b.id);expected.splice(src,1);expected.splice(dst,0,a.id);
          a.el.scrollIntoView({block:'nearest'});b.el.scrollIntoView({block:'nearest'});
          const matches=()=>snapshot().all.map(r=>r.id).join(',')===expected.join(',');
          const attempted=drag(a.handle,b.handle);
          const moved=attempted&&await confirm(matches);
          if(!moved){
            const check=snapshot();
            if(check.payload.rev!==cmd.rev || check.all.map(r=>r.id).join(',')!==original)throw Error('Queue changed during the move. Refresh before trying again.');
            if(!htmlDrag(a.handle,b.handle)||!await confirm(matches))throw Error('This YouTube Music layout did not accept remote drag.');
          }
          if(next)page=0;
          break;
        }
        default: throw Error('Unknown command.');
      }
      status='ok';detail='Applied';
    } catch(error){detail=clean(error.message,145)||'Command failed';}
    finally {
      // Rotate even on a failure: the same numeric command must not be replayed.
      if(unpack(token)?.rev===rev)rev=rev===MAX_REV?1:rev+1;
      ack={token,status,detail};busy=false;
    }
    return snapshot().payload;
  }
  return {capture:()=>snapshot().payload,perform,restorePosition,sleepPause,searchCatalog,localAction};
};
