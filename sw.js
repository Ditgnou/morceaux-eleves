// Change VERSION à chaque mise à jour de l'appli (et APP_VERSION dans app.js)
var VERSION='v8';
var SHELL='shell-'+VERSION;
var FILES=['./','index.html','style.css','app.js','manifest.webmanifest','icon-192.png','icon-512.png','icon-maskable-512.png'];
// Tous les fichiers d'une version sont téléchargés ensemble, jamais mélangés avec ceux d'une autre version
self.addEventListener('install',function(e){
  e.waitUntil(caches.open(SHELL).then(function(c){
    return c.addAll(FILES.map(function(f){return new Request(f,{cache:'reload'})}));
  }).then(function(){return self.skipWaiting()}));
});
self.addEventListener('activate',function(e){
  e.waitUntil(caches.keys().then(function(k){
    return Promise.all(k.filter(function(n){return n!==SHELL}).map(function(n){return caches.delete(n)}));
  }).then(function(){return self.clients.claim()}));
});
// Chrome refuse d'afficher une page mise en cache après une redirection : on la recopie
function clean(r){
  if(!r||!r.redirected)return Promise.resolve(r);
  return r.blob().then(function(b){return new Response(b,{status:r.status,statusText:r.statusText,headers:r.headers})});
}
function fromCache(key){
  return caches.open(SHELL).then(function(c){return c.match(key,{ignoreSearch:true})})
    .then(function(hit){return hit||caches.match(key,{ignoreSearch:true})});
}
self.addEventListener('fetch',function(e){
  var req=e.request; if(req.method!=='GET')return;
  var u=new URL(req.url); if(u.origin!==location.origin)return;
  var key=(req.mode==='navigate'||u.pathname.endsWith('/'))?'index.html':req;
  e.respondWith(
    fromCache(key).then(function(hit){return hit&&hit.ok?clean(hit):fetch(req)})
      .catch(function(){return fetch(req)})
  );
});
