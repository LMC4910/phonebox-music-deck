// Recreate the listing from the real popup and the standalone demo with fixture data.
const {chromium}=require(process.env.PLAYWRIGHT_CORE||'playwright-core');
const path=require('node:path'),fs=require('node:fs');
const {version}=require('../extension/manifest.json');
(async()=>{
  const browser=await chromium.launch();
  try{
    const page=await browser.newPage({viewport:{width:1280,height:800}});
    await page.route('**/*',async r=>{
      const url=new URL(r.request().url());
      if(url.origin!=='http://localhost')return r.abort();
      if(url.pathname==='/')return r.fulfill({contentType:'text/html',body:`<!doctype html><style>
        body{margin:0;background:#202020;display:flex;justify-content:center;align-items:center;gap:96px;height:100vh;font:600 22px system-ui;color:white}
        iframe{display:block;border:none;border-radius:12px;background:#101010;margin-top:16px}
      </style><div>Music Deck in Chrome<iframe width="360" height="570" src="/extension/setup.html"></iframe></div>
      <div>PhoneBox on your phone<iframe width="390" height="680" src="/preview/music-deck-demo.html"></iframe></div>`});
      const file=url.pathname.slice(1);
      if(!['extension/setup.html','extension/setup.js','extension/updates.js','preview/music-deck-demo.html'].includes(file))return r.abort();
      return r.fulfill({path:path.resolve(file)});
    });
    await page.addInitScript(version=>{
      window.chrome={runtime:{getManifest:()=>({version})},storage:{
        local:{get:async()=>({enabled:true,port:8765,autoUpdates:false})},
        session:{get:async()=>({bridgeStatus:'Connected to PhoneBox · Live commands'})},onChanged:{addListener(){}}
      }};
    },version);
    await page.goto('http://localhost/');
    await page.frames()[1].getByText('Connected to PhoneBox',{exact:false}).waitFor({timeout:4000});
    fs.mkdirSync('build/store-art',{recursive:true});
    await page.screenshot({path:'build/store-art/music-deck.png'});
    await page.setViewportSize({width:440,height:280});
    await page.setContent(`<style>body{background:#101010;color:white;display:grid;place-content:center;text-align:center;font:600 38px system-ui;letter-spacing:-1px;margin:0;height:100vh}svg{margin:0 auto 12px}small{font-size:20px;letter-spacing:0;color:#bbb}</style>
      <svg width="88" height="88" viewBox="0 0 32 32"><path d="M6 14v4m5-9v14m5-18v22m5-16v10m5-7v4" stroke="#ff7894" stroke-width="3" stroke-linecap="round"/></svg>Music Deck<small>for PhoneBox</small>`);
    await page.screenshot({path:'build/store-art/tile.png'});
  }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
