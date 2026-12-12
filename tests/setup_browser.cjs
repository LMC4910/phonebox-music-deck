// The real popup document with isolated extension storage and worker replies.
const {chromium}=require(process.env.PLAYWRIGHT_CORE||'playwright-core');
const assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');
const path=require('node:path');
const {version}=require('../extension/manifest.json');

(async()=>{
  const browser=await chromium.launch({headless:true});
  try{
    const page=await browser.newPage({viewport:{width:360,height:600}});
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.addInitScript(version=>{
      window.messages=[];
      window.chrome={
        runtime:{id:'test',getManifest:()=>({version}),sendMessage:async m=>{
          messages.push(m);
          if(window.fail)return {error:'PhoneBox is unavailable.'};
          if(m.type==='reload')return {pending:true};
          return {};
        }},
        storage:{
          local:{get:async()=>({enabled:true,port:8765,launch:false})},
          session:{get:async()=>({bridgeStatus:'Connected to PhoneBox · Live commands · 30 of 30 covers found, 30 prepared'})},
          onChanged:{addListener(fn){window.storageChange=fn;}}
        }
      };
    },version);
    await page.goto(pathToFileURL(path.resolve('extension/setup.html')).href);
    assert.equal(await page.textContent('#version'),'v'+version);
    for(const width of [360,320,800]){
      await page.setViewportSize({width,height:600});
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth&&
        document.querySelector('#save').getBoundingClientRect().bottom<=innerHeight));
    }
    const launch=page.getByRole('switch',{name:/Launch on resume/});
    await launch.focus();await page.keyboard.press('Space');
    assert.equal(await launch.isChecked(),true);
    await page.fill('#profile','Wrong');
    await page.click('#save');
    assert.equal(await page.evaluate(()=>messages.length),0);
    await page.fill('#profile','Profile 1');
    await page.fill('#port','9090');
    await page.evaluate(()=>storageChange({port:{newValue:1111}},'local'));
    await page.click('#save');
    assert.deepEqual(await page.evaluate(()=>messages[0]),{type:'configure',enabled:true,port:9090,launch:true,profile:'Profile 1'});
    assert.equal(await page.textContent('#save'),'Saved');
    await page.click('#enable');
    assert.equal(await page.textContent('#save'),'Save changes');
    await page.click('#save');
    await page.evaluate(()=>storageChange({bridgeStatus:{newValue:'Connected'}},'session'));
    assert.equal(await page.textContent('#status'),'Sharing disabled.');
    await page.evaluate(()=>window.fail=true);
    await page.click('#enable');await page.click('#save');
    assert.equal(await page.textContent('#status'),'PhoneBox is unavailable.');
    assert.equal(await page.getAttribute('#status','data-state'),'error');
    await page.evaluate(()=>window.fail=false);
    await page.click('#reload');
    assert.equal(await page.evaluate(()=>messages.at(-1).type),'reload');
    assert.deepEqual(errors,[]);
    console.log('Popup passed sizing, keyboard, profile validation, save, disabled sharing, error and reload checks.');
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
