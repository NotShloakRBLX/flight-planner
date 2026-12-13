// Push only: no fetch handler or page cache, so GitHub Pages updates remain network-first.
self.addEventListener('install',event=>event.waitUntil(self.skipWaiting()));
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()));
function notificationURL(value) {
  const home=new URL(self.registration.scope);
  try {
    const url=new URL(value || './',home);
    return url.origin===home.origin && url.pathname.startsWith(home.pathname) ? url.href : home.href;
  } catch {return home.href;}
}
self.addEventListener('push',event=>{
  let payload={};
  try {payload=event.data?.json() || {};} catch {}
  event.waitUntil(self.registration.showNotification(String(payload.title || 'MSFS Flight Operations').slice(0,100),{
    body:String(payload.body || 'You have a flight notification.').slice(0,250),
    icon:new URL('msfs-flight-operations-avatar.png',self.registration.scope).href,
    tag:String(payload.tag || 'msfs-flight-alert').slice(0,64),
    data:{url:notificationURL(payload.url)}
  }));
});
self.addEventListener('notificationclick',event=>{
  event.notification.close();
  const url=notificationURL(event.notification.data?.url);
  event.waitUntil((async()=>{
    const windows=await self.clients.matchAll({type:'window',includeUncontrolled:true});
    const home=new URL(self.registration.scope);
    const existing=windows.find(client=>{
      const current=new URL(client.url);return current.origin===home.origin && current.pathname.startsWith(home.pathname);
    });
    if(existing) {await existing.navigate(url);return existing.focus();}
    return self.clients.openWindow(url);
  })());
});
