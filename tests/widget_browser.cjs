// Developer-only browser checks with a local demo and a simulated PhoneBox feed.
const assert=require('node:assert/strict');
const {chromium}=require(process.env.PLAYWRIGHT_CORE||'playwright-core');
const {pathToFileURL}=require('node:url');
const path=require('node:path');
const {compareScreenshots}=require('./visual_compare.cjs');
(async()=>{
  // Use software rendering and consistent text rasterization for the visual
  // restore comparison. Default GPU compositing varied two antialiased SVG
  // edge pixels on the CI runner, despite identical geometry. Keep the
  // global pixel-difference threshold strict; see the narrowly bounded SVG exception.
  const browser=await chromium.launch({headless:true,args:['--disable-gpu','--disable-lcd-text','--disable-font-subpixel-positioning']});
  try {
    const page=await browser.newPage({hasTouch:true,isMobile:true});
    const errors=[];
    page.on('pageerror',e=>errors.push(String(e)));
    await page.goto(pathToFileURL(path.resolve('preview/music-deck-demo.html')).href);
    for(const [width,height] of [[390,844],[844,390],[320,658],[740,360],[375,667],[412,915]]){
      await page.setViewportSize({width,height});
      const metrics=await page.evaluate(()=>{
        const list=document.querySelector('#items');
        const top=()=>document.querySelector('#play').getBoundingClientRect().top;
        const before=top();
        list.scrollTop=list.scrollHeight;
        const moved=before!==top();
        list.scrollTop=0;
        return {overflow:document.documentElement.scrollWidth>innerWidth||list.scrollWidth>list.clientWidth,
          height:list.clientHeight,clipped:list.getBoundingClientRect().bottom>innerHeight+1,moved,
          art:document.querySelectorAll('.thumb:not([hidden])').length};
      });
      console.log(width,height,metrics);
      if(process.env.SCREENSHOTS)await page.screenshot({path:'build/preview-'+width+'.png'});
      assert.ok(metrics.height>60&&!metrics.overflow&&!metrics.moved&&!metrics.clipped);
      assert.equal(metrics.art,6);
    }
    await page.setViewportSize({width:390,height:844});
    async function standardView(name){
      await page.mouse.move(0,0);
      await page.evaluate(async()=>{
        document.activeElement?.blur();document.querySelector('#items').scrollTop=0;
        window.scrollTo(0,0);await document.fonts.ready;
        await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
      });
      await page.waitForFunction(()=>[...document.images].every(img=>img.complete));
      assert.equal(await page.locator('#deckRoot').getAttribute('data-layout'),'standard');
      return page.screenshot({animations:'disabled',caret:'hide',
        ...(process.env.SCREENSHOTS?{path:'build/preview-standard-'+name+'.png'}:{})});
    }
    const standardBefore=await standardView('before');
    const markBefore=await page.locator('.brand .mark').evaluate(el=>{const {x,y,width,height}=el.getBoundingClientRect();return {x,y,width,height};});
    // Verify every layout remains reachable and can be reversed at actual
    // phone sizes. Capture optional visual review artifacts.
    for(const layout of ['compact','full','landscape','artwork','standard']){
      await page.setViewportSize(layout==='landscape'?{width:844,height:390}:{width:390,height:844});
      await page.locator('#appearance').tap();
      await page.locator('#layoutSelect').selectOption(layout);
      await page.locator('#appearanceSave').tap();
      await page.locator('#appearanceClose').tap();
      const metric=await page.evaluate(()=>({
        layout:document.querySelector('#deckRoot').dataset.layout,
        overflow:document.documentElement.scrollWidth>innerWidth,
        queue:getComputedStyle(document.querySelector('.queue')).display,
        settings:document.querySelector('#appearance').getBoundingClientRect().right<=innerWidth,
        play:document.querySelector('#play').getBoundingClientRect().height
      }));
      assert.equal(metric.layout,layout);assert.equal(metric.overflow,false);assert.equal(metric.settings,true);assert.ok(metric.play>=40);
      if(layout==='full'||layout==='artwork')assert.equal(metric.queue,'none');
      if(process.env.SCREENSHOTS)await page.screenshot({path:'build/preview-layout-'+layout+'.png'});
    }
    const standardRestored=await standardView('restored');
    const markAfter=await page.locator('.brand .mark').evaluate(el=>{const {x,y,width,height}=el.getBoundingClientRect();return {x,y,width,height};});
    assert.deepEqual(markAfter,markBefore,'Brand SVG geometry changed after restoring appearance');
    await compareScreenshots(page,standardBefore,standardRestored,'Standard layout screenshot changed after restoring appearance',markBefore);
    for(const id of ['seek','volume']){
      const control=page.locator('#'+id);
      assert.equal(await control.evaluate(el=>getComputedStyle(el.parentElement,'::after').backgroundImage),'none');
      for(const value of [0,57,100]){
        const result=await control.evaluate((el,value)=>{
          el.value=String(value);
          el.dispatchEvent(new Event('input',{bubbles:true}));
          return el.parentElement.style.getPropertyValue('--pos');
        },value);
        assert.equal(result,value+'%');
      }
    }
    // The discovery view has stable navigation and a compact player.
    // All expanded playback actions remain reachable in one tap.
    await page.reload();
    await page.locator('#catalogToggle').tap();
    await page.locator('#catalogQuery').fill('a');
    await page.locator('#catalogSubmit').tap();
    await page.waitForFunction(()=>document.querySelectorAll('#catalogResults li').length>=4);
    for(const [width,height] of [[320,658],[390,844],[740,360]]){
      await page.setViewportSize({width,height});
      const catalog=await page.evaluate(()=>{
        const list=document.querySelector('#catalogResults'),row=list.querySelector('li');
        const buttons=[...row.querySelectorAll('button')];
        return {view:document.querySelector('#deckRoot').dataset.view,overflow:document.documentElement.scrollWidth>innerWidth,
          listHeight:list.clientHeight,compact:document.querySelector('#deckRoot').dataset.browseExpanded==='false',
          actions:buttons.every(b=>b.getBoundingClientRect().width>=44&&b.getBoundingClientRect().height>=44),
          oneRow:buttons.every(b=>Math.abs(b.getBoundingClientRect().top-buttons[0].getBoundingClientRect().top)<1)};
      });
      assert.equal(catalog.view,'catalog');assert.equal(catalog.overflow,false);assert.ok(catalog.listHeight>60);
      assert.ok(catalog.compact&&catalog.actions&&catalog.oneRow);
      if(process.env.SCREENSHOTS)await page.screenshot({path:'build/preview-catalog-'+width+'.png'});
    }
    await page.setViewportSize({width:390,height:844});
    assert.equal(await page.locator('#volume').isVisible(),false);
    await page.locator('#browseExpand').tap();
    assert.equal(await page.locator('#volume').isVisible(),true);
    await page.locator('#trackOptions').tap();
    assert.equal(await page.locator('#radioTrack').isVisible(),true);
    assert.equal(await page.locator('#sleepSet').isVisible(),true);
    if(process.env.SCREENSHOTS)await page.screenshot({path:'build/preview-playback-options.png'});
    await page.locator('#optionsClose').tap();
    await page.locator('#browseExpand').tap();
    const oldCount=await page.evaluate(()=>window.phonebox.data.push.music_deck_v2.data.queueTotal);
    await page.locator('#catalogResults li').nth(1).locator('[data-action=add]').tap();
    await page.waitForFunction(n=>window.phonebox.data.push.music_deck_v2.data.queueTotal===n+1,oldCount);
    await page.locator('#catalogResults li').nth(1).locator('[data-action=play]').tap();
    await page.waitForFunction(()=>window.phonebox.data.push.music_deck_v2.data.playback==='playing');
    await page.locator('#queueToggle').tap();
    assert.equal(await page.locator('#search').isVisible(),true);
    assert.equal(await page.locator('#volume').isVisible(),true);
    await page.reload();
    await page.fill('#search','lake');
    await page.getByRole('button',{name:'Play Neon Bloom next'}).tap();
    await page.waitForFunction(()=>document.querySelector('li')?.dataset.index==='1');
    await page.fill('#search','');
    await page.locator('li').nth(1).locator('.more').tap();
    const remove=page.locator('li').nth(1).locator('.remove');
    await remove.tap();
    assert.equal(await remove.textContent(),'Yes?');
    await remove.tap();
    await page.waitForFunction(()=>document.querySelectorAll('li').length===5);
    await page.goto(pathToFileURL(path.resolve('preview/music-deck-demo.html')).href+'?queue=71');
    await page.locator('#later').tap();
    await page.waitForFunction(()=>document.querySelector('#qCaption').textContent==='Tracks 31–59 of 71');
    for(const [width,height] of [[320,658],[390,844],[740,360]]){
      await page.setViewportSize({width,height});
      const result=await page.evaluate(()=>{
        const list=document.querySelector('#items'),marker=list.querySelector('[aria-current=true]');
        list.scrollTop=list.scrollHeight;
        return {stuck:Math.abs(marker.getBoundingClientRect().top-list.getBoundingClientRect().top)<2,
          badge:marker.querySelector('.now-tag')?.textContent,overflow:document.documentElement.scrollWidth>innerWidth,
          controls:document.querySelector('#pager').getBoundingClientRect().right<innerWidth};
      });
      assert.deepEqual(result,{stuck:true,badge:'Current · 1 of 71',overflow:false,controls:true});
    }
    await page.locator('#later').tap();
    await page.waitForFunction(()=>document.querySelector('#qCaption').textContent==='Tracks 60–71 of 71');
    await page.locator('li').nth(1).locator('.play-next').tap();
    await page.waitForFunction(()=>document.querySelectorAll('li')[1]?.textContent.includes('· 60'));
    await page.goto(pathToFileURL(path.resolve('preview/music-deck-demo.html')).href+'?autoplay=1');
    assert.equal(await page.locator('li').count(),30);
    const auto=page.locator('li').nth(6);
    assert.match(await auto.locator('.subtitle').textContent(),/^Autoplay · /);
    assert.equal(await auto.locator('.more,.handle,.play-next').count(),0);
    await auto.locator('.label').tap();
    await page.waitForFunction(()=>document.querySelector('.now-tag')?.textContent==='Current · 7 of 40');
    assert.equal(await page.locator('li').count(),30);
    await page.addInitScript(()=>{
      window.phonebox={on(type,fn){if(type==='push')window.push=fn;},run(){throw Error('Unexpected command');}};
    });
    await page.goto(pathToFileURL(path.resolve('widget/music-deck.html')).href);
    await page.evaluate(()=>{
      window.playing=()=>push({music_deck_v2:{data:{schema:2,state:'ready',rev:5,observedAt:Date.now(),
        playback:'playing',position:32,duration:125,track:{title:'Song'},cap:{play:true},rows:[{title:'Song',current:true}]}}});
      playing();
    });
    assert.equal(await page.textContent('#badge'),'Playing');
    await page.evaluate(()=>{
      window.firstRow=document.querySelector('li');
      window.frames=[];
      new MutationObserver(()=>frames.push(document.querySelector('#badge').textContent))
        .observe(document.querySelector('#badge'),{childList:true});
      push({});push({otherWidget:{data:{}}});
    });
    await page.waitForTimeout(1600);
    assert.equal(await page.evaluate(()=>document.querySelector('li')===firstRow),true);
    assert.deepEqual(await page.evaluate(()=>frames),[]);
    assert.equal(await page.textContent('#badge'),'Playing');
    await page.evaluate(()=>{
      window.timeSample=(serial,position,duration,clockSource)=>push({music_deck_v2:{data:{
        schema:2,state:'ready',rev:serial,trackSerial:serial,observedAt:Date.now(),
        playback:'playing',position,duration,clockSource,track:{title:'Repeat'},cap:{play:true,seek:clockSource!=='pending'},
        rows:[{title:'Repeat',current:true}]
      }}});
      timeSample(11,205.5,206,'player');
      timeSample(12,0,0,'pending');
    });
    await page.waitForTimeout(1700);
    assert.equal(await page.textContent('#at'),'0:00');
    assert.equal(await page.isDisabled('#seek'),true);
    assert.equal(await page.textContent('#badge'),'Playing');
    await page.evaluate(()=>timeSample(12,2,193,'player'));
    assert.equal(await page.textContent('#at'),'0:02');
    assert.equal(await page.textContent('#duration'),'3:13');
    assert.equal(await page.isEnabled('#seek'),true);
    console.log('Delayed song timer stayed at zero, then resumed with the new duration.');
    await page.evaluate(()=>push({music_deck_v2:{data:{schema:2,state:'offline',observedAt:Date.now(),canWake:true}}}));
    assert.equal(await page.textContent('#badge'),'Standby');
    assert.equal(await page.locator('li').count(),0);
    await page.evaluate(()=>playing());
    assert.equal(await page.textContent('#play'),'Pause');
    await page.waitForFunction(()=>document.querySelector('#badge').textContent==='Standby',null,{timeout:9500});
    assert.equal(await page.textContent('#play'),'Resume music');
    assert.equal(await page.textContent('#at'),'0:00');
    assert.equal(await page.locator('li').count(),0);
    console.log('Phone widget cleared playback after both explicit player closure and loss of feed.');
    assert.deepEqual(errors,[]);
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
