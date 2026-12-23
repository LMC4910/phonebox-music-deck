'use strict';
// Only accept exact public release tags. Links always point to this project.
const RELEASES='https://github.com/LMC4910/phonebox-music-deck/releases';
const RELEASE_API='https://api.github.com/repos/LMC4910/phonebox-music-deck/releases?per_page=30';
const VERSION=/^(0|[1-9]\d{0,4})\.(0|[1-9]\d{0,4})\.(0|[1-9]\d{0,4})$/;
function newerVersion(candidate,current){
  if(!VERSION.test(candidate)||!VERSION.test(current))return false;
  const parts=current.split('.').map(Number);
  for(const [i,n] of candidate.split('.').map(Number).entries()){
    if(n!==parts[i])return n>parts[i];
  }
  return false;
}
function releaseVersions(releases){
  const result={stable:null,community:null};
  if(!Array.isArray(releases))return null;
  for(const release of releases){
    if(!release||release.draft!==false||typeof release.tag_name!=='string')continue;
    const community=release.prerelease===true&&release.tag_name.startsWith('community-v');
    const stable=release.prerelease===false&&release.tag_name.startsWith('v');
    if(!community&&!stable)continue;
    const channel=community?'community':'stable',version=release.tag_name.slice(community?11:1);
    if(VERSION.test(version)&&(!result[channel]||newerVersion(version,result[channel])))result[channel]=version;
  }
  return result;
}
function selectRelease(versions,includeCommunity){
  if(!versions)return null;
  if(includeCommunity&&versions.community&&(!versions.stable||newerVersion(versions.community,versions.stable)))
    return {version:versions.community,community:true};
  return versions.stable?{version:versions.stable,community:false}:null;
}
async function latestVersions(storage,request,now){
  const {releaseCheck}=await storage.get('releaseCheck');
  const age=now-releaseCheck?.at;
  if(age>=0&&age<86400000){
    // Honor the existing daily budget when upgrading from the stable-only checker.
    if(Object.hasOwn(releaseCheck,'versions'))return releaseCheck.versions;
    return releaseCheck.version?{stable:releaseCheck.version,community:null}:null;
  }
  let versions=null;
  try{
    const response=await request(RELEASE_API,{
      credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',signal:AbortSignal.timeout(5000)
    });
    if(response.ok)versions=releaseVersions(await response.json());
  }catch{} // An offline desktop can still control playback.
  await storage.set({releaseCheck:{at:now,versions}});
  return versions;
}
async function desktopUpdates(){
  const storage=chrome.storage.local;
  const current=chrome.runtime.getManifest().version;
  const desktop=(await chrome.storage.session.get('desktopVersion')).desktopVersion||current;
  const button=document.querySelector('#version'),panel=document.querySelector('#updates');
  const auto=document.querySelector('#autoUpdates'),status=document.querySelector('#updateStatus');
  const community=document.querySelector('#communityUpdates'),link=document.querySelector('#release');
  button.onclick=()=>{
    panel.hidden=!panel.hidden;
    button.setAttribute('aria-expanded',String(!panel.hidden));
  };
  let inFlight,revision=0;
  async function render(){
    const run=++revision;
    button.textContent='v'+current;
    button.classList.remove('available');
    link.href=RELEASES;
    community.disabled=!auto.checked;
    if(!auto.checked){status.textContent='Automatic checks are off.';return;}
    status.textContent='Checking for a new release…';
    inFlight??=latestVersions(storage,fetch,Date.now()).finally(()=>{inFlight=null;});
    const versions=await inFlight;
    if(run!==revision||!auto.checked)return;
    const release=selectRelease(versions,community.checked);
    if(release&&newerVersion(release.version,desktop)){
      button.textContent='Update to v'+release.version;
      button.classList.add('available');
      link.href=RELEASES+'/tag/'+(release.community?'community-v':'v')+release.version;
      status.textContent=release.community?'Community preview available (unsigned, Windows x64). Check Agent compatibility before installing.':'Run the new desktop installer to upgrade. Your settings will be preserved.';
    }else status.textContent=versions?(community.checked?'No newer matching release found.':'No newer stable release found. Community previews are opt-in.'):'Could not check GitHub. Open downloads to check manually.';
  }
  const config=await storage.get(['autoUpdates','communityUpdates']);
  auto.checked=config.autoUpdates!==false;
  community.checked=config.communityUpdates===true;
  auto.onchange=async()=>{await storage.set({autoUpdates:auto.checked});await render();};
  community.onchange=async()=>{await storage.set({communityUpdates:community.checked});await render();};
  await render();
}
if(typeof module!=='undefined')module.exports={newerVersion,releaseVersions,selectRelease,latestVersions};
else void desktopUpdates();
