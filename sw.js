const CACHE='ramen-hunter-shell-v16';
const CORE=['/','/hunter.html','/manifest.json','/assets/ramen-app-icon.svg','/hunter.html','/assets/01_Rookie.png','/assets/tanuki-originals-8.webp',...['ramen','hoodie','music','street','cap','onsen','sakura','summer'].map(name=>`/assets/profile-avatars/${name}.svg`)];

self.addEventListener('install',event=>{
  event.waitUntil(
    caches.open(CACHE)
      .then(cache=>cache.addAll(CORE))
      .then(()=>self.skipWaiting())
  );
});

self.addEventListener('activate',event=>{
  event.waitUntil(
    caches.keys()
      .then(keys=>Promise.all(keys.filter(key=>key!==CACHE&&key!=='ramen-hunter-photos-v1').map(key=>caches.delete(key))))
      .then(()=>self.clients.claim())
  );
});

self.addEventListener('fetch',event=>{
  const request=event.request;
  const url=new URL(request.url);
  if(request.method!=='GET')return;

  // Cache public Ramen Hunter photos on each device so repeat visits do not
  // request the same immutable photo from Supabase Storage again.
  const isRamenPhoto=url.origin==='https://qyibdzjevcwxlofvtrdd.supabase.co' &&
    url.pathname.startsWith('/storage/v1/object/public/ramen-photos/');
  if(isRamenPhoto){
    event.respondWith((async()=>{
      const cache=await caches.open('ramen-hunter-photos-v1');
      const cached=await cache.match(request);
      if(cached)return cached;
      const response=await fetch(request);
      if(response.ok&&response.type!=='opaque')await cache.put(request,response.clone());
      return response;
    })());
    return;
  }

  if(url.origin!==self.location.origin)return;

  if(request.mode==='navigate'){
    // Admin pages must always come from the latest deployment.
    // Do not let an installed Android PWA reopen a stale cached admin form.
    if(url.pathname==='/admin.html'){
      event.respondWith(
        fetch(new Request(request,{cache:'no-store'})).catch(()=>
          new Response('ต้องเชื่อมต่ออินเทอร์เน็ตเพื่อเปิดหน้าผู้ดูแล กรุณาลองใหม่อีกครั้ง',{status:503,headers:{'Content-Type':'text/plain; charset=utf-8'}})
        )
      );
      return;
    }
    event.respondWith(
      fetch(new Request(request,{cache:'no-store'})).then(response=>{
        if(response.ok){
          const copy=response.clone();
          const cacheKey=request.url===self.location.origin+'/'?'/':request;
          caches.open(CACHE).then(cache=>cache.put(cacheKey,copy));
        }
        return response;
      }).catch(async()=>{
        // Never replace a failed in-app navigation with the home page.
        // That fallback discarded the page/modal the user was returning to.
        const exact=await caches.match(request);
        if(exact)return exact;
        return new Response('เชื่อมต่ออินเทอร์เน็ตไม่ได้ กรุณาลองใหม่อีกครั้ง',{status:503,headers:{'Content-Type':'text/plain; charset=utf-8'}});
      })
    );
    return;
  }

  event.respondWith(
    fetch(request).catch(async()=>{
      const cached=await caches.match(request);
      if(cached)return cached;
      throw new Error('Network request failed');
    })
  );
});
