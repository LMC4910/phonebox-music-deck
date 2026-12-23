// Shared content adapter interface: capture, perform, localAction; optional
// sleepPause, searchCatalog, restorePosition. Origins are explicit and fixed.
globalThis.MusicProviderAdapters=Object.freeze({
  name(url){try{const u=new URL(url);return u.origin==='https://music.youtube.com'?'YouTube Music':
    u.origin==='https://www.youtube.com'&&u.pathname==='/watch'?'YouTube':null;}catch{return null;}},
  create(doc,metadata){
    const name=this.name(doc.location?.href);
    if(name==='YouTube Music'&&typeof createMusicProvider==='function')return createMusicProvider(doc,metadata);
    if(name==='YouTube'&&typeof createYouTubeWebProvider==='function')return createYouTubeWebProvider(doc,metadata);
    return null;
  }
});
