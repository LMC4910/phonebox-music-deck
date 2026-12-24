(async () => {
  const form = document.querySelector('#setup');
  const enabled = document.querySelector('#enable');
  const port = document.querySelector('#port');
  const status = document.querySelector('#status');
  const save = document.querySelector('#save');
  const reload = document.querySelector('#reload');
  const check = document.querySelector('#check');
  const repair = document.querySelector('#repair');
  const diagnosis = document.querySelector('#diagnosis');
  function paint(value,state) {
    if(!value)return;
    status.textContent=value;
    status.setAttribute?.('data-state',state||(/^Connected\b/i.test(value)?'live':'idle'));
  }
  document.querySelector('#version').textContent='v'+chrome.runtime.getManifest().version;
  const download=document.querySelector('#downloadLogs'),logResult=document.querySelector('#logResult');
  download.addEventListener('click',async()=>{
    if(download.disabled)return;
    download.disabled=true;
    logResult.textContent='Collecting local logs…';
    try{
      const report=await chrome.runtime.sendMessage({type:'diagnostics'}).catch(()=>null);
      const local=await chrome.storage.local.get('deckLog').catch(()=>({}));
      const desktop=Array.isArray(report?.entries)?report.entries:[];
      const browser=Array.isArray(local.deckLog)?local.deckLog:[];
      const events=[...desktop,...browser].sort((a,b)=>a.time.localeCompare(b.time));
      if(!events.length){
        logResult.textContent='No logs available here. Run Logs from the desktop bundle.';
        return;
      }
      const blob=new Blob(events.map(e=>JSON.stringify(e)+'\n'),{type:'application/x-ndjson'});
      const a=document.createElement('a');
      a.href=URL.createObjectURL(blob);
      a.download='music-deck-'+new Date().toISOString().replace(/[:.]/g,'-')+'.jsonl';
      a.click();
      setTimeout(()=>URL.revokeObjectURL(a.href),30000);
      logResult.textContent=desktop.length&&browser.length?'Downloading desktop and Chrome logs. Review before sharing.':
        desktop.length?'Downloading desktop logs. Chrome history is unavailable.':
        'Downloading Chrome logs only. Run Logs from the desktop bundle for the rest.';
    }catch{logResult.textContent='Could not download logs. Run Logs from the desktop bundle.';}
    finally{download.disabled=false;}
  });
  reload.addEventListener('click',async()=>{
    paint('Reconnecting Music Deck…');
    // A pre-0.8 worker cannot handle reload requests. The new popup can
    // still reload that worker directly after the files are installed.
    const answer=await chrome.runtime.sendMessage({type:'reload'}).catch(()=>null);
    if(!answer?.pending&&chrome.runtime?.id)chrome.runtime.reload();
  });
  const launch=document.querySelector('#launch'),profile=document.querySelector('#profile'),restorePosition=document.querySelector('#restorePosition'),recentHistory=document.querySelector('#recentHistory'),youtubeWeb=document.querySelector('#youtubeWeb');
  const config = await chrome.storage.local.get(['enabled','port','launch','profile','restorePosition','recentHistory','youtubeWeb']);
  launch.checked=config.launch!==false;profile.value=config.profile||'';restorePosition.checked=config.restorePosition===true;if(recentHistory)recentHistory.checked=config.recentHistory===true;if(youtubeWeb)youtubeWeb.checked=config.youtubeWeb===true;
  enabled.checked = config.enabled === true;
  port.value = config.port ?? 8765;
  if (config.enabled !== false) paint((await chrome.storage.session.get('bridgeStatus')).bridgeStatus||'Waiting for the desktop bridge…');
  else paint('Sharing disabled.');
  let dirty=false,saving=false,checking=false,repairVersion,revision=0;
  function resetCheck(){
    revision++;
    repairVersion=undefined;
    repair.hidden=true;
    diagnosis.textContent='';
  }
  function result(text,state='idle'){
    diagnosis.textContent=text;
    diagnosis.setAttribute('data-state',state);
  }
  async function inspect(restore){
    if(checking||saving)return;
    if(dirty){result('Save changes before checking setup.');return;}
    const version=repairVersion;
    resetCheck();
    const current=revision;
    checking=check.disabled=save.disabled=reload.disabled=true;
    result(restore?'Restoring missing items…':'Checking the desktop bridge and PhoneBox…');
    try{
      const reply=await chrome.runtime.sendMessage({type:restore?'repairSetup':'checkSetup',port:port.valueAsNumber,repairVersion:version});
      if(current!==revision)return;
      if(reply?.ok){
        result(restore?'Restored. The Music Deck page and shortcut are ready.':'Desktop bridge connected. PhoneBox has the Music Deck page and shortcut.','live');
      }else if(reply?.missing&&reply.repairVersion){
        result('Close PhoneBox Settings before restoring the missing '+reply.missing+'.');
        repairVersion=reply.repairVersion;
        repair.textContent='Restore '+reply.missing;
        repair.hidden=false;
      }else result(reply?.error||'Reload Music Deck and check again.','error');
    }catch{
      if(current===revision)result('Reload Music Deck and check again.','error');
    }finally{
      checking=check.disabled=save.disabled=reload.disabled=false;
    }
  }
  check.addEventListener('click',()=>inspect(false));
  repair.addEventListener('click',()=>inspect(true));
  form.addEventListener('input',()=>{
    resetCheck();
    dirty=true;
    save.textContent='Save changes';
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if(area==='local'&&(changes.port||changes.enabled))resetCheck();
    if (area === 'local' && changes.enabled) {
      config.enabled=changes.enabled.newValue;
      if(!dirty)enabled.checked=config.enabled===true;
      if(!config.enabled)paint('Sharing disabled.');
    }
    if (area === 'local' && changes.port && !dirty) port.value = changes.port.newValue;
    if (area === 'session' && config.enabled!==false) paint(changes.bridgeStatus?.newValue);
  });
  youtubeWeb?.addEventListener('change',async()=>{
    if(!youtubeWeb.checked)return;
    try{
      const allowed=await chrome.permissions.request({origins:['https://www.youtube.com/*']});
      if(!allowed){youtubeWeb.checked=false;paint('YouTube video access was not granted.');}
    }catch{youtubeWeb.checked=false;paint('YouTube video access unavailable.');}
  });
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if(saving||checking)return;
    resetCheck();
    saving=true;save.disabled=true;save.textContent='Saving…';
    const requested=enabled.checked;
    dirty=false;
    try {
      const r = await chrome.runtime.sendMessage({type:'configure', enabled:enabled.checked, port:port.valueAsNumber,launch:launch.checked,profile:profile.value.trim(),restorePosition:enabled.checked&&launch.checked&&restorePosition.checked,recentHistory:enabled.checked&&recentHistory?.checked===true,youtubeWeb:enabled.checked&&youtubeWeb?.checked===true});
      if(r.error){dirty=true;paint(r.error,'error');return;}
      config.enabled=requested;
      if(!requested||!launch.checked)restorePosition.checked=false;if(!requested&&recentHistory)recentHistory.checked=false;if(!requested&&youtubeWeb)youtubeWeb.checked=false;
      if(!youtubeWeb?.checked&&chrome.permissions?.remove)await chrome.permissions.remove({origins:['https://www.youtube.com/*']}).catch(()=>{});
      paint(r.note || (requested ? ((await chrome.storage.session.get('bridgeStatus')).bridgeStatus || 'Waiting for the desktop bridge…') : 'Sharing disabled.'));
    } catch { dirty=true;paint('Could not save the settings.','error'); }
    finally{saving=false;save.disabled=false;save.textContent=dirty?'Save changes':'Saved';}
  });
})();
