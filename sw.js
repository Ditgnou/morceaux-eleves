// Change VERSION à chaque mise à jour de l'appli
var VERSION='v4';
var SHELL='shell-'+VERSION, FONTS='fonts';
var FILES=['./','index.html','style.css','app.js','manifest.webmanifest','icon-192.png','icon-512.png','icon-maskable-512.png'];
self.addEventListener('install',function(e){e.waitUntil(caches.open(SHELL).then(function(c){return c.addAll(FILES.map(function(f){return new Request(f,{cache:'reload'})}))}).then(function(){return self.skipWaiting()}))});
self.addEventListener('activate',function(e){e.waitUntil(caches.keys().then(function(k){return Promise.all(k.filter(function(n){return n!==SHELL&&n!==FONTS}).map(function(n){return caches.delete(n)}))}).then(function(){return self.clients.claim()}))});
function swr(cacheName,req,key){
  return caches.open(cacheName).then(function(c){
    return c.match(key||req).then(function(hit){
      var net=fetch(req).then(function(r){if(r&&(r.ok||r.type==='opaque'))c.put(key||req,r.clone());return r}).catch(function(){return hit});
      return hit||net;
    });
  });
}
self.addEventListener('fetch',function(e){
  var req=e.request; if(req.method!=='GET')return;
  var u=new URL(req.url);
  if(u.origin===location.origin){
    if(req.mode==='navigate'){e.respondWith(swr(SHELL,req,'index.html'));return}
    e.respondWith(swr(SHELL,req,u.pathname.endsWith('/')?'index.html':null));return;
  }
  if(u.hostname==='fonts.googleapis.com'||u.hostname==='fonts.gstatic.com'){e.respondWith(swr(FONTS,req));return}
});
