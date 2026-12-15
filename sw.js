const CACHE='ramen-hunter-shell-v3';
const CORE=['/','/manifest.json','/assets/ramen-app-icon.svg'];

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
      .then(keys=>Promise.all(keys.filter(key=>key!==CACHE).map(key=>caches.delete(key))))
      .then(()=>self.clients.claim())
  );
});

self.addEventListener('fetch',event=>{
  const request=event.request;
  const url=new URL(request.url);
  if(request.method!=='GET'||url.origin!==self.location.origin)return;

  if(request.mode==='navigate'){
    event.respondWith(
      fetch(request).then(response=>{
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
