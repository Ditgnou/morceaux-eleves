// Change VERSION à chaque mise à jour de l'appli (et APP_VERSION dans app.js)
var VERSION='v5';
var SHELL='shell-'+VERSION, FONTS='fonts';
var FILES=['./','index.html','style.css','app.js','manifest.webmanifest','icon-192.png','icon-512.png','icon-maskable-512.png'];
// Tous les fichiers d'une version sont téléchargés ensemble, jamais mélangés avec ceux d'une autre version
self.addEventListener('install',function(e){
  e.waitUntil(caches.open(SHELL).then(function(c){
    return c.addAll(FILES.map(function(f){return new Request(f,{cache:'reload'})}));
  }).then(function(){return self.skipWaiting()}));
});
self.addEventListener('activate',function(e){
  e.waitUntil(caches.keys().then(function(k){
    return Promise.all(k.filter(function(n){return n!==SHELL&&n!==FONTS}).map(function(n){return caches.delete(n)}));
  }).then(function(){return self.clients.claim()}));
});
self.addEventListener('fetch',function(e){
  var req=e.request; if(req.method!=='GET')return;
  var u=new URL(req.url);
  if(u.origin===location.origin){
    var key=(req.mode==='navigate'||u.pathname.endsWith('/'))?'index.html':req;
    e.respondWith(caches.open(SHELL).then(function(c){
      return c.match(key,{ignoreSearch:true}).then(function(hit){return hit||fetch(req)});
    }));
    return;
  }
  if(u.hostname==='fonts.googleapis.com'||u.hostname==='fonts.gstatic.com'){
    e.respondWith(caches.open(FONTS).then(function(c){
      return c.match(req).then(function(hit){
        var net=fetch(req).then(function(r){if(r&&(r.ok||r.type==='opaque'))c.put(req,r.clone());return r}).catch(function(){return hit});
        return hit||net;
      });
    }));
  }
});
