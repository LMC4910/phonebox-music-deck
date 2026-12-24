(() => {
  const {KEY,SHORTCUT,OP,MAX_ROWS,pack}=MusicProtocol;
  const SHORTCUT_ID=SHORTCUT;
  const api=window.phonebox, $=id=>document.getElementById(id);
  let state={}, pending=null, lastNotice='', isError=false, rowsFingerprint='', drag=null, seekEngaged=false;
  const waiting=new Map();
  const imageData=(src,max)=>typeof src==='string'&&src.length<=max&&/^data:image\/webp;base64,[A-Za-z0-9+/]+={0,2}$/.test(src)?src:'';
  const fold=value=>value.normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
  let browseExpanded=false;
  let covers=[],radioRevision=null,catalogOpen=false,searchJob=null,catalogNotice="",catalogFingerprint="",recentOpen=false,recentChoice=null,recentFingerprint="";
  const trackKey=()=>state.trackSerial??JSON.stringify([state.track?.title,state.track?.artist]);
  const slider=op=>op===OP.VOLUME||op===OP.SEEK;
  function controlText(id,text){
    const control=$(id),label=control.querySelector?.('.name')||control;
    if(label.textContent!==text)label.textContent=text;
    if(id==='play'){
      control.dataset.action=text==='Pause'?'pause':text==='Play'?'play':'resume';
      control.title=text;
    }else control.dataset.single=String(text==='Repeat 1');
  }
  function fillRange(input){
    input.parentElement?.style.setProperty('--pos',input.value+'%');
  }
  const appearanceKey='musicDeck.appearance';
  let preferences=MusicAppearance.normalize(null),wakeLock=null,wakeAttempt=0,wakeRequested=false,swipeStart=null;
  try{preferences=MusicAppearance.normalize(JSON.parse(window.localStorage.getItem(appearanceKey)));}catch{}
  function updateAccent(){
    const root=$('deckRoot'),img=$('art');
    let color=MusicAppearance.defaultAccent;
    if(preferences.accent&&!img.hidden&&imageData(img.getAttribute('src'),16100)){
      try{
        const canvas=document.createElement('canvas');canvas.width=canvas.height=24;
        const context=canvas.getContext('2d',{willReadFrequently:true});
        context.drawImage(img,0,0,24,24);color=MusicAppearance.accent(context.getImageData(0,0,24,24).data);
      }catch{}
    }
    root.style?.setProperty('--accent',color);
  }
  async function updateWake(){
    const wanted=preferences.layout==='artwork'&&preferences.awake&&document.visibilityState!=='hidden';
    if(!wanted){
      wakeRequested=false;wakeAttempt++;
      if(wakeLock){const old=wakeLock;wakeLock=null;await old.release?.().catch(()=>{});}
      return;
    }
    if(wakeLock||wakeRequested)return;
    wakeRequested=true;const attempt=++wakeAttempt;
    try{
      if(!window.navigator?.wakeLock)throw Error('Unavailable');
      const lock=await window.navigator.wakeLock.request('screen');
      if(attempt!==wakeAttempt){await lock.release();return;}
      wakeLock=lock;lock.addEventListener?.('release',()=>{if(wakeLock===lock){wakeLock=null;wakeRequested=false;}});
      $('appearanceStatus').textContent='Screen wake lock active while artwork is visible.';
    }catch{if(attempt===wakeAttempt)$('appearanceStatus').textContent='This panel cannot keep the display awake automatically.';}
  }
  function applyAppearance(){
    const root=$('deckRoot');root.dataset.layout=preferences.layout;root.dataset.hide=preferences.hidden.join(' ');root.dataset.swipe=String(preferences.swipe);
    updateAccent();void updateWake();
  }
  function populateAppearance(){
    $('layoutSelect').value=preferences.layout;
    for(const id of MusicAppearance.controls)$('show-'+id).checked=!preferences.hidden.includes(id);
    $('swipeOpt').checked=preferences.swipe;$('accentOpt').checked=preferences.accent;$('awakeOpt').checked=preferences.awake;
  }
  function saveAppearance(){
    preferences=MusicAppearance.normalize({layout:$('layoutSelect').value,
      hidden:MusicAppearance.controls.filter(id=>!$('show-'+id).checked),swipe:$('swipeOpt').checked,
      accent:$('accentOpt').checked,awake:$('awakeOpt').checked});
    try{window.localStorage.setItem(appearanceKey,JSON.stringify(preferences));$('appearanceStatus').textContent='Saved for this panel.';}
    catch{$('appearanceStatus').textContent='This panel stores preferences only while the widget is open.';}
    applyAppearance();
  }
  $('appearance').onclick=()=>{populateAppearance();$('appearanceDialog').showModal();};
  $('appearanceClose').onclick=()=>$('appearanceDialog').close();
  $('appearanceReset').onclick=()=>{preferences=MusicAppearance.normalize(null);populateAppearance();saveAppearance();};
  $('appearanceForm').onsubmit=event=>{event.preventDefault();saveAppearance();};
  $('art').addEventListener?.('load',updateAccent);
  const gestureArt=$('gestureArt');
  gestureArt.addEventListener?.('pointerdown',event=>{
    if(!preferences.swipe||event.isPrimary===false||event.pointerType!=='touch')return;
    swipeStart={id:event.pointerId,x:event.clientX,y:event.clientY,at:Date.now(),rev:state.rev,track:trackKey()};
  });
  gestureArt.addEventListener?.('pointercancel',()=>{swipeStart=null;});
  gestureArt.addEventListener?.('pointerup',event=>{
    const start=swipeStart;swipeStart=null;
    if(!start||start.id!==event.pointerId||start.rev!==state.rev||start.track!==trackKey()||pending||searchJob||!available())return;
    const direction=MusicAppearance.gesture(event.clientX-start.x,event.clientY-start.y,Date.now()-start.at);
    if(direction==='next'&&state.cap?.next)issue(OP.NEXT);
    if(direction==='previous'&&state.cap?.previous)issue(OP.PREVIOUS);
  });
  // A failed shortcut may never reach the computer. Keep only fixed categories
  // and command IDs here, even if WebView storage isn't available.
  const errorKey='musicDeck.playbackErrors';
  let failures=[];
  try{
    const saved=JSON.parse(window.localStorage.getItem(errorKey));
    if(Array.isArray(saved))failures=saved.slice(-100).filter(e=>Number.isSafeInteger(e?.time)&&e.time>0&&e.time<8640000000000000);
  }catch{}
  $('errorHistory').onclick=()=>{
    $('errorText').textContent=failures.length?failures.slice().reverse().map(e=>
      new Date(e.time).toISOString()+' · '+e.command+' · '+e.elapsedMs+' ms\n'+e.reason+' · '+(e.traceId||'revision '+e.revision)
    ).join('\n\n'):'No recent command failures on this phone.';
    $('errorDialog').showModal();
  };
  $('closeHistory').onclick=()=>$('errorDialog').close();
  $('clearHistory').onclick=()=>{
    failures=[];try{window.localStorage.removeItem(errorKey);}catch{}
    $('errorDialog').close();
  };
  function failed(text,reason){
    if(pending){
      const {rev,op,arg}=MusicProtocol.unpack(pending.token);
      const command=op===OP.PLAYBACK?(arg?'play':'pause'):Object.keys(OP).find(k=>OP[k]===op)?.toLowerCase();
      const now=Date.now();
      const sent=state.ack?.token===pending.token?state.ack.sent:null;
      failures.push({time:now,command,revision:rev,reason,elapsedMs:Math.max(0,now-pending.start),
        traceId:Number.isSafeInteger(sent)?rev+'-'+sent:undefined});
      failures=failures.slice(-100);
      try{window.localStorage.setItem(errorKey,JSON.stringify(failures));}catch{}
    }
    pending=null;waiting.clear();message(text,true);
  }
  const button=(cls,txt,name,fn,disabled=false)=>{
    const b=document.createElement('button');b.type='button';b.className=cls;b.textContent=txt;
    b.setAttribute('aria-label',name);b.disabled=disabled;b.addEventListener('click',fn);return b;
  };
  // PhoneBox can replay the same cached push. Only a new observation can
  // extend playback, even if the desktop clock is ahead of the phone.
  let receivedAt=0,latestObservation=0,clockOffset=0;
  const moving=()=>state.playback==='playing'||state.playback==='buffering';
  function fresh(){
    const now=Date.now(),ttl=moving()?7000:35000;
    return state.schema===2 && Number.isFinite(state.observedAt)
      && now-state.observedAt-clockOffset<ttl && now-receivedAt<ttl && state.observedAt<=now+120000;
  }
  const available=()=>fresh()&&state.state!=='offline'&&state.rev>0;
  const standby=()=>!fresh()||state.state==='offline'||state.state==='waiting';
  const canStart=()=>typeof api?.run==='function'&&(!fresh()||state.canWake===true);
  const retryStart=()=>canStart()&&fresh()&&state.playback==='buffering'&&
    ((!state.duration&&!state.position)||
     (state.ack?.status==='error'&&MusicProtocol.unpack(state.ack.token)?.op===OP.RESUME));
  function message(text,error=false){lastNotice=text;isError=error;$('status').textContent=text;$('status').className=error?'error':'';}
  function issue(op,arg=0) {
    if(searchJob)return;
    const wake=op===OP.RESUME;
    if(wake&&fresh()&&state.state==='starting'&&Date.now()-state.observedAt<15000)return;
    if((wake?!canStart():!available())||typeof api?.run!=='function')return;
    // Each acknowledgement rotates the revision. Serialize sends but let users
    // adjust other controls. Never rebase a queue operation onto another snapshot.
    if(pending){
      if(wake||(op===OP.REFRESH&&arg>0)||pending.op===OP.RESUME||[OP.PLAYER,OP.SELECT,OP.REMOVE,OP.MOVE,OP.PAGE,OP.PLAY_NEXT].includes(op))return;
      if(slider(op)&&pending.op===op&&pending.arg===arg)waiting.delete(op);
      else if(slider(op)||pending.op!==op)waiting.set(op,{arg,track:trackKey(),until:Date.now()+4000});
      paint();return;
    }
    const replay=op===OP.PLAYER&&arg>=30&&arg<=41;
    const token=pack(wake?MusicProtocol.version():replay?state.recentRev:state.rev,op,arg);
    if(token===null)return;
    pending={token,op,arg,start:Date.now(),until:Date.now()+(wake||replay?16500:9000)};
    message(wake?'Starting YouTube Music…':'Sending to your PC…');
    try{
      Promise.resolve(api.run(SHORTCUT_ID,token)).then(result=>{
        if(result===false && pending?.token===token){failed('PhoneBox refused the shortcut. Check its ID and numeric range.','shortcut_refused');paint();}
      },()=>{if(pending?.token===token){failed('PhoneBox could not run the shortcut.','shortcut_failed');paint();}});
    }catch{failed('PhoneBox could not run the shortcut.','shortcut_failed');}
    paint();
  }
  function stopSearch(notice,cancel=false){
    const job=searchJob;searchJob=null;catalogNotice=notice;
    if(cancel&&job?.tag&&available())try{Promise.resolve(api.run(SHORTCUT_ID,MusicSearchWire.cancel(job.tag))).catch(()=>{});}catch{}
  }
  function sendSearch(token){
    const job=searchJob;
    if(!job||!Number.isSafeInteger(token))return stopSearch('Search could not be sent.');
    job.sentAt=Date.now();
    const serial=++job.serial;
    try{
      Promise.resolve(api.run(SHORTCUT_ID,token)).then(ok=>{
        if(ok===false&&searchJob===job&&job.serial===serial){stopSearch('PhoneBox refused the search.',true);paint();}
      },()=>{if(searchJob===job&&job.serial===serial){stopSearch('Search connection failed.',true);paint();}});
    }catch{stopSearch('Search connection failed.',true);}
  }
  function consumeSearch(){
    const job=searchJob,ack=state.searchTransfer;
    if(!job)return;
    if(!available())return stopSearch('Player disconnected. Search was not retried.');
    if(!ack)return;
    if(!job.tag&&ack.status==='ready'&&ack.client===job.client&&ack.tag!==job.previousTag){
      const frames=MusicSearchWire.frames(job.query,ack.tag);
      if(!frames)return stopSearch('Invalid search transfer.');
      job.tag=ack.tag;job.frames=frames;job.query=null;job.index=0;job.until=Date.now()+MusicSearchWire.LEASE;
      sendSearch(job.frames[0]);return;
    }
    if(ack.tag!==job.tag)return;
    if(ack.status==='received'&&ack.seq===job.index&&job.index<job.frames.length-1){
      job.index++;sendSearch(job.frames[job.index]);return;
    }
    if(ack.status==='complete'&&job.index===job.frames.length-1)return stopSearch('Results loaded. Play now may replace the queue.');
    if(ack.status==='cancelled'||ack.status==='error')stopSearch('Search was not confirmed. Check the player on your computer.');
  }
  function decorateCatalogAction(control,action,description,template){
    control.dataset.action=action;control.title=description;
    const icon=$(template)?.content;
    if(icon){
      const text=document.createElement('span');text.textContent=control.textContent;control.textContent='';
      control.append(icon.cloneNode(true),text);
    }
  }
  function paintCatalog(){
    const can=available()&&state.cap?.catalogSearch===true;
    let results=available()&&Array.isArray(state.catalog)?state.catalog.slice(0,12):[];
    if(results.some(r=>typeof r?.title!=='string'||!r.title))results=[];
    const library=['libraryHome','libraryLiked','libraryPlaylists','libraryAlbums'];
    const libraryAvailable=available()&&library.some(id=>state.cap?.[id]===true);
    const visible=can||libraryAvailable||results.length>0||catalogOpen&&available();
    $('catalogToggle').hidden=!visible;
    $('catalogToggle').textContent='Catalog';
    $('catalogToggle').disabled=!!pending||!!searchJob;
    $('catalogToggle').setAttribute('aria-pressed',String(catalogOpen));
    const open=catalogOpen&&available();
    $('catalogForm').hidden=!open||!can&&!searchJob;
    $('libraryNav').hidden=!open||!libraryAvailable;
    for(const id of library){$(id).hidden=state.cap?.[id]!==true;$(id).disabled=!!pending||!!searchJob||!available();}
    $('catalogResults').hidden=!open;
    $('catalogMessage').hidden=!open;
    $('catalogMessage').textContent=searchJob?'Sending search to your computer…':catalogNotice||(results.length?'Play now may replace the queue.':'Search the catalog, not just the loaded queue.');
    $('catalogSubmit').disabled=!can||!!pending||!!searchJob;
    $('catalogQuery').disabled=!!searchJob;
    $('catalogCancel').hidden=!searchJob;
    $('items').hidden=open;
    if(!open)return;
    $('qTitle').textContent='Catalog';$('qCaption').textContent=results.length?results.length+' loaded '+(results.length===1?'result':'results'):'Search YouTube Music';
    $('pager').hidden=true;$('filter').hidden=true;$('qHint').hidden=true;
    const rows=searchJob?[]:results;
    const key=JSON.stringify([state.rev,rows,!!pending,!!searchJob]);
    if(key===catalogFingerprint)return;
    catalogFingerprint=key;
    $('catalogResults').replaceChildren(...rows.map((row,index)=>{
      const line=document.createElement('li'),label=document.createElement('span'),artist=document.createElement('span');
      const title=document.createElement('span');title.className='catalog-title';title.textContent=row.title;
      label.className='label';label.append(title);
      artist.className='subtitle';artist.textContent=typeof row.artist==='string'?row.artist:'';
      const collection=row.kind==='playlist'||row.kind==='album';
      label.append(artist);
      if(!collection&&!row.add){
        const hint=document.createElement('span');hint.className='catalog-hint';
        hint.textContent=row.addUnavailable==='queue'?'Queue not verified. Start a track and open Up next on your PC.':
          row.addUnavailable==='menu'?'Queue menu unavailable in this result.':'Add to queue unavailable.';
        label.append(hint);
      }
      const add=button('catalog-add',collection?'Open':'Add',collection?'Open '+row.title:'Add '+row.title+' to queue',()=>{
        if(state.rev===JSON.parse(key)[0]&&!searchJob)issue(collection?OP.PLAYER:OP.REFRESH,16+index);
      },!!pending||(collection?!row.open:!row.add));
      if(!collection)decorateCatalogAction(add,'add','Add to queue','catalogAddIcon');
      line.append(label,add);
      if(!collection){
        const play=button('catalog-add','Play','Play '+row.title+' now (may replace queue)',()=>{
          if(state.rev===JSON.parse(key)[0]&&!searchJob)issue(OP.SELECT,30+index);
        },!!pending||row.play!==true);
        decorateCatalogAction(play,'play','Play now (may replace queue)','catalogPlayIcon');
        line.append(play);
      }
      return line;
    }));
  }
  function paintRecent(){
    const can=available()&&state.cap?.recent===true&&Number.isInteger(state.recentRev);
    $('recentToggle').hidden=!can;$('recentToggle').disabled=!!pending||!!searchJob;
    $('recentToggle').textContent='Recent';
    $('recentToggle').setAttribute('aria-pressed',String(recentOpen&&can));
    const open=recentOpen&&can;
    $('recentResults').hidden=!open;
    if(!open)return;
    $('items').hidden=true;$('catalogForm').hidden=true;$('catalogResults').hidden=true;$('libraryNav').hidden=true;$('catalogMessage').hidden=true;
    $('qTitle').textContent='Recent';$('qCaption').textContent='This Chrome session only';
    $('pager').hidden=true;$('filter').hidden=true;$('qHint').hidden=true;
    let rows=Array.isArray(state.recentTracks)?state.recentTracks.slice(0,12):[];
    if(rows.some(r=>typeof r?.title!=='string'||!r.title))rows=[];
    if(!rows.length)$('qCaption').textContent='No recent songs in this session yet.';
    const rev=state.recentRev,key=JSON.stringify([rev,rows,!!pending]);
    if(key===recentFingerprint)return;recentFingerprint=key;
    $('recentResults').replaceChildren(...rows.map((row,index)=>{
      const li=document.createElement('li'),label=document.createElement('span'),artist=document.createElement('span');
      const title=document.createElement('span');title.className='catalog-title';title.textContent=row.title;label.className='label';label.append(title);artist.className='subtitle';artist.textContent=row.artist||'';
      label.append(artist);li.append(label,button('catalog-add','Replay','Replay '+row.title,()=>{
        if(available()&&!pending&&state.cap?.recent===true&&state.recentRev===rev){
          recentChoice={rev,index};$('recentWarning').textContent='Open '+row.title+' in the current desktop player? This may replace the current queue.';
          $('recentDialog').showModal();
        }
      },!!pending));return li;
    }));
  }
  function update(map){
    const oldPage=state.queuePage,oldOffset=state.queueOffset;
    const data=map?.[KEY],next=data?.data??data??{};
    // A partial push or a transient empty map isn't a player close. Never
    // renew the last observation from it. Explicit offline still wins.
    if(next.schema!==2||!Number.isFinite(next.observedAt))return;
    const now=Date.now();
    if(next.observedAt<latestObservation&&now-receivedAt<35000)return;
    if(next.observedAt!==latestObservation){
      // Learn clock skew only from successive live samples. A replay never
      // extends the phone's own seven-second deadline.
      const age=now-next.observedAt;
      if(!latestObservation||now-receivedAt>=35000)clockOffset=0;
      else if(age<35000&&Math.abs(age-(receivedAt-latestObservation))<2500)
        clockOffset=Math.max(0,Math.min(age,receivedAt-latestObservation));
      receivedAt=now;latestObservation=next.observedAt;
    }
    const wasStarting=state.state==='starting',previousTrack=trackKey();
    state=next;consumeSearch();
    if(recentChoice&&(!available()||state.recentRev!==recentChoice.rev||state.cap?.recent!==true)){recentChoice=null;$('recentDialog').close?.();}
    if(radioRevision!==null&&(!available()||radioRevision!==state.rev)){
      radioRevision=null;$('radioDialog').close?.();
    }
    if(trackKey()!==previousTrack||state.clockSource==='pending'){
      seekEngaged=false;
      waiting.delete(OP.SEEK);
      if(pending?.op===OP.SEEK){pending=null;waiting.clear();}
    }
    if(!pending&&isError&&fresh()&&state.playback==='playing'&&
      (wasStarting||/resume|playback|press play/i.test(lastNotice)))message('');
    if(state.queuePage!==oldPage||state.queueOffset!==oldOffset){
      $('items').scrollTop=0;$('search').value='';
    }
    if(pending&&pending.op!==OP.RESUME&&!(pending.op===OP.PLAYER&&pending.arg>=30&&pending.arg<=41)&&!available())failed('Player disconnected. Try again after reconnecting.','player_disconnected');
    if(pending&&state.ack?.token===pending.token){
      const {status,detail}=state.ack;
      if(status!=='ok')failed(detail||'The PC did not apply the change.','command_rejected');
      else{
        pending=null;message('Updated on PC.');
        for(const [op,item] of waiting){
          waiting.delete(op);
          if(item.until<Date.now() || (op!==OP.VOLUME&&item.track!==trackKey()))continue;
          issue(op,item.arg);break;
        }
      }
    }
    paint();
  }
  function clearDrag() {
    drag?.over?.el?.classList.remove('over');drag=null;
  }
  function rowsPaint(rows, blocked, mode,query){
    // Late cover downloads must not interrupt a drag or a removal confirmation.
    const sig=JSON.stringify([rows.map(({art,...row})=>row),blocked,mode,state.rev,query,state.queueOffset,state.queueTotal]);
    const refreshArt=()=>{
      for(const [index,img] of covers){
        const row=rows[index];
        const src=(row.current&&imageData(state.art,16100))||imageData(row.art,1400);
        if(src&&img.getAttribute('src')!==src)img.src=src;
        if(!src&&img.hasAttribute('src'))img.removeAttribute('src');
        img.hidden=!src;
      }
    };
    if(rowsFingerprint===sig){refreshArt();return;}
    rowsFingerprint=sig;clearDrag();
    covers=[];
    const list=$('items'),scroll=list.scrollTop,active=document.activeElement?.dataset?.focus;
    const displayed=state.rev;
    const rowCommand=(op,arg)=>{
      if(displayed!==state.rev||sig!==rowsFingerprint||!available())return;
      issue(op,arg);
    };
    list.replaceChildren(...rows.map((row,index)=>{
      if(query&&!fold(row.title+' '+(row.artist||'')).includes(query))return null;
      const li=document.createElement('li');li.dataset.index=index;
      if(row.current){li.className='current';li.setAttribute('aria-current','true');}
      const canMove=row.move && mode==='up-next' && !row.current&&!row.autoplay;
      if(canMove&&!query){
        const h=button('handle','⋮⋮','Drag '+row.title,()=>{},blocked);li.append(h);
        h.addEventListener('pointerdown',event=>{
          if(blocked || !event.isPrimary || event.button!==0)return;
          drag={index,over:null};h.setPointerCapture(event.pointerId);event.preventDefault();
        });
        h.addEventListener('pointermove',event=>{
          if(drag?.index!==index)return;
          drag.over?.el.classList.remove('over');
          const el=document.elementFromPoint(event.clientX,event.clientY)?.closest('li[data-index]');
          const to=Number(el?.dataset.index);
          drag.over=el && to!==index && rows[to]?.move && !rows[to]?.current ? {el,to}:null;
          drag.over?.el.classList.add('over');
        });
        h.addEventListener('pointerup',()=>{const to=drag?.over?.to;clearDrag();if(Number.isInteger(to))rowCommand(OP.MOVE,index*32+to);});
        h.addEventListener('pointercancel',clearDrag);
        h.addEventListener('lostpointercapture',clearDrag);
      }else{
        const marker=document.createElement('span');marker.className='current-mark';
        const bars=row.current&&$('currentIcon').content;
        if(bars)marker.append(bars.cloneNode(true));
        else marker.textContent=row.current?'♪':String(index+1);
        li.append(marker);
      }
      const b=button('label',row.title,'Play '+row.title,()=>rowCommand(OP.SELECT,index),blocked||!row.play);
      b.dataset.focus='play-'+index;
      const img=document.createElement('img');img.alt='';img.className='thumb';img.hidden=true;
      img.onerror=()=>{img.hidden=true;};b.append(img);covers.push([index,img]);
      if(row.current){
        const tag=document.createElement('span');tag.className='now-tag';tag.textContent='Current';
        if(Number.isInteger(state.queueOffset)&&state.queueTotal>state.queueOffset)
          tag.textContent+=' · '+(state.queueOffset+1)+' of '+state.queueTotal;
        b.append(tag);b.setAttribute('aria-label',tag.textContent+' · '+row.title);
      }
      if(row.artist||row.autoplay){
        const a=document.createElement('span');a.className='subtitle';
        a.textContent=[row.autoplay?'Autoplay':'',row.artist].filter(Boolean).join(' · ');
        if(row.autoplay&&!row.current)b.setAttribute('aria-label','Autoplay · '+row.title);
        b.append(a);
      }
      li.append(b);
      const actions=document.createElement('span');actions.className='actions';
      if(canMove&&(state.queuePage>0||index>1&&rows[1]?.move)){
        const next=button('rowbutton play-next','Play next','Play '+row.title+' next',()=>
          state.queuePage>0?rowCommand(OP.PLAY_NEXT,index):rowCommand(OP.MOVE,index*32+1),blocked);
        next.title='Play next';
        const icon=$('nextIcon').content;
        if(icon)next.append(icon.cloneNode(true));
        actions.append(next);
      }
      const removable=row.remove&&mode==='up-next'&&!row.current&&!row.autoplay;
      if((canMove&&!query)||removable){
        const toggle=button('rowbutton more','•••','Options for '+row.title,()=>{
          const open=actions.dataset.open!=='yes';
          actions.dataset.open=open?'yes':'no';
          toggle.setAttribute('aria-expanded',String(open));
        },blocked);
        toggle.setAttribute('aria-expanded','false');actions.append(toggle);
      }
      if(canMove&&!query) for(const [arrow,offset] of [['↑',-1],['↓',1]]){
        const to=index+offset;
        actions.append(button('rowbutton',arrow,'Move '+row.title+(offset===-1?' up':' down'),
          ()=>rowCommand(OP.MOVE,index*32+to),blocked||!rows[to]?.move||rows[to]?.current));
      }
      if(removable)actions.append(button('rowbutton remove','Remove','Remove '+row.title,e=>{
        // First tap arms a specific row; second tap confirms.
        const b=e.currentTarget;
        if(b.dataset.confirm==='yes'){rowCommand(OP.REMOVE,index);return;}
        b.dataset.confirm='yes';b.textContent='Yes?';b.setAttribute('aria-label','Confirm removal of '+row.title);
        setTimeout(()=>{b.dataset.confirm='';b.textContent='Remove';b.setAttribute('aria-label','Remove '+row.title);},2800);
      },blocked));
      li.append(actions);return li;
    }).filter(Boolean));
    refreshArt();
    $('matches').textContent=query?(covers.length?covers.length+' of '+rows.length+' loaded':'No matching tracks'):'';
    $('matches').hidden=!query;
    list.scrollTop=scroll;
    if(active) Array.from(list.querySelectorAll('[data-focus]')).find(b=>b.dataset.focus===active&&!b.disabled)?.focus({preventScroll:true});
  }
  const sec=s=>Math.max(0,Math.floor(Number(s)||0));
  const clock=s=>Math.floor(sec(s)/60)+':'+String(sec(s)%60).padStart(2,'0');
  function progress(valid){
    const duration=valid?Number(state.duration)||0:0;
    // Interpolate only from the latest position received for this song.
    // A replay cannot advance the anchor or add the preceding track's time.
    const elapsed=valid&&state.playback==='playing'&&state.clockSource!=='pending'?
      Math.max(0,(Date.now()-receivedAt)/1000)*(state.playbackRate||1):0;
    const played=valid?Math.max(0,Number(state.position)||0)+elapsed:0;
    const position=duration?Math.min(duration,played):played;
    if(!seekEngaged&&pending?.op!==OP.SEEK&&!waiting.has(OP.SEEK))$('seek').value=String(duration?Math.round(position/duration*100):0);
    const at=seekEngaged?clock(duration*Number($('seek').value)/100):clock(position);
    fillRange($('seek'));
    $('seek').setAttribute('aria-valuetext',at+' of '+clock(duration));
    if($('at').textContent!==at)$('at').textContent=at;
  }
  function paintSleep(){
    const panel=$('sleepTimer');
    if(!panel)return;
    const can=available()&&state.cap?.sleepTimer===true;
    panel.hidden=!can;
    const seconds=can&&Number.isFinite(state.sleepDeadline)?Math.max(0,Math.ceil((state.sleepDeadline-state.observedAt-Math.max(0,Date.now()-receivedAt))/1000)):0;
    $('sleepRemaining').textContent=seconds>0?clock(seconds):'';
    $('optionsCountdown').textContent=seconds>0?clock(seconds):'';
    $('optionsCountdown').hidden=seconds===0;
    $('browseTimer').textContent=seconds>0?clock(seconds):'';
    $('browseTimer').hidden=seconds===0;
    $('trackOptions').setAttribute('aria-label',seconds>0?'More playback options, sleep timer '+clock(seconds):'More playback options');
    $('sleepCancel').hidden=seconds===0;
    $('sleepSet').disabled=!can||!!pending;
    $('sleepCancel').disabled=!can||!!pending;
    $('sleepPreset').disabled=!can||!!pending;
  }
  function paintNavigation(){
    const queue=$('queueToggle'),catalog=$('catalogToggle'),recent=$('recentToggle');
    const catalogShown=!catalog.hidden&&catalogOpen&&available();
    const recentShown=!recent.hidden&&recentOpen&&available();
    $('queueNav').hidden=catalog.hidden&&recent.hidden;
    queue.disabled=!!searchJob||!!pending;
    queue.setAttribute('aria-pressed',String(!catalogShown&&!recentShown));
    const root=$('deckRoot'),view=catalogShown?'catalog':recentShown?'recent':'queue';
    if(root.dataset.view!==view)browseExpanded=false;
    root.dataset.view=view;
    root.dataset.browseExpanded=String(browseExpanded);
    const expand=$('browseExpand');expand.hidden=view==='queue';
    expand.setAttribute('aria-expanded',String(browseExpanded));
    expand.setAttribute('aria-label',browseExpanded?'Collapse playback controls':'Expand playback controls');
    $('browseExpandLabel').textContent=browseExpanded?'Less':'Controls';
    if(view==='queue')$('items').hidden=false;
  }
  let wasFresh=false;
  function paint(){
    if(searchJob&&(!available()||Date.now()>=searchJob.until||Date.now()-searchJob.sentAt>=6500))
      stopSearch('Search timed out or player disconnected. Try again when connected.',true);
    wasFresh=fresh();
    const valid=fresh()&&state.state!=='offline', cap=state.cap??{}, live=available(), mode=valid?state.state:'offline';
    if(!valid){seekEngaged=false;volumeEngaged=false;}
    if(pending?.op===OP.PLAYER&&pending.arg>=30&&pending.arg<=41){
      if(Date.now()>pending.until)failed('Recent song playback was not confirmed. Check the desktop player.','reply_timeout');
      else message('Opening recent song…');
    }else if(pending&&pending.op===OP.RESUME){
      if(Date.now()>pending.until)failed('Unable to resume. Check Chrome, the profile and background start in Music Deck options.','resume_timeout');
      else if(mode==='starting'&&state.notice)message(state.notice);
    }else if(pending&&(!live||Date.now()>pending.until))failed('No reply from the PC. Check the shortcut and bridge, then retry.','reply_timeout');
    const starting=pending?.op===OP.RESUME||mode==='starting'&&Date.now()-state.observedAt<15000;
    const blocked=!live||!!pending||!!searchJob;
    const title=valid?state.track?.title:'';
    $('title').textContent=title||(starting?'Starting YouTube Music':mode==='multiple-sources'?'Choose a player':canStart()?'Ready to play':'Waiting for YouTube Music');
    $('artist').textContent=valid?(state.track?.artist||''):'';
    $('album').textContent=valid?(state.track?.album||''):'';
    const art=valid?imageData(state.art,16100):'';
    $('source').textContent=valid&&state.provider?state.provider:'Music Deck';
    $('connection').textContent=!valid?'Offline':state.transport==='stream'?'Live':'Connected';
    $('connection').dataset.live=String(valid);
    if($('art').getAttribute('src')!==art){if(art)$('art').src=art;else if($('art').hasAttribute('src'))$('art').removeAttribute('src');if(!art)updateAccent();}
    $('art').hidden=!art;
    $('badge').textContent=mode==='offline'?'Offline':mode==='multiple-sources'?'Multiple players':state.playback==='buffering'?'Buffering':state.playback==='playing'?'Playing':state.playback==='paused'?'Paused':'Connected';
    let playText=valid&&moving()?'Pause':'Play';
    const controls={play:'play',prev:'previous',next:'next',shuffle:'shuffle',repeat:'repeat',seek:'seek',volume:'volume',refresh:'refresh'};
    const operations={play:OP.PLAYBACK,prev:OP.PREVIOUS,next:OP.NEXT,shuffle:OP.SHUFFLE,repeat:OP.REPEAT,refresh:OP.REFRESH,volume:OP.VOLUME,seek:OP.SEEK};
    for(const id in controls){
      const op=operations[id], busy=pending?.op===op||waiting.has(op);
      $(id).disabled=!live||!cap[controls[id]]||!!searchJob||(busy&&!slider(op));
      $(id).setAttribute('aria-busy',busy?'true':'false');
      if(['shuffle','repeat','prev','next'].includes(id))$(id).hidden=state.provider==='YouTube'&&!cap[controls[id]];
    }
    if(retryStart()){
      playText='Retry playback';
      $('play').disabled=!!pending;
    }
    if(starting||(standby()&&canStart())||mode==='starting'){
      $('badge').textContent=starting?'Connecting':'Standby';
      playText=starting?'Starting…':'Resume music';
      $('play').disabled=!!starting||!canStart();
      $('play').setAttribute('aria-busy',starting?'true':'false');
    }
    controlText('play',playText);
    const choices=mode==='multiple-sources'&&Array.isArray(state.players)?state.players.slice(0,16):[];
    const selector=$('players'), choiceKey=JSON.stringify([choices,state.rev,blocked]);
    if(selector.dataset.key!==choiceKey){
      selector.dataset.key=choiceKey;
      selector.replaceChildren(...choices.map((name,i)=>button('control',name,'Control '+name,()=>issue(OP.PLAYER,i),blocked)));
    }
    selector.hidden=!choices.length;
    $('shuffle').setAttribute('aria-pressed',valid&&state.shuffleOn===true?'true':'false');
    $('repeat').title=valid?(state.repeatMode||'Cycle repeat mode'):'';
    const repeat=valid?state.repeatMode||'':'';
    controlText('repeat',/repeat one|repeat song/i.test(repeat)?'Repeat 1':/repeat all/i.test(repeat)?'Repeat all':'Repeat');
    $('repeat').setAttribute('aria-pressed',String(/repeat (one|song|all)/i.test(repeat)));
    const like=$('likeTrack');
    like.hidden=!live||cap.like!==true;
    like.disabled=blocked||like.hidden;
    like.textContent=state.liked===true?'Unlike song':'Like song';
    like.setAttribute('aria-pressed',String(live&&state.liked===true));
    const lyrics=$('lyricsTrack');
    lyrics.hidden=!live||cap.lyrics!==true;lyrics.disabled=blocked||lyrics.hidden||state.lyricsOpen===true&&cap.upNext!==true;
    lyrics.textContent=state.lyricsOpen===true?'Up next':'Lyrics';
    lyrics.setAttribute('aria-pressed',String(live&&state.lyricsOpen===true));
    $('lyricLine').hidden=!live||state.lyricsOpen!==true||cap.lyrics!==true;
    $('lyricLine').textContent=live&&state.lyricsOpen===true&&typeof state.lyricLine==='string'&&state.lyricLine?state.lyricLine:'No synchronized line available.';
    const switcher=$('switchProvider');switcher.hidden=!live||cap.switchProvider!==true;switcher.disabled=blocked||switcher.hidden;
    const radio=$('radioTrack');
    radio.hidden=!live||cap.radio!==true;radio.disabled=blocked||radio.hidden;
    if(radioRevision!==null&&(!live||cap.radio!==true||radioRevision!==state.rev)){
      radioRevision=null;$('radioDialog').close?.();
    }
    paintSleep();
    const options=$('trackOptions');options.hidden=radio.hidden&&switcher.hidden&&$('sleepTimer').hidden;options.disabled=blocked;
    if(options.hidden&&$('optionsDialog').open)$('optionsDialog').close?.();
    progress(valid);
    $('duration').textContent=clock(valid?state.duration:0);
    if(!volumeEngaged&&pending?.op!==OP.VOLUME&&!waiting.has(OP.VOLUME))$('volume').value=String(valid?Number(state.volume)||0:0);
    fillRange($('volume'));
    const rows=mode==='ready'&&Array.isArray(state.rows)?state.rows.slice(0,MAX_ROWS):[];
    if(rows.some(r=>!r||typeof r.title!=='string'))rows.length=0;
    const editable=state.queueMode==='up-next'&&rows[0]?.current&&rows.filter(r=>r.current).length===1;
    $('qTitle').textContent=!editable&&rows.length?'Loaded queue':'Up next';
    const page=state.queuePage,first=state.queueOffset+page*(MAX_ROWS-1)+2;
    const paged=editable&&Number.isInteger(page)&&state.queueTotal-state.queueOffset>MAX_ROWS;
    $('pager').hidden=!paged;
    $('earlier').disabled=!paged||blocked||page===0;
    $('later').disabled=!paged||blocked||first+rows.length-2>=state.queueTotal||page>=1023;
    $('search').placeholder=paged?'Search this page':'Find a song or artist';
    if(!rows.length&&mode!=='starting')$('search').value='';
    const query=rows.length?fold($('search').value.trim()):'';
    $('filter').hidden=!rows.length;
    $('qHint').hidden=!rows.length||!!query;
    $('qHint').dataset.editable=editable&&rows.some(r=>r.move)&&!rows.some(r=>r.autoplay)?'yes':'no';
    $('qHint').textContent=!editable?'Current row unknown. Move and remove are disabled.':
      rows.some(r=>r.autoplay)?'YouTube Music chooses the autoplay order.':
        rows.some(r=>r.move)?'Drag to reorder. Tap ••• for more options.':'Reordering is unavailable in this player layout.';
    const captions={
      offline:canStart()?'Resume opens YouTube Music on your computer.':'Open YouTube Music on your computer.',
      starting:'Waiting for the player…',
      'multiple-sources':choices.length?'Select the player to control. Other players will keep playing.':'Close extra YouTube Music tabs.',
      waiting:canStart()?'Resume uses the current YouTube Music session.':'Play a track in the YouTube Music PWA.',
      'queue-unavailable':state.provider==='YouTube'?'YouTube video playback; queue controls unavailable.':'Open Up next in the PWA. If it is open already, this layout may not be supported.'
    };
    const loadedCount=rows.length+' loaded '+(rows.length===1?'track':'tracks');
    $('qCaption').textContent=(valid&&state.notice)||captions[mode]||loadedCount+(state.partial?' · more may load on PC':'');
    if(paged)$('qCaption').textContent='Tracks '+first+'–'+(first+rows.length-2)+' of '+state.queueTotal;
    if(editable&&rows.length<MAX_ROWS){
      if(state.autoplayState==='off')$('qCaption').textContent+=' · Autoplay off';
      if(state.autoplayState==='loading')$('qCaption').textContent+=' · Loading autoplay…';
    }
    $('qCaption').dataset.count=$('qCaption').textContent===loadedCount?'yes':'no';
    rowsPaint(rows,blocked,editable?'up-next':'loaded',query);
    paintCatalog();paintRecent();paintNavigation();
    if(!lastNotice)message(api?'':'Open this widget in PhoneBox.');
    else if(!pending&&lastNotice==='Sending to your PC…')message('',isError);
  }
  for(const [id,arg] of Object.entries({libraryHome:28,libraryLiked:29,libraryPlaylists:30,libraryAlbums:31}))
    $(id).onclick=()=>{if(state.cap?.[id]===true)issue(OP.REFRESH,arg);};
  $('browseExpand').onclick=()=>{browseExpanded=!browseExpanded;paintNavigation();};
  $('queueToggle').onclick=()=>{if(!searchJob&&!pending){recentOpen=false;catalogOpen=false;paint();}};
  $('catalogToggle').onclick=()=>{if(!searchJob&&!pending){recentOpen=false;catalogOpen=true;catalogNotice='';paint();}};
  $('recentToggle').onclick=()=>{if(!searchJob&&!pending){catalogOpen=false;recentOpen=true;paint();}};
  $('recentCancel').onclick=()=>{recentChoice=null;$('recentDialog').close();};
  $('recentConfirm').onclick=()=>{
    const choice=recentChoice;recentChoice=null;$('recentDialog').close();
    if(choice&&available()&&state.cap?.recent===true&&state.recentRev===choice.rev&&!pending)issue(OP.PLAYER,30+choice.index);
  };
  $('catalogCancel').onclick=()=>{stopSearch('Search cancelled.',true);paint();};
  $('catalogForm').onsubmit=event=>{
    event.preventDefault();
    if(!available()||!state.cap?.catalogSearch||pending||searchJob)return;
    const query=$('catalogQuery').value.trim();
    if(!MusicSearchWire.frames(query,1)){catalogNotice='Enter a search of up to 96 UTF-8 bytes.';return paint();}
    const client=crypto.getRandomValues(new Uint32Array(1))[0]%32;
    searchJob={client,previousTag:state.searchTransfer?.tag,query,tag:null,serial:0,until:Date.now()+6500,sentAt:Date.now()};
    $('catalogQuery').value='';catalogNotice='';
    sendSearch(MusicSearchWire.start(state.rev,client));paint();
  };
  $('earlier').onclick=()=>issue(OP.PAGE,state.queuePage-1);
  $('later').onclick=()=>issue(OP.PAGE,state.queuePage+1);
  $('search').oninput=()=>{$('items').scrollTop=0;paint();};
  $('prev').onclick=()=>issue(OP.PREVIOUS);
  $('next').onclick=()=>issue(OP.NEXT);
  $('play').onclick=()=>canStart()&&(standby()||state.state==='starting'||state.playback==='paused'||retryStart())?
    issue(OP.RESUME):issue(OP.PLAYBACK,['playing','buffering'].includes(state.playback)?0:1);
  $('shuffle').onclick=()=>issue(OP.SHUFFLE);
  $('repeat').onclick=()=>issue(OP.REPEAT);
  $('refresh').onclick=()=>issue(OP.REFRESH);
  $('likeTrack').onclick=()=>{if(state.cap?.like===true)issue(OP.REFRESH,state.liked===true?10:9);};
  $('trackOptions').onclick=()=>{if(available()&&!pending&&!searchJob)$('optionsDialog').showModal();};
  $('optionsClose').onclick=()=>$('optionsDialog').close();
  $('switchProvider').onclick=()=>{if(state.cap?.switchProvider===true&&!pending){$('optionsDialog').close?.();issue(OP.PLAYER,42);}};
  $('lyricsTrack').onclick=()=>{if(state.cap?.lyrics===true)issue(OP.PLAYER,state.lyricsOpen===true?29:28);};
  $('radioTrack').onclick=()=>{if(available()&&state.cap?.radio===true&&!pending){$('optionsDialog').close?.();radioRevision=state.rev;$('radioDialog').showModal();}};
  $('radioCancel').onclick=()=>{radioRevision=null;$('radioDialog').close();};
  $('radioConfirm').onclick=()=>{
    const valid=radioRevision===state.rev&&available()&&state.cap?.radio===true&&!pending;
    radioRevision=null;$('radioDialog').close();
    if(valid)issue(OP.REFRESH,11);
  };
  if($('sleepSet')){
    $('sleepSet').onclick=()=>{if(state.cap?.sleepTimer===true)issue(OP.REFRESH,Number($('sleepPreset').value));};
    $('sleepCancel').onclick=()=>{if(state.cap?.sleepTimer===true)issue(OP.REFRESH,1);};
  }
  $('seek').oninput=()=>{seekEngaged=true;paint();};
  $('seek').onchange=()=>{if(!seekEngaged)return;seekEngaged=false;issue(OP.SEEK,Number($('seek').value));};
  $('seek').onblur=()=>{seekEngaged=false;};
  let volumeEngaged=false;
  $('volume').oninput=()=>{volumeEngaged=true;fillRange($('volume'));};
  $('volume').onchange=()=>{volumeEngaged=false;issue(OP.VOLUME,Number($('volume').value));};
  $('volume').onblur=()=>{volumeEngaged=false;};
  $('demoLabel').hidden=!window.IS_MUSIC_DEMO;
  if(api){api.on('push',update);if(api.data?.push)update(api.data.push);}
  document.addEventListener?.('visibilitychange',()=>{paint();void updateWake();});
  window.addEventListener?.('pageshow',paint);
  applyAppearance();paint();setInterval(()=>{
    if(fresh()!==wasFresh||pending&&Date.now()>pending.until||state.state==='starting')paint();
    else if(wasFresh&&state.playback==='playing'&&state.state!=='offline')progress(true);
    paintSleep();if(searchJob)paint();
  },750);
})();
