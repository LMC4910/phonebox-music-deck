'use strict';
const el=id=>document.getElementById(id);
const key=location.hash.slice(1);
const steps=['desktop','chromeStep','connection','complete'];
let busy=false,ready=false,profile='',port;
function validPort(value){return Number.isInteger(value)&&value>=1024&&value<=65535;}
function invalidateCheck(){
  ready=false;
  el('install').disabled=true;
  report('agent','Check required','warn');
}
function show(step){
  steps.forEach((name,i)=>el(name).hidden=i!==step);
  document.querySelectorAll('li').forEach((item,i)=>{
    if(i===step)item.setAttribute('aria-current','step');
    else item.removeAttribute('aria-current');
    item.classList.toggle('done',i<step);
  });
  el('close').hidden=step===3;
  el('close').textContent=step?'Finish later':'Cancel';
  el(steps[step]).querySelector('h1').focus();
  statusText('');
}
function statusText(message,error=false){
  el('status').classList.toggle('error',error);
  el('status').textContent=message;
}
async function request(action,value){
  const response=await fetch('/setup',{method:'POST',headers:{'X-Music-Deck':key,'Content-Type':'application/json'},
    body:JSON.stringify({action,port:value})});
  if(!response.ok)throw Error('Session expired');
  return response.json();
}
function report(id,text,style=''){
  el(id).textContent=text;
  el(id).className=style;
}
function inspect(info){
  if(!validPort(info.port)||typeof info.version!=='string'||typeof info.chrome!=='boolean'){
    invalidateCheck();
    statusText('Could not confirm the computer and PhoneBox details. Check again before installing.',true);
    return;
  }
  port=info.port;
  el('port').value=port;
  el('version').textContent='v'+info.version;
  const apps=info.apps||[],profiles=info.profiles||[];
  profile=apps.length===1?apps[0]:profiles.length===1?profiles[0]:'';
  report('system',info.os+' · '+info.cpu,'neutral');
  report('chrome',info.chrome?'Detected':'Check installation',info.chrome?'':'warn');
  report('music',apps.length===1?apps[0]:apps.length?'Multiple profiles':'Use a Chrome tab',apps.length?'':'neutral');
  report('agent',info.agentError?'Unavailable':'Connected',info.agentError?'warn':'');
  ready=!info.agentError;
  if(info.upgrade){
    const same=info.previous===info.version;
    el('desktop').querySelector('h1').textContent=same?'Repair Music Deck':'Update Music Deck';
    el('install').textContent=same?'Repair installation':'Update Music Deck';
    el('intro').textContent='Your settings and existing Chrome approval will be preserved.';
  }
  if(info.agentError)statusText(info.agentError,true);
  else if(!info.chrome)statusText('Chrome was not found in the usual locations. Install Google Chrome before approving the extension.',true);
  else statusText('');
}
function guide(info){
  port=info.port;
  el('profile').textContent=profile?'Use Chrome profile folder “'+profile+'” for YouTube Music.':'Use the Chrome profile where you listen to YouTube Music. Enable Music Deck in only one profile.';
  el('folder').textContent=info.folder;
  el('unpacked').hidden=!!info.store;
  el('store').hidden=!info.store;
  if(info.store)el('store').href='https://chromewebstore.google.com/detail/'+info.store;
  el('verifyHelp').textContent='Open one YouTube Music player and select a song. In Music Deck, enable PhoneBox controls, confirm the port is '+port+' and select Save changes.';
  show(1);
}
async function perform(action,value){
  if(busy)return;
  if(action==='install'&&!ready)return;
  if(action==='inspect'&&value!==undefined&&!validPort(value)){
    invalidateCheck();
    statusText('Enter a port from 1024 to 65535 and check again.',true);
    return;
  }
  if(action==='inspect'||action==='install')invalidateCheck();
  busy=true;
  document.querySelectorAll('button,input').forEach(b=>b.disabled=true);
  statusText(({inspect:'Checking your computer…',install:'Setting up Music Deck…',verify:'Waiting for a refresh…'})[action]||'');
  try{
    const info=await request(action,value);
    if(info.error){
      statusText(info.error+(action==='install'?' Check again before retrying installation.':''),true);
      return;
    }
    if(action==='finish'){
      document.querySelectorAll('header,ol,section').forEach(item=>item.hidden=true);
      statusText('Setup closed. You can close this tab.');
    }else if(action==='verify')show(3);
    else if(info.folder)guide(info);
    else if(action==='inspect')inspect(info);
  }catch{
    statusText('Setup is no longer connected. Run Install again to continue.',true);
  }finally{
    busy=false;
    document.querySelectorAll('button,input').forEach(b=>b.disabled=false);
    el('install').disabled=!ready;
  }
}
el('ports').onsubmit=e=>{e.preventDefault();perform('inspect',el('port').valueAsNumber);};
el('port').oninput=()=>{invalidateCheck();statusText('Check the new port before continuing.');};
el('install').onclick=()=>perform('install',port);
el('reveal').onclick=()=>perform('reveal');
el('copy').onclick=async()=>{
  try{await navigator.clipboard.writeText(el('folder').textContent);el('copy').textContent='Copied';}
  catch{statusText('Select the folder path and copy it manually.',true);}
};
el('continue').onclick=()=>show(2);
el('back').onclick=()=>show(1);
el('verify').onclick=()=>perform('verify');
el('close').onclick=el('finish').onclick=()=>perform('finish');
perform('inspect');
