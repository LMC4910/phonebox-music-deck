// Only YouTube Music tabs returned by the host-permission filtered query participate.
globalThis.MusicPlayers = (() => {
  let previous=null, pinned=null, choiceKey='', choiceRevision=0;
  const validId=id=>Number.isSafeInteger(id)&&id>=0;
  const kind=t=>t?.sample?.provider==='YouTube'?'YouTube':'YouTube Music';
  function snapshot(){return {previous,pinned:pinned?{...pinned}:null};}
  function restore(value){
    previous=validId(value?.previous)?value.previous:null;
    const group=value?.pinned?.group,id=value?.pinned?.id;
    // Session hints are only affinity, never command authorization. A pin
    // must match the exact active group on the first fresh discovery.
    pinned=validId(id)&&typeof group==='string'&&group.length<=2048&&
      /^\d+(,\d+)*$/.test(group)&&group.split(',').includes(String(id))?{id,group,...(['YouTube','YouTube Music'].includes(value?.pinned?.provider)?{provider:value.pinned.provider}:{})}:null;
    choiceKey='';
  }
  function forget(id){
    if(id===undefined||previous===id)previous=null;
    if(id===undefined||pinned?.group.split(',').includes(String(id)))pinned=null;
    choiceKey='';
  }
  function choose(tabs) {
    if(previous!==null&&!tabs.some(t=>t.id===previous))previous=null;
    const candidates=tabs.filter(t=>t.sample);
    const playing=candidates.filter(t=>['playing','buffering'].includes(t.sample.playback));
    const eligible=candidates.filter(t=>!!t.sample.track?.title);
    const mixed=new Set(eligible.map(kind)).size>1;
    const options=mixed?eligible:playing;
    const group=options.map(t=>t.id).sort((a,b)=>a-b).join(',');
    if(pinned?.group!==group||mixed&&(!pinned?.provider||kind(options.find(t=>t.id===pinned.id))!==pinned.provider))pinned=null;
    if(options.length>1 && !pinned){
      const choices=options.slice().sort((a,b)=>a.id-b.id).slice(0,16);
      const key=JSON.stringify(choices.map(t=>[t.id,t.sample.rev,kind(t)]));
      if(choiceKey!==key){choiceKey=key;choiceRevision=MusicProtocol.version();}
      return {choices,group,mixed,sample:{schema:2,state:'multiple-sources',rev:choiceRevision,
        players:choices.map((t,i)=>(mixed?kind(t):'Player '+(i+1))+' · '+(t.sample.track?.title||'Playing')),
        observedAt:Date.now(),rows:[],cap:{}}};
    }
    choiceKey='';
    const preferred=options.find(t=>t.id===pinned?.id)||playing[0];
    const rank=t=>[Number(t.id===previous),Number(t.sample.playback==='paused'&&!!t.sample.rows?.length),
      Number(!!t.sample.track?.title),t.lastAccessed||0,-t.id];
    candidates.sort((a,b)=>{
      const l=rank(a),r=rank(b);
      for(let i=0;i<l.length;i++)if(l[i]!==r[i])return r[i]-l[i];
      return 0;
    });
    return preferred||candidates[0]||null;
  }
  function select(player,index){
    const chosen=player.choices?.[index];
    if(!chosen)return null;
    pinned={id:chosen.id,group:player.group,...(player.mixed?{provider:kind(chosen)}:{})};previous=chosen.id;choiceKey='';
    return chosen;
  }
  return {choose,select,snapshot,restore,forget,clearSelection(){pinned=null;choiceKey='';},remember:id=>{if(validId(id))previous=id;}};
})();
