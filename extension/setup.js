(async () => {
  const form = document.querySelector('#setup');
  const enabled = document.querySelector('#enable');
  const port = document.querySelector('#port');
  const status = document.querySelector('#status');
  const save = document.querySelector('#save');
  function paint(value,state) {
    if(!value)return;
    status.textContent=value;
    status.setAttribute?.('data-state',state||(/^Connected\b/i.test(value)?'live':'idle'));
  }
  document.querySelector('#version').textContent='v'+chrome.runtime.getManifest().version;
  document.querySelector('#reload').addEventListener('click',async()=>{
    paint('Reconnecting Music Deck…');
    // A pre-0.8 worker cannot handle reload requests. The new popup can
    // still reload that worker directly after the files are installed.
    const answer=await chrome.runtime.sendMessage({type:'reload'}).catch(()=>null);
    if(!answer?.pending&&chrome.runtime?.id)chrome.runtime.reload();
  });
  const launch=document.querySelector('#launch'),profile=document.querySelector('#profile');
  const config = await chrome.storage.local.get(['enabled','port','launch','profile']);
  launch.checked=config.launch!==false;profile.value=config.profile||'';
  enabled.checked = config.enabled === true;
  port.value = config.port ?? 8765;
  if (config.enabled !== false) paint((await chrome.storage.session.get('bridgeStatus')).bridgeStatus||'Waiting for the desktop bridge…');
  else paint('Sharing disabled.');
  let dirty=false,saving=false;
  form.addEventListener('input',()=>{
    dirty=true;
    save.textContent='Save changes';
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.enabled) {
      config.enabled=changes.enabled.newValue;
      if(!dirty)enabled.checked=config.enabled===true;
      if(!config.enabled)paint('Sharing disabled.');
    }
    if (area === 'local' && changes.port && !dirty) port.value = changes.port.newValue;
    if (area === 'session' && config.enabled!==false) paint(changes.bridgeStatus?.newValue);
  });
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if(saving)return;
    saving=true;save.disabled=true;save.textContent='Saving…';
    const requested=enabled.checked;
    dirty=false;
    try {
      const r = await chrome.runtime.sendMessage({type:'configure', enabled:enabled.checked, port:port.valueAsNumber,launch:launch.checked,profile:profile.value.trim()});
      if(r.error){dirty=true;paint(r.error,'error');return;}
      config.enabled=requested;
      paint(r.note || (requested ? ((await chrome.storage.session.get('bridgeStatus')).bridgeStatus || 'Waiting for the desktop bridge…') : 'Sharing disabled.'));
    } catch { dirty=true;paint('Could not save the settings.','error'); }
    finally{saving=false;save.disabled=false;save.textContent=dirty?'Save changes':'Saved';}
  });
})();
