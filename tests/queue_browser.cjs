// Local fixture only. Keep the site's custom element data in a separate
// JavaScript world, as it is in the desktop Chrome extension.
const {chromium}=require(process.env.PLAYWRIGHT_CORE||'playwright-core');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
(async()=>{
  const browser=await chromium.launch({headless:true});
  try{
    const page=await browser.newPage();
    await page.route('**/*',route=>route.fulfill({contentType:'text/html',body:`
      <ytmusic-player-bar><span class="title">Repeat</span></ytmusic-player-bar>
      <div id="movie_player"></div>
      <ytmusic-player-queue></ytmusic-player-queue>`}));
    await page.goto('https://music.youtube.com/');
    await page.evaluate(()=>{
      window.rows=Array.from({length:50},(_,i)=>{
        const el=document.createElement('ytmusic-player-queue-item');
        el.innerHTML='<span class="song-title">Repeat</span><span class="byline">Artist</span><div id="drag-handle"></div><ytmusic-menu-renderer><button></button></ytmusic-menu-renderer>';
        el.data={videoId:String(i).padStart(11,'0')};
        document.querySelector('ytmusic-player-queue').append(el);
        return el;
      });
      window.active=39;
      document.querySelector('#movie_player').getVideoData=()=>({video_id:rows[active].data.videoId});
    });
    const script=name=>fs.readFileSync(path.resolve('extension',name+'.js'),'utf8');
    await page.addScriptTag({content:script('queue-page')});
    const session=await page.context().newCDPSession(page);
    const {frameTree}=await session.send('Page.getFrameTree');
    const {executionContextId:contextId}=await session.send('Page.createIsolatedWorld',{frameId:frameTree.frame.id,worldName:'deck'});
    async function run(expression){
      const {result,exceptionDetails}=await session.send('Runtime.evaluate',{contextId,expression,returnByValue:true,awaitPromise:true});
      if(exceptionDetails)throw Error(exceptionDetails.exception?.description||exceptionDetails.text);
      return result.value;
    }
    await run(script('protocol')+'\n'+script('provider')+'\nglobalThis.provider=createMusicProvider(document);void 0');
    const a=await run('provider.capture()');
    assert.equal(a.queueOffset,39);assert.equal(a.queueTotal,50);
    assert.equal(a.rows.length,11);assert.equal(a.rows[0].current,true);
    assert.ok(a.rows[1].remove&&a.rows[1].move);
    await page.evaluate(()=>{window.active=3;});
    const b=await run('provider.capture()');
    assert.equal(b.queueOffset,3);assert.equal(b.rows.length,30);assert.notEqual(a.rev,b.rev);
    await page.evaluate(()=>{rows[4].data.videoId=rows[3].data.videoId;});
    assert.equal((await run('provider.capture()')).queueMode,'loaded');
    await page.evaluate(()=>{rows[4].data.selected=true;});
    const c=await run('provider.capture()');
    assert.equal(c.queueOffset,4);assert.equal(c.queueSource,'selection');
    assert.equal(c.rows.filter(r=>r.current).length,1);
    await page.evaluate(()=>{rows[4].data.selected=false;rows[3].data.selected=true;});
    const stale=await run('provider.perform(MusicProtocol.pack('+c.rev+',MusicProtocol.OP.REMOVE,1))');
    assert.equal(stale.ack.status,'error');assert.equal(stale.queueOffset,3);
    // The live PWA had 71 mounted rows but only 50 actual queue items.
    await page.evaluate(()=>{
      const root=document.querySelector('ytmusic-player-queue');
      rows[4].data.videoId='00000000004';
      for(let i=50;i<71;i++){
        const el=rows[0].cloneNode(true);
        el.data={videoId:String(i).padStart(11,'0')};
        root.prepend(el);
      }
      window.items=rows.map((el,i)=>({playlistPanelVideoRenderer:{
        ...el.data,title:{simpleText:'Repeat'},longBylineText:{runs:[{text:'Song '+i}]}
      }}));
      root.queue={store:{store:{getState:()=>({queue:{items}})}}};
    });
    const first=await run('provider.capture()');
    assert.equal(first.queueOrder,'player');assert.equal(first.queueTotal,50);
    assert.equal(first.queueMatched,50);assert.equal(first.queueOffset,3);
    const later=await run('provider.perform(MusicProtocol.pack('+first.rev+',MusicProtocol.OP.PAGE,1))');
    assert.equal(later.rows[0].current,true);assert.equal(later.rows[0].artist,'Song 3');
    assert.equal(later.rows[1].artist,'Song 33');assert.equal(later.rows.at(-1).artist,'Song 49');
    await page.evaluate(()=>{
      rows[3].data.selected=items[3].playlistPanelVideoRenderer.selected=false;
      window.active=5;
      items[5].playlistPanelVideoRenderer.selected=true;
      [items[6],items[8]]=[items[8],items[6]];
    });
    const changed=await run('provider.capture()');
    assert.equal(changed.queuePage,0);assert.equal(changed.queueOffset,5);
    assert.equal(changed.rows.filter(row=>row.current).length,1);
    assert.equal(changed.rows[0].artist,'Song 5');assert.equal(changed.rows[1].artist,'Song 8');
    console.log('Isolated Chrome queue test passed. Repeats, stale edits, 71 mounted rows, 50 queued tracks, paging and reorder.');
    await page.evaluate(()=>{
      const root=document.querySelector('ytmusic-player-queue');
      const section=document.createElement('div');section.id='automix-contents';
      section.append(...Array.from(root.children).slice(0,21));
      root.append(section);
      rows[5].data.selected=items[5].playlistPanelVideoRenderer.selected=false;
      window.active=39;
      window.queueState={items,selectedItemIndex:39,autoplay:true};
      root.queue.store.store.getState=()=>({queue:queueState});
    });
    const section=await run('provider.capture()');
    assert.equal(section.autoplayState,'section');assert.equal(section.autoplayTotal,21);
    assert.equal(section.rows.length,30);assert.equal(section.rows.filter(r=>r.autoplay).length,19);
    assert.ok(section.rows.slice(11).every(r=>r.play&&!r.remove&&!r.move));
    await page.evaluate(()=>{
      queueState.automixItems=Array.from(document.querySelector('#automix-contents').children,el=>({
        playlistPanelVideoRenderer:{...el.data,title:{simpleText:'Repeat'}}
      })).reverse();
    });
    const mix=await run('provider.capture()');
    assert.equal(mix.autoplayState,'queue');assert.equal(mix.queueTotal,71);
    assert.equal(mix.rows.length,30);assert.equal(mix.rows.filter(r=>r.current).length,1);
    assert.notEqual(mix.rows[11].art,section.rows[11].art);
    await page.evaluate(()=>{
      window.clicks=[];
      const desktop=document.createElement('button');
      desktop.id='local';desktop.textContent='Local';desktop.onclick=()=>clicks.push('desktop');
      document.body.prepend(desktop);
      const group=Array.from(document.querySelector('#automix-contents').children);
      for(const el of group){
        el.querySelector('.song-title').onclick=()=>clicks.push('wrong title');
        const control=document.createElement('button');
        control.className='play-button';
        el.append(control);
        control.onclick=()=>{
          const index=queueState.automixItems.findIndex(it=>it.playlistPanelVideoRenderer.videoId===el.data.videoId);
          clicks.push(index);
          queueState.selectedItemIndex=50+index;
          document.querySelector('#movie_player').getVideoData=()=>({video_id:el.data.videoId});
        };
      }
    });
    await run('globalThis.chrome={runtime:{id:"fixture",onMessage:{addListener(){}},sendMessage:async()=>{}}};'+
      'globalThis.createMusicProvider=()=>provider;'+script('player-adapters')+'\n'+script('content'));
    const tap=await run('MusicProtocol.pack(provider.capture().rev,MusicProtocol.OP.SELECT,18)');
    await page.locator('#local').click();
    assert.equal((await run('provider.perform('+tap+')')).ack.status,'error');
    assert.deepEqual(await page.evaluate(()=>clicks),['desktop']);
    const picked=await run('provider.perform(MusicProtocol.pack(provider.capture().rev,MusicProtocol.OP.SELECT,18))');
    assert.equal(picked.ack.status,'ok');assert.equal(picked.queueOffset,57);
    assert.deepEqual(await page.evaluate(()=>clicks),['desktop',7]);
    console.log('Trusted desktop click invalidated the stale phone tap. Fresh tap selected the exact reversed autoplay entry.');
    await page.evaluate(()=>{
      queueState.selectedItemIndex=39;
      document.querySelector('#movie_player').getVideoData=()=>({video_id:rows[active].data.videoId});
    });
    await page.evaluate(()=>{queueState.autoplay=false;});
    const off=await run('provider.capture()');
    assert.equal(off.rows.length,11);assert.equal(off.autoplayState,'off');
    assert.equal(off.rows.some(r=>r.autoplay),false);
    console.log('Autoplay from both an explicit section and the player store filled 19 open slots. Disabled autoplay stayed hidden.');
    // A restored player owns the media source. Its Play control loads the
    // source before starting the real Chromium media clock (silent canvas).
    await page.evaluate(()=>{
      const video=document.createElement('video'),button=document.createElement('button');
      video.muted=true;video.className='html5-main-video';
      button.id='play-pause-button';
      document.querySelector('ytmusic-player-bar').append(button);
      document.body.append(video);
      window.playClicks=0;
      button.onclick=()=>{
        window.playClicks++;
        if(!video.paused){video.pause();return;}
        const canvas=document.createElement('canvas'),p=canvas.getContext('2d');
        video.srcObject=canvas.captureStream(10);
        setInterval(()=>p.fillRect(0,0,2,2),80);
        void video.play();
      };
    });
    const resume='provider.perform(MusicProtocol.pack(provider.capture().rev,MusicProtocol.OP.PLAYBACK,1),true)';
    await run(resume);
    await page.waitForFunction(()=>document.querySelector('video').currentTime>0.2,null,{timeout:4000});
    await run(resume);
    assert.equal(await page.evaluate(()=>playClicks),1);
    assert.equal((await run('provider.capture()')).playback,'playing');
    console.log('Chromium media clock advanced after one player click, and repeated Resume did not pause it.');
    await page.evaluate(()=>{
      window.songSeconds=189;
      Object.assign(document.querySelector('#movie_player'),{
        getCurrentTime:()=>songSeconds,getDuration:()=>190,seekTo:value=>window.songSeconds=value
      });
    });
    const ending=await run('provider.capture()');
    assert.equal(ending.position,189);
    await page.evaluate(()=>{window.active=40;queueState.selectedItemIndex=40;});
    const crossing=await run('provider.capture()');
    assert.equal(crossing.clockSource,'pending');assert.equal(crossing.position,0);
    assert.equal(crossing.cap.seek,false);
    await page.evaluate(()=>{window.songSeconds=.25;});
    const starting=await run('provider.capture()');
    assert.equal(starting.trackSerial,crossing.trackSerial);
    assert.notEqual(starting.trackSerial,ending.trackSerial);
    assert.equal(starting.position,.3);
    const sought=await run('provider.perform(MusicProtocol.pack(provider.capture().rev,MusicProtocol.OP.SEEK,50))');
    assert.equal(sought.ack.status,'ok');assert.equal(sought.position,95);
    console.log('Song time reset and seek passed across isolated Chrome worlds.');
    // A nested menuitem and its renderer describe the same action. An
    // unrelated playlist action is also visible, and another popup is hidden.
    await page.evaluate(()=>{
      window.removals=[];
      for(const index of [41,42,43]){
        const row=rows[index];
        row.querySelector('ytmusic-menu-renderer button').onclick=()=>{
          const popup=document.createElement('ytmusic-menu-popup-renderer');
          const other=document.createElement('button');
          other.setAttribute('role','menuitem');other.textContent='Quitar de la lista de reproducción';
          other.onclick=()=>removals.push('playlist');
          const service=document.createElement('ytmusic-menu-service-item-renderer');
          const action=document.createElement('span');
          action.setAttribute('role','menuitem');
          if(index===43)action.setAttribute('aria-label','कतार से हटाएँ');
          else action.textContent=index===41?'Aus der Warteschlange entfernen':'Quitar de la cola';
          service.append(action);
          service.style.display='inline-block';service.style.minWidth='10px';service.style.minHeight='10px';
          service.onclick=()=>{
            removals.push(index);
            items.splice(items.findIndex(it=>it.playlistPanelVideoRenderer.videoId===row.data.videoId),1);
            row.remove();popup.remove();
          };
          popup.append(other,service);
          const hidden=popup.cloneNode(true);hidden.style.visibility='hidden';
          document.body.append(hidden,popup);
        };
      }
    });
    for(const index of [41,42,43]){
      const removed=await run('provider.perform(MusicProtocol.pack(provider.capture().rev,MusicProtocol.OP.REMOVE,1))');
      assert.equal(removed.ack.status,'ok',removed.ack.detail);
      assert.equal(removed.queueOffset,40);
      assert.equal(removed.queueTotal,50-(index-40));
    }
    assert.deepEqual(await page.evaluate(()=>removals),[41,42,43]);
    console.log('German, Spanish and Hindi menu actions removed the exact rows in the isolated player.');
    // Actual browser media element and isolated Chrome worlds for the
    // optional second provider. The media is a locally generated silent WAV,
    // not a real account or commercial track.
    const videoPage=await browser.newPage();
    const samples=16000*6, wav=Buffer.alloc(44+samples*2);
    wav.write('RIFF');wav.writeUInt32LE(wav.length-8,4);wav.write('WAVE',8);wav.write('fmt ',12);wav.writeUInt32LE(16,16);
    wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);wav.writeUInt32LE(16000,24);wav.writeUInt32LE(32000,28);
    wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34);wav.write('data',36);wav.writeUInt32LE(samples*2,40);
    await videoPage.route('**/*',route=>route.fulfill({contentType:'text/html',body:
      '<ytd-watch-metadata><h1>Sample browser video</h1></ytd-watch-metadata><div id="movie_player"><video class="html5-main-video" muted preload="auto" src="data:audio/wav;base64,'+wav.toString('base64')+'"></video></div>'}));
    await videoPage.goto('https://www.youtube.com/watch?v=abcdefghij0');
    await videoPage.waitForFunction(()=>document.querySelector('video').readyState>=3);
    await videoPage.evaluate(()=>{window.actualVideo='abcdefghij0';document.querySelector('#movie_player').getVideoData=()=>({video_id:actualVideo});});
    await videoPage.addScriptTag({content:script('youtube-page')});
    const videoSession=await videoPage.context().newCDPSession(videoPage);
    const tree=await videoSession.send('Page.getFrameTree');
    const isolated=await videoSession.send('Page.createIsolatedWorld',{frameId:tree.frameTree.frame.id,worldName:'video-deck'});
    const videoRun=async expression=>{
      const {result,exceptionDetails}=await videoSession.send('Runtime.evaluate',{contextId:isolated.executionContextId,expression,returnByValue:true,awaitPromise:true});
      if(exceptionDetails)throw Error(exceptionDetails.exception?.description||exceptionDetails.text);
      return result.value;
    };
    await videoRun(script('protocol')+'\n'+script('youtube-provider')+'\n'+script('player-adapters')+'\nglobalThis.videoProvider=MusicProviderAdapters.create(document,()=>null);void 0');
    const videoSnapshot=await videoRun('videoProvider.capture()');
    assert.equal(videoSnapshot.provider,'YouTube');assert.equal(videoSnapshot.cap.play,true);
    assert.equal(videoSnapshot.rows.length,0);
    const play=await videoRun('videoProvider.perform(MusicProtocol.pack(videoProvider.capture().rev,MusicProtocol.OP.PLAYBACK,1))');
    assert.equal(play.ack.status,'ok',play.ack.detail);
    const paused=await videoRun('videoProvider.perform(MusicProtocol.pack(videoProvider.capture().rev,MusicProtocol.OP.PLAYBACK,0))');
    assert.equal(paused.ack.status,'ok',paused.ack.detail);
    const seek=await videoRun('videoProvider.perform(MusicProtocol.pack(videoProvider.capture().rev,MusicProtocol.OP.SEEK,50))');
    assert.equal(seek.ack.status,'ok',seek.ack.detail);
    assert.ok(Math.abs(await videoPage.evaluate(()=>document.querySelector('video').currentTime)-3)<.2);
    await videoPage.evaluate(()=>{actualVideo='abcdefghij1';});
    assert.equal((await videoRun('videoProvider.capture()')).cap.play,false);
    console.log('Optional YouTube adapter controlled a real isolated-world media element and refused mismatched video identity.');
    await videoPage.close();
  }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
