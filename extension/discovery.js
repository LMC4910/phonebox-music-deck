// Only YouTube Music tabs returned by the host-permission filtered query participate.
globalThis.MusicPlayers = (() => {
  let previous=null, pinned=null, choiceKey='', choiceRevision=0;
  function choose(tabs) {
    const candidates=tabs.filter(t=>t.sample);
    const playing=candidates.filter(t=>['playing','buffering'].includes(t.sample.playback));
    const playingKey=playing.map(t=>t.id).sort((a,b)=>a-b).join(',');
    if(pinned?.group!==playingKey)pinned=null;
    if(playing.length>1 && !pinned){
      const choices=playing.slice().sort((a,b)=>a.id-b.id).slice(0,16);
      const key=JSON.stringify(choices.map(t=>[t.id,t.sample.rev]));
      if(choiceKey!==key){choiceKey=key;choiceRevision=MusicProtocol.version();}
      return {choices,group:playingKey,sample:{schema:2,state:'multiple-sources',rev:choiceRevision,
        players:choices.map((t,i)=>'Player '+(i+1)+' · '+(t.sample.track?.title||'Playing')),
        observedAt:Date.now(),rows:[],cap:{}}};
    }
    choiceKey='';
    const preferred=playing.find(t=>t.id===pinned?.id)||playing[0];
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
    pinned={id:chosen.id,group:player.group};previous=chosen.id;choiceKey='';
    return chosen;
  }
  return {choose,select,remember:id=>{previous=id;}};
})();
