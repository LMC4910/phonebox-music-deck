// Narrow main-world read: obtain the actual active player's video identity.
// No page data, account metadata or commands are passed across this boundary.
(()=>{
  if(location.origin!=='https://www.youtube.com'||globalThis.musicDeckYouTubeIdentity)return;
  globalThis.musicDeckYouTubeIdentity=true;
  document.addEventListener('music-deck-read-youtube',()=>{
    try{
      if(location.pathname!=='/watch')return;
      const video=document.querySelector('#movie_player')?.getVideoData?.().video_id;
      if(typeof video==='string'&&/^[A-Za-z0-9_-]{11}$/.test(video))
        document.dispatchEvent(new CustomEvent('music-deck-youtube-identity',{detail:video}));
    }catch{}
  });
})();
