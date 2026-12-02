// Change VERSION à chaque mise à jour de l'appli (et APP_VERSION dans app.js)
var VERSION='v9';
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
    // On garde aussi la version précédente, en secours si la nouvelle copie venait à manquer
    var shells=k.filter(function(n){return /^shell-v\d+$/.test(n)}).sort(function(a,b){return +b.slice(7)- +a.slice(7)});
    var keep=[SHELL].concat(shells.filter(function(n){return n!==SHELL}).slice(0,1));
    return Promise.all(k.filter(function(n){return keep.indexOf(n)<0}).map(function(n){return caches.delete(n)}));
  }).then(function(){return self.clients.claim()}));
});
// Chrome refuse d'afficher une page mise en cache après une redirection : on la recopie
function clean(r){
  if(!r||!r.redirected)return Promise.resolve(r);
  return r.blob().then(function(b){return new Response(b,{status:r.status,statusText:r.statusText,headers:r.headers})});
}
function fromCache(key){
  return caches.open(SHELL).then(function(c){return c.match(key,{ignoreSearch:true})})
    .then(function(hit){return hit||caches.match(key,{ignoreSearch:true})})
    .then(function(hit){return hit||(key==='index.html'?caches.match('./',{ignoreSearch:true}):hit)});
}
var OFFLINE='<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'+
  '<title>Morceaux élèves</title><body style="font-family:system-ui;padding:24px;background:#f6f7f9;color:#1b2430">'+
  '<h1 style="font-size:1.3rem">Morceaux élèves</h1><p>L’appli n’a pas pu s’ouvrir sans réseau.</p>'+
  '<p>Vos données sont toujours dans la tablette. Rouvrez l’appli quand internet revient.</p>'+
  '<p><button onclick="location.reload()" style="font:inherit;padding:10px 16px">Réessayer</button></p></body>';
self.addEventListener('fetch',function(e){
  var req=e.request; if(req.method!=='GET')return;
  var u=new URL(req.url); if(u.origin!==location.origin)return;
  var key=(req.mode==='navigate'||u.pathname.endsWith('/'))?'index.html':req;
  e.respondWith(
    fromCache(key).then(function(hit){return hit&&hit.ok?clean(hit):fetch(req)})
      .catch(function(){return fetch(req)})
      .catch(function(){
        if(req.mode==='navigate')return new Response(OFFLINE,{headers:{'Content-Type':'text/html;charset=utf-8'}});
        return Response.error();
      })
  );
});
