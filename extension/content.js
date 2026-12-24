(() => {
  // A normal page load and a reconnect can arrive together.
  if(globalThis.musicDeckAttached)return;
  const name=MusicProviderAdapters.name(location.href),provider=MusicProviderAdapters.create(document,()=>navigator.mediaSession?.metadata);
  if(!provider)return;
  globalThis.musicDeckAttached=true;
  const outside=name==='YouTube';
  async function permitted(){const c=await chrome.storage.local.get(['enabled','youtubeWeb']);return c.enabled===true&&c.youtubeWeb===true&&MusicProviderAdapters.name(location.href)==='YouTube';}
  // Capture real media failures even if autoplay advanced without a phone tap.
  // Never send the media URL, account details or browser error strings.
  document.addEventListener?.('error',event=>{
    const media=event.target;
    if(!event.isTrusted||!['VIDEO','AUDIO'].includes(media?.tagName)||!media.error||!chrome.runtime?.id)return;
    chrome.runtime.sendMessage({type:'mediaError',code:media.error.code}).catch(()=>{});
  },true);
  chrome.runtime.onMessage.addListener((message,sender,reply) => {
    if(sender.id!==chrome.runtime.id || sender.tab || !message || !['capture','apply','restorePosition','sleepPause','searchCatalog'].includes(message.type))return false;
    if(outside){
      if(!['capture','apply','sleepPause'].includes(message.type))return false;
      permitted().then(ok=>{
        if(!ok)return null;
        if(message.type==='capture')return provider.capture();
        if(message.type==='sleepPause')return provider.sleepPause(message);
        if(!Number.isSafeInteger(message.token))return null;
        return provider.perform(message.token);
      }).then(reply,()=>reply(null));return true;
    }
    if(message.type==='capture'){watchQueue();reply(provider.capture());return false;}
    if(message.type==='restorePosition'){
      chrome.storage.local.get(['enabled','launch','restorePosition','profile','resumeCheckpoint']).then(config=>{
        if(config.enabled!==true||config.launch===false||config.restorePosition!==true)return false;
        return provider.restorePosition(message,config.resumeCheckpoint,config.profile||'');
      }).then(reply,()=>reply(false));return true;
    }
    if(message.type==='searchCatalog'){
      chrome.storage.local.get('enabled').then(({enabled})=>enabled===true?
        provider.searchCatalog(message.query,message.rev,message.desktopActionAt):null).then(reply,()=>reply(null));
      return true;
    }
    if(message.type==='sleepPause'){
      chrome.storage.local.get(['enabled','profile','port']).then(config=>{
        if(config.enabled!==true||(config.profile||'')!==message.profile||(config.port||8765)!==message.port)return false;
        return provider.sleepPause(message);
      }).then(reply,()=>reply(false));return true;
    }
    if(!Number.isSafeInteger(message.token))return false;
    provider.perform(message.token,message.resume===true).then(reply,()=>reply(null));return true;
  });
  // Coalesce bursts of changes in the PWA. The worker's regular capture
  // remains a fallback for changes to properties without DOM events.
  let timer,observer,watched;
  function wake(){
    timer=null;
    if(!chrome.runtime?.id){observer?.disconnect();return;}
    chrome.runtime.sendMessage({type:'wake'}).catch(()=>{});
  }
  function changed(){
    if(timer==null)timer=setTimeout(wake,120);
  }
  // Observe intent only. Never cancel, redirect or replay a desktop click.
  function desktopInput(event){
    if(!event.isTrusted||event.repeat||!chrome.runtime?.id)return;
    provider.localAction();changed();
  }
  for(const type of ['pointerdown','keydown'])
    document.addEventListener?.(type,desktopInput,{capture:true,passive:true});
  function watchQueue(){
    const root=document.querySelector?.('ytmusic-player-queue');
    if(root===watched)return;
    observer?.disconnect();watched=root;
    if(!root)return;
    observer=new MutationObserver(changed);
    observer.observe(root,{subtree:true,childList:true,attributes:true,
      attributeFilter:['selected','aria-current','aria-selected','play-button-state']});
  }
  for(const type of ['loadedmetadata','playing','pause','ended','seeked','ratechange','waiting'])
    document.addEventListener?.(type,changed,true);
  if(!outside)watchQueue();wake();
})();
