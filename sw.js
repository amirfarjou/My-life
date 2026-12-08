const version='my-life-main-shell-v2';
const root=self.registration.scope;
const sdk='https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.0/dist/umd/supabase.js';
const files=['index.html','device-data.js','offline-store.js','accounting.js?v=business-directory','leitner.js?v=practice-only','garmin-notes.js?v=training-days','training-notebook.js','meeting-minutes.js?v=device','planner-tools.js?v=garmin-1','manifest.webmanifest','icon.svg','offline.html','offline-page.js'].map(x=>new URL(x,root).href);
self.addEventListener('install',e=>e.waitUntil((async()=>{
  const cache=await caches.open(version);
  const savedSDK=await caches.match(sdk);
  await cache.addAll(files.map(url=>new Request(url,{cache:'reload',mode:'cors'})));
  if(savedSDK)await cache.put(sdk,savedSDK);
  else await cache.add(new Request(sdk,{cache:'reload',mode:'cors'}));
  if(!(await (await cache.match(files[0])).text()).includes("from './device-data.js'"))throw Error('App update is still publishing');
  await self.skipWaiting();
})()));
self.addEventListener('activate',e=>e.waitUntil((async()=>{
  for(const name of await caches.keys())if(name!==version&&(name.startsWith('my-life-main-shell-')||name.startsWith('my-life-offline-shell-')))await caches.delete(name);
  await self.clients.claim();
})()));
self.addEventListener('fetch',e=>{
  if(e.request.method!=='GET')return;
  const url=new URL(e.request.url),navigation=e.request.mode==='navigate'&&(url.origin+url.pathname===root||url.origin+url.pathname===files[0]);
  if(!navigation&&!files.includes(url.href)&&url.href!==sdk)return;
  e.respondWith((async()=>{
    const cache=await caches.open(version),key=navigation?files[0]:url.href;
    if(url.href===sdk)return (await cache.match(key))||fetch(e.request);
    try{
      const response=await fetch(navigation?new Request(files[0],{cache:'no-cache'}):new Request(e.request,{cache:'no-cache'}));
      if(!response.ok)throw Error('Unavailable');
      try{await cache.put(key,response.clone())}catch{}return response;
    }catch{ return (await cache.match(key))||Response.error(); }
  })());
});
self.addEventListener('push',event=>{let data={};try{data=event.data?.json()||{}}catch{}event.waitUntil(self.registration.showNotification('MY LIFE',{body:data.body||'زمان یادآوری فعالیت شما رسیده است',tag:data.tag||'life-reminder',data:{url:self.registration.scope}}))});self.addEventListener('notificationclick',event=>{event.notification.close();event.waitUntil(clients.openWindow(self.registration.scope))});