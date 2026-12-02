const offlineCache='my-life-offline-shell-v1';
const offlineFiles=['offline.html','offline-page.js','offline-store.js'].map(file=>new URL(file,self.registration.scope).href);
self.addEventListener('install',event=>event.waitUntil((async()=>{
  const cache=await caches.open(offlineCache);
  await cache.addAll(offlineFiles.map(url=>new Request(url,{cache:'reload'})));
  await self.skipWaiting();
})()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
  for(const key of await caches.keys())if(key.startsWith('my-life-offline-shell-')&&key!==offlineCache)await caches.delete(key);
  await self.clients.claim();
})()));
self.addEventListener('fetch',event=>{
  const req=event.request;if(req.method!=='GET')return;
  const url=new URL(req.url);url.search='';url.hash='';
  const scope=self.registration.scope,entry=url.href===scope||url.href===scope+'index.html';
  if(offlineFiles.includes(url.href)){
    event.respondWith(caches.open(offlineCache).then(async cache=>(await cache.match(url.href))||fetch(req)));return;
  }
  if(req.mode==='navigate'&&entry){
    event.respondWith((async()=>{
      try{const response=await fetch(req);if(response.status<500)return response}catch{}
      return (await (await caches.open(offlineCache)).match(offlineFiles[0]))||Response.error();
    })());
  }
});
self.addEventListener('push',event=>{let data={};try{data=event.data?.json()||{}}catch{}event.waitUntil(self.registration.showNotification('MY LIFE',{body:data.body||'زمان یادآوری فعالیت شما رسیده است',tag:data.tag||'life-reminder',data:{url:self.registration.scope}}))});self.addEventListener('notificationclick',event=>{event.notification.close();event.waitUntil(clients.openWindow(self.registration.scope))});