(function(){
'use strict';
var KEY='morceaux.state.v1';

/* ---------- État local ---------- */
// snap = dernière copie du Sheet (tableau brut de lignes), ops = modifications pas encore envoyées
var st={snap:null,ops:[],lastSync:0,url:'',cle:''};
function load(){try{var s=JSON.parse(localStorage.getItem(KEY));if(s&&typeof s==='object')st=Object.assign(st,s)}catch(e){}}
function save(){try{localStorage.setItem(KEY,JSON.stringify(st))}catch(e){}}
load();
if(navigator.storage&&navigator.storage.persist)navigator.storage.persist().catch(function(){});

/* ---------- Outils grille ---------- */
function T(v){return v==null?'':String(v).trim()}
function blank(row){return !row||!T(row[0])}
function clone(g){return g.map(function(r){return (r||[]).slice()})}
function findStudent(g,name){var n=T(name).toLowerCase();for(var i=1;i<g.length;i++)if(T(g[i]&&g[i][0]).toLowerCase()===n)return i;return -1}
function yearCol(g,y){var h=g[0]||[];for(var c=1;c<h.length;c++)if(T(h[c])===y)return c;return -1}
function uid(){return Date.now().toString(36)+Math.random().toString(36).slice(2,8)}

/* Applique une modification à la grille g (affichage local).
   Le script du Sheet applique la même logique côté serveur. */
function applyOp(g,op){
  if(!g.length)g.push(['Élève']);
  if(op.type==='session'){
    var r=findStudent(g,op.name), c=yearCol(g,op.y);
    if(r<0||c<0)return 'missing';
    var old=g[r][c]==null?'':String(g[r][c]);
    while(g[r].length<=c)g[r].push('');
    g[r][c]=T(old)?old.replace(/\s+$/,'')+'\n'+op.line:op.line;
    return 'applied';
  }
  if(op.type==='student'){
    if(findStudent(g,op.name)>=0)return 'done';
    var idx;
    if(op.pos==='first')idx=1;
    else if(op.pos==='after'){var a=findStudent(g,op.ref);idx=a>=0?a+1:g.length}
    else idx=g.length;
    g.splice(idx,0,[op.name]);
    return 'applied';
  }
  if(op.type==='year'){
    if(yearCol(g,op.y)>=0)return 'done';
    g.forEach(function(row){if(!row.length)row.push('');row.splice(1,0,'')});
    g[0][1]=op.y;
    return 'applied';
  }
  if(op.type==='move'){
    var s=findStudent(g,op.name); if(s<0)return 'missing';
    var row=g[s], g2=g.slice(0,s).concat(g.slice(s+1)), d;
    if(op.after==null)d=1;
    else{
      var a2=findStudent(g2,op.after); if(a2<0)return 'missing';
      d=a2+1;
      if(op.afterSep)while(d<g2.length&&blank(g2[d]))d++;
    }
    g2.splice(d,0,row); g.length=0; Array.prototype.push.apply(g,g2);
    return 'applied';
  }
  return 'done';
}
function view(){
  var g=clone((st.snap&&st.snap.rows)||[['Élève']]);
  st.ops.forEach(function(op){applyOp(g,op)});
  return g;
}

/* ---------- Lecture des cellules ---------- */
var RX=/^\s*(\d{1,2})\s*(?:\/{1,2}|:)\s*(\d{1,2})(?!\d)\s*([\s\S]*)$/;
function parseItem(line,y){
  var m=RX.exec(line),sy=2000+parseInt(y.slice(0,2),10);
  if(m){var d=+m[1],mo=+m[2];
    if(d>=1&&d<=31&&mo>=1&&mo<=12){var yr=mo>=9?sy:sy+1;
      return {d:yr+'-'+('0'+mo).slice(-2)+'-'+('0'+d).slice(-2),t:m[3].trim(),raw:line}}}
  return {d:null,t:line.trim(),raw:line};
}
function model(g){
  var hdr=(g[0]||[]).slice(1).map(T), years=[], cols=[], out=[];
  hdr.forEach(function(y,k){if(y&&/^\d\d\/\d\d$/.test(y)){years.push(y);cols.push(k+1)}});
  for(var i=1;i<g.length;i++){
    var r=g[i]||[], n=T(r[0]);
    if(!n){
      var last=out[out.length-1];
      if(last&&last.sep)last.last=i; else if(last)out.push({sep:true,row:i,last:i});
      continue;
    }
    var ys={};
    years.forEach(function(y,k){
      var c=r[cols[k]]; if(!T(c))return;
      var items=String(c).split('\n').map(T).filter(Boolean).map(function(l){return parseItem(l,y)});
      var a=items.filter(function(x){return x.d}).sort(function(p,q){return p.d<q.d?-1:p.d>q.d?1:0});
      ys[y]=a.concat(items.filter(function(x){return !x.d}));
    });
    out.push({name:n,row:i,years:ys});
  }
  while(out.length&&out[out.length-1].sep)out.pop();
  return {years:years,students:out};
}

/* ---------- Affichage ---------- */
var $=function(id){return document.getElementById(id)};
var thead=document.querySelector('#t thead'), tbody=document.querySelector('#t tbody');
var panel=$('panel'), list=$('list'), form=$('form'), sform=$('sform'), yform=$('yform'), rform=$('rform');
var data=null, cur=null;
function el(tag,cls,txt){var e=document.createElement(tag);if(cls)e.className=cls;if(txt!=null)e.textContent=txt;return e}
function fmt(iso){var p=iso.split('-');return p[2]+'/'+p[1]}
function setMsg(e,t,err){e.textContent=t||'';e.className='msg'+(err?' err':'')}
function students(){return data.students.filter(function(s){return !s.sep})}
function pendingLines(name,y){
  var out={};
  st.ops.forEach(function(o){if(o.type==='session'&&o.y===y&&T(o.name).toLowerCase()===T(name).toLowerCase())out[T(o.line)]=1});
  return out;
}

function render(){
  data=model(view());
  thead.textContent=''; tbody.textContent='';
  var tr=el('tr'); tr.appendChild(el('th',null,'Élève'));
  data.years.forEach(function(y){tr.appendChild(el('th',null,y))});
  thead.appendChild(tr);
  var n=0;
  data.students.forEach(function(s){
    var r=el('tr'); r.dataset.row=s.row;
    if(s.sep){r.className='sep';r.dataset.last=s.last;var td=el('td');td.colSpan=data.years.length+1;r.appendChild(td);tbody.appendChild(r);return}
    if(n%2===1)r.className='alt'; n++;
    var th=el('th'); th.scope='row';
    var nm=el('div','nm'), g=el('span','grip','⋮⋮');
    g.setAttribute('aria-label','Déplacer '+s.name);
    g.addEventListener('pointerdown',function(e){startDrag(e,s,r)});
    nm.appendChild(g); nm.appendChild(el('span',null,s.name)); th.appendChild(nm); r.appendChild(th);
    data.years.forEach(function(y){
      var td=el('td');
      if((s.years[y]||[]).length){
        var b=el('button','c'); b.type='button'; b.appendChild(el('i'));
        b.setAttribute('aria-label',s.name+', '+y);
        b._s=s; b._y=y;
        b.addEventListener('click',function(){openCell(b._s,y,b)});
        td.appendChild(b);
      }
      r.appendChild(td);
    });
    tbody.appendChild(r);
  });
  $('sub').textContent=n?n+' élève'+(n>1?'s':''):'';
  if(cur&&cur.y){
    var found=null;
    Array.prototype.forEach.call(tbody.querySelectorAll('.c'),function(b){if(b._s.name===cur.name&&b._y===cur.y)found=b});
    if(found){found.classList.add('sel');cur.btn=found;if(form.hidden)fillList(found._s,cur.y)}
    else if(form.hidden)closePanel();
  }
}
function fillList(s,y){
  var items=s.years[y]||[], wait=pendingLines(s.name,y);
  $('pt').textContent=s.name; $('ps').textContent='Année '+y;
  list.textContent='';
  items.forEach(function(it){
    var li=el('li',wait[T(it.raw)]?'wait':null);
    li.appendChild(el('span','d'+(it.d?'':' nd'),it.d?fmt(it.d):'—'));
    li.appendChild(el('span','t',it.t)); list.appendChild(li);
  });
  list.scrollTop=list.scrollHeight;
}
function showPanel(){panel.hidden=false;document.body.classList.add('open')}
function hideForms(){form.hidden=true;sform.hidden=true;yform.hidden=true;rform.hidden=true}
function openCell(s,y,b){
  if(cur&&cur.btn)cur.btn.classList.remove('sel');
  cur={name:s.name,y:y,btn:b}; b.classList.add('sel');
  hideForms(); list.hidden=false; $('add').hidden=false;
  fillList(s,y); showPanel();
  b.scrollIntoView({block:'nearest',inline:'nearest'});
}
function closePanel(){
  panel.hidden=true; document.body.classList.remove('open'); hideForms();
  if(cur&&cur.btn)cur.btn.classList.remove('sel'); cur=null;
}
function openHeaderMode(title){
  if(cur&&cur.btn)cur.btn.classList.remove('sel'); cur=null;
  hideForms(); list.hidden=true; $('add').hidden=true;
  $('pt').textContent=title; $('ps').textContent=''; showPanel();
}
$('close').addEventListener('click',closePanel);
document.addEventListener('keydown',function(e){if(e.key==='Escape')closePanel()});
document.addEventListener('click',function(e){
  if(panel.hidden)return;
  var t=e.target; if(!t||!t.closest)return;
  if(t.closest('#panel')||t.closest('.c')||t.closest('.hbtn'))return;
  closePanel();
});

/* ---------- Ajouter une séance ---------- */
function todayIso(){var t=new Date();return t.getFullYear()+'-'+('0'+(t.getMonth()+1)).slice(-2)+'-'+('0'+t.getDate()).slice(-2)}
function schoolYear(iso){var y=+iso.slice(0,4),m=+iso.slice(5,7),a=m>=9?y:y-1;return ('0'+a%100).slice(-2)+'/'+('0'+(a+1)%100).slice(-2)}
function openSeance(name,inPanel){
  var fs=$('fs'); fs.textContent='';
  students().forEach(function(s){var o=el('option',null,s.name);o.value=s.name;fs.appendChild(o)});
  if(!fs.options.length){if(!inPanel)openHeaderMode('Ajouter une séance');list.hidden=true;$('add').hidden=true;$('ps').textContent='Aucun élève pour le moment.';return}
  if(name)fs.value=name;
  $('fd').value=todayIso(); $('ft').value=''; setMsg($('msg'),'');
  form.hidden=false; list.hidden=true; $('add').hidden=true;
  $('ft').focus();
}
$('addX').addEventListener('click',function(){openHeaderMode('Ajouter une séance');openSeance(null,false)});
$('add').addEventListener('click',function(){if(cur)openSeance(cur.name,true)});
$('cancel').addEventListener('click',function(){
  if(cur&&cur.btn){form.hidden=true;list.hidden=false;$('add').hidden=false;setMsg($('msg'),'')}else closePanel();
});
form.addEventListener('submit',function(e){
  e.preventDefault();
  var txt=$('ft').value.replace(/\s*\n\s*/g,' ').trim(), dv=$('fd').value, name=$('fs').value;
  if(!dv){setMsg($('msg'),'Choisissez la date.',true);return}
  if(!txt){setMsg($('msg'),'Écrivez le morceau.',true);return}
  var y=schoolYear(dv);
  if(data.years.indexOf(y)<0){setMsg($('msg'),'Ajoutez d’abord l’année '+y+'.',true);return}
  addOp({type:'session',name:name,y:y,line:dv.slice(8,10)+'/'+dv.slice(5,7)+' '+txt});
  var s=students().filter(function(x){return x.name===name})[0];
  cur={name:name,y:y,btn:null}; form.hidden=true; list.hidden=false; $('add').hidden=false;
  render(); if(s){var nb=null;Array.prototype.forEach.call(tbody.querySelectorAll('.c'),function(b){if(b._s.name===name&&b._y===y)nb=b});if(nb)openCell(nb._s,y,nb)}
});

/* ---------- Ajouter un élève ---------- */
$('addS').addEventListener('click',function(){
  openHeaderMode('Ajouter un élève');
  var sp=$('sp'); sp.textContent='';
  function opt(v,t){var o=el('option',null,t);o.value=v;sp.appendChild(o)}
  opt('end','À la fin'); opt('first','En premier');
  students().forEach(function(s){opt('n:'+s.name,'Après '+s.name)});
  $('sn').value=''; setMsg($('smsg'),''); sform.hidden=false; $('sn').focus();
});
sform.addEventListener('submit',function(e){
  e.preventDefault();
  var name=$('sn').value.replace(/\s+/g,' ').trim(), pos=$('sp').value;
  if(!name){setMsg($('smsg'),'Écrivez le nom.',true);return}
  if(students().some(function(s){return s.name.toLowerCase()===name.toLowerCase()})){setMsg($('smsg'),'Cet élève existe déjà.',true);return}
  var op={type:'student',name:name,pos:pos.indexOf('n:')===0?'after':pos};
  if(op.pos==='after')op.ref=pos.slice(2);
  addOp(op); closePanel();
});

/* ---------- Ajouter une année ---------- */
function nextYear(){
  var y=data.years[0]; if(!y)return schoolYear(todayIso());
  var a=(parseInt(y.slice(0,2),10)+1)%100;
  return ('0'+a).slice(-2)+'/'+('0'+(a+1)%100).slice(-2);
}
$('addY').addEventListener('click',function(){
  openHeaderMode('Ajouter une année'); $('yn').value=nextYear(); setMsg($('ymsg'),''); yform.hidden=false; $('yn').focus();
});
yform.addEventListener('submit',function(e){
  e.preventDefault();
  var y=$('yn').value.trim(), m=/^(\d\d)\/(\d\d)$/.exec(y);
  if(!m||(parseInt(m[1],10)+1)%100!==parseInt(m[2],10)){setMsg($('ymsg'),'Écrivez l’année comme 27/28.',true);return}
  if(data.years.indexOf(y)>=0){setMsg($('ymsg'),'Cette année existe déjà.',true);return}
  addOp({type:'year',y:y}); closePanel();
});

/* ---------- Déplacer un élève ---------- */
var drag=null;
function clearMarks(){Array.prototype.forEach.call(tbody.rows,function(r){r.classList.remove('drop-above','drop-below')})}
function startDrag(e,s,tr){
  e.preventDefault(); drag={s:s,tr:tr,target:null,side:null,h:e.currentTarget};
  tr.classList.add('dragging');
  try{drag.h.setPointerCapture(e.pointerId)}catch(x){}
  drag.h.addEventListener('pointermove',onMove); drag.h.addEventListener('pointerup',onUp); drag.h.addEventListener('pointercancel',onCancel);
}
function onMove(e){
  if(!drag)return;
  var gw=$('gw'), rc=gw.getBoundingClientRect();
  if(e.clientY<rc.top+50)gw.scrollTop-=14; else if(e.clientY>rc.bottom-50)gw.scrollTop+=14;
  var t=document.elementFromPoint(e.clientX,e.clientY), r=t&&t.closest?t.closest('tbody tr'):null;
  clearMarks(); drag.target=null;
  if(!r||r.dataset.row==null)return;
  var b=r.getBoundingClientRect(), side=(e.clientY<b.top+b.height/2)?'above':'below';
  drag.target=r; drag.side=side; r.classList.add('drop-'+side);
}
function endDrag(){
  var h=drag.h;
  h.removeEventListener('pointermove',onMove); h.removeEventListener('pointerup',onUp); h.removeEventListener('pointercancel',onCancel);
  clearMarks(); drag.tr.classList.remove('dragging');
  var d=drag; drag=null; return d;
}
function onCancel(){if(drag)endDrag()}
function onUp(){
  if(!drag)return;
  var d=endDrag(); if(!d.target)return;
  var g=view(), s=d.s.row, r=d.target;
  // P = position d'insertion dans la grille complète
  var P=d.side==='above'?+r.dataset.row:(r.dataset.last!=null?+r.dataset.last:+r.dataset.row)+1;
  if(P===s||P===s+1)return;
  var g2=g.slice(0,s).concat(g.slice(s+1)), p=P>s?P-1:P, a=p-1, op={type:'move',name:d.s.name,after:null,afterSep:false};
  if(a>=1){
    if(blank(g2[a])){op.afterSep=true;while(a>=1&&blank(g2[a]))a--}
    if(a>=1)op.after=T(g2[a][0]); else op.afterSep=false;
  }
  addOp(op);
}

/* ---------- File d'attente ---------- */
function addOp(op){
  op.id=uid(); st.ops.push(op); save(); render(); status(); sync();
}

/* ---------- Réglages : adresse du script et clé ---------- */
$('reg').addEventListener('click',function(){
  openHeaderMode('Réglages'); $('ru').value=st.url||''; $('rk').value=st.cle||''; setMsg($('rmsg'),''); rform.hidden=false;
});
rform.addEventListener('submit',function(e){
  e.preventDefault();
  var u=$('ru').value.trim(), k=$('rk').value.trim();
  if(!/^https:\/\/script\.google\.com\/.+\/exec$/.test(u)){setMsg($('rmsg'),'L’adresse doit commencer par https://script.google.com et finir par /exec.',true);return}
  if(!k){setMsg($('rmsg'),'Collez la clé.',true);return}
  st.url=u; st.cle=k; save(); setMsg($('rmsg'),'Test en cours…');
  sync().then(function(){
    if(lastErr)setMsg($('rmsg'),$('live').textContent,true);
    else{setMsg($('rmsg'),'C’est relié.');setTimeout(closePanel,900)}
  });
});

/* ---------- Synchronisation avec le script du Sheet ---------- */
var syncing=false, again=false, lastErr=null;
function call(body){
  return fetch(st.url,{method:'POST',body:JSON.stringify(body),redirect:'follow'})
    .then(function(r){if(!r.ok)throw {code:'http'};return r.json()},function(){throw {code:'net'}});
}
function sync(){
  if(syncing){again=true;return Promise.resolve()}
  if(!st.url||!st.cle){lastErr='noconf';status();return Promise.resolve()}
  if(!navigator.onLine){status();return Promise.resolve()}
  syncing=true; again=false; status();
  var sent=st.ops.map(function(o){return Object.assign({},o)});
  return call({cle:st.cle,ops:sent}).then(function(res){
    if(!res||!res.ok)throw {code:res&&res.error==='cle'?'cle':'http'};
    var done=res.done||[], missing=res.missing||[];
    st.ops=st.ops.filter(function(o){return done.indexOf(o.id)<0});
    st.snap={rows:res.rows||[]}; st.lastSync=Date.now(); save();
    lastErr=missing.length?'missing':null;
  }).catch(function(e){
    lastErr=(e&&e.code)||'http';
  }).then(function(){
    syncing=false; render(); status();
    if(again){again=false;return sync()}
  });
}
function hm(ts){return new Date(ts).toLocaleTimeString('fr-FR',{hour:'2-digit',minute:'2-digit'})}
function status(){
  var e=$('live'), wait=st.ops.length>0, t='', cls='';
  if(lastErr==='noconf'||!st.url){t='Touchez Réglages pour relier l’appli au Sheet.';cls='warn'}
  else if(syncing)t='Synchronisation…';
  else if(!navigator.onLine){t=wait?'Hors connexion. Modifications en attente d’envoi.':'Hors connexion.';cls=wait?'warn':''}
  else if(lastErr==='cle'){t='Clé refusée par le script du Sheet. Vérifiez les réglages.';cls='err'}
  else if(lastErr==='net'||lastErr==='http'){t='Le Sheet ne répond pas. Nouvel essai automatique.'+(wait?' Modifications en attente.':'');cls='warn'}
  else if(lastErr==='missing'){t='Une séance n’a pas pu être envoyée : élève ou année absent du Sheet.';cls='err'}
  else if(wait)t='Modifications en attente d’envoi.';
  else if(st.lastSync)t='À jour avec le Sheet à '+hm(st.lastSync)+'.';
  e.textContent=t; e.className='sub'+(cls?' '+cls:'');
}
window.addEventListener('online',function(){sync()});
window.addEventListener('offline',status);
document.addEventListener('visibilitychange',function(){if(document.visibilityState==='visible')sync()});
setInterval(function(){if(document.visibilityState==='visible'&&navigator.onLine)sync()},2*60*1000);
setInterval(function(){if(lastErr&&st.ops.length)sync()},30*1000);

/* ---------- Démarrage ---------- */
if('serviceWorker' in navigator&&location.protocol!=='file:')navigator.serviceWorker.register('sw.js').catch(function(){});
render(); status(); sync();
window.__app={state:function(){return st},sync:sync};
})();
