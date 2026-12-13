'use strict';
// Only parse version numbers. Links always point to this project's releases.
function newerVersion(candidate,current){
  const valid=/^(0|[1-9]\d{0,4})\.(0|[1-9]\d{0,4})\.(0|[1-9]\d{0,4})$/;
  if(!valid.test(candidate)||!valid.test(current))return false;
  const parts=current.split('.').map(Number);
  for(const [i,n] of candidate.split('.').map(Number).entries()){
    if(n!==parts[i])return n>parts[i];
  }
  return false;
}

async function latestVersion(storage,request,now){
  const {releaseCheck}=await storage.get('releaseCheck');
  const age=now-releaseCheck?.at;
  if(age>=0&&age<86400000)return releaseCheck.version;
  let version=null;
  try{
    const response=await request('https://api.github.com/repos/LMC4910/phonebox-music-deck/releases/latest',{
      credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',signal:AbortSignal.timeout(5000)
    });
    if(response.ok){
      const release=await response.json();
      if(!release.draft&&!release.prerelease&&/^v\d{1,5}\.\d{1,5}\.\d{1,5}$/.test(release.tag_name)){
        version=release.tag_name.slice(1);
      }
    }
  }catch{} // An offline desktop can still control playback.
  await storage.set({releaseCheck:{at:now,version}});
  return version;
}

async function desktopUpdates(){
  const storage=chrome.storage.local;
  const current=chrome.runtime.getManifest().version;
  const desktop=(await chrome.storage.session.get('desktopVersion')).desktopVersion||current;
  const button=document.querySelector('#version'),panel=document.querySelector('#updates');
  const auto=document.querySelector('#autoUpdates'),status=document.querySelector('#updateStatus');
  button.onclick=()=>{
    panel.hidden=!panel.hidden;
    button.setAttribute('aria-expanded',String(!panel.hidden));
  };
  async function render(){
    button.textContent='v'+current;
    button.classList.remove('available');
    if(!auto.checked){status.textContent='Automatic checks are off.';return;}
    status.textContent='Checking for a new release…';
    const version=await latestVersion(storage,fetch,Date.now());
    if(!auto.checked)return;
    if(version&&newerVersion(version,desktop)){
      button.textContent='Update to v'+version;
      button.classList.add('available');
      status.textContent='Run the new desktop installer to upgrade. Your settings will be preserved.';
    }else status.textContent=version?'No newer stable release found.':'Could not check GitHub. Open downloads to check manually.';
  }
  auto.checked=(await storage.get('autoUpdates')).autoUpdates!==false;
  auto.onchange=async()=>{await storage.set({autoUpdates:auto.checked});await render();};
  await render();
}
if(typeof module!=='undefined')module.exports={newerVersion,latestVersion};
else void desktopUpdates();
