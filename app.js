(function(){
'use strict';
var CFG=window.APP_CONFIG||{};
var SHEET=CFG.SPREADSHEET_ID, TABID=CFG.SHEET_ID;
var API='https://sheets.googleapis.com/v4/spreadsheets/';
var SCOPE='https://www.googleapis.com/auth/spreadsheets';
var KEY='morceaux.state.v1', TKEY='morceaux.token.v1';

/* ---------- État local ---------- */
// snap = dernière copie du Sheet (tableau brut de lignes), ops = modifications pas encore envoyées
var st={snap:null,ops:[],lastSync:0,consented:false};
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
function cellReq(r,c,v){return {updateCells:{start:{sheetId:TABID,rowIndex:r,columnIndex:c},rows:[{values:[{userEnteredValue:{stringValue:v}}]}],fields:'userEnteredValue'}}}
function uid(){return Date.now().toString(36)+Math.random().toString(36).slice(2,8)}

/* Applique une modification à la grille g.
   reqs (facultatif) reçoit les requêtes batchUpdate correspondantes, dans l'ordre.
   dims = {rows,cols} taille réelle de l'onglet, mise à jour au fil des insertions.
   Retour : 'applied' | 'done' (déjà présent dans le Sheet) | 'missing' (élève ou année introuvable) */
function applyOp(g,op,reqs,dims){
  if(!g.length)g.push(['Élève']);
  if(op.type==='session'){
    var r=findStudent(g,op.name), c=yearCol(g,op.y);
    if(r<0||c<0)return 'missing';
    var old=g[r][c]==null?'':String(g[r][c]);
    if(op.sent&&old.split('\n').map(T).indexOf(T(op.line))>=0)return 'done';
    var nv=T(old)?old.replace(/\s+$/,'')+'\n'+op.line:op.line;
    while(g[r].length<=c)g[r].push('');
    g[r][c]=nv;
    if(reqs)reqs.push(cellReq(r,c,nv));
    return 'applied';
  }
  if(op.type==='student'){
    if(findStudent(g,op.name)>=0)return 'done';
    var idx;
    if(op.pos==='first')idx=1;
    else if(op.pos==='after'){var a=findStudent(g,op.ref);idx=a>=0?a+1:g.length}
    else idx=g.length;
    g.splice(idx,0,[op.name]);
    if(reqs){
      if(dims&&idx>=dims.rows)reqs.push({appendDimension:{sheetId:TABID,dimension:'ROWS',length:1}});
      else reqs.push({insertDimension:{range:{sheetId:TABID,dimension:'ROWS',startIndex:idx,endIndex:idx+1},inheritFromBefore:idx>1}});
      if(dims)dims.rows++;
      reqs.push(cellReq(idx,0,op.name));
    }
    return 'applied';
  }
  if(op.type==='year'){
    if(yearCol(g,op.y)>=0)return 'done';
    g.forEach(function(row){if(!row.length)row.push('');row.splice(1,0,'')});
    g[0][1]=op.y;
    if(reqs){
      reqs.push({insertDimension:{range:{sheetId:TABID,dimension:'COLUMNS',startIndex:1,endIndex:2},inheritFromBefore:false}});
      if(dims)dims.cols++;
      reqs.push(cellReq(0,1,op.y));
    }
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
    var dest=d<=s?d:d+1;
    if(dest===s||dest===s+1)return 'done';
    g2.splice(d,0,row); g.length=0; Array.prototype.push.apply(g,g2);
    if(reqs)reqs.push({moveDimension:{source:{sheetId:TABID,dimension:'ROWS',startIndex:s,endIndex:s+1},destinationIndex:dest}});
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
var panel=$('panel'), list=$('list'), form=$('form'), sform=$('sform'), yform=$('yform');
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
function hideForms(){form.hidden=true;sform.hidden=true;yform.hidden=true}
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
  op.id=uid(); op.sent=false; st.ops.push(op); save(); render(); status(); sync(true);
}

/* ---------- Connexion Google ---------- */
var tok=null, tokenClient=null, tokenWait=null, gisLoading=null;
try{var t0=JSON.parse(localStorage.getItem(TKEY));if(t0&&t0.exp>Date.now()+60000)tok=t0}catch(e){}
function loadGis(){
  if(window.google&&google.accounts&&google.accounts.oauth2)return Promise.resolve();
  if(gisLoading)return gisLoading;
  gisLoading=new Promise(function(res,rej){
    var sc=document.createElement('script'); sc.src='https://accounts.google.com/gsi/client'; sc.async=true;
    sc.onload=function(){res()}; sc.onerror=function(){gisLoading=null;sc.remove();rej(new Error('gis'))};
    document.head.appendChild(sc);
  });
  return gisLoading;
}
function initClient(){
  if(tokenClient)return;
  tokenClient=google.accounts.oauth2.initTokenClient({
    client_id:CFG.CLIENT_ID, scope:SCOPE,
    callback:function(r){
      var w=tokenWait; tokenWait=null;
      if(r&&r.access_token){
        tok={v:r.access_token,exp:Date.now()+(+r.expires_in||3600)*1000};
        try{localStorage.setItem(TKEY,JSON.stringify(tok))}catch(e){}
        st.consented=true; save();
        if(w)w.res(tok.v);
      }else if(w)w.rej(new Error('auth'));
    },
    error_callback:function(){var w=tokenWait;tokenWait=null;if(w)w.rej(new Error('auth'))}
  });
}
function getToken(interactive){
  if(tok&&tok.exp>Date.now()+60000)return Promise.resolve(tok.v);
  if(!interactive)return Promise.reject(new Error('notoken'));
  if(!CFG.CLIENT_ID)return Promise.reject(new Error('noclient'));
  return loadGis().then(function(){
    initClient();
    return new Promise(function(res,rej){
      tokenWait={res:res,rej:rej};
      tokenClient.requestAccessToken({prompt:st.consented?'':'consent'});
    });
  });
}
function dropToken(){tok=null;try{localStorage.removeItem(TKEY)}catch(e){}}

/* ---------- Appels à l'API Sheets ---------- */
function api(token,path,body){
  return fetch(API+SHEET+path,{method:body?'POST':'GET',
    headers:Object.assign({Authorization:'Bearer '+token},body?{'Content-Type':'application/json'}:{}),
    body:body?JSON.stringify(body):undefined}).then(function(r){
      if(r.status===401){dropToken();throw {code:'auth'}}
      if(!r.ok)return r.text().then(function(t){throw {code:'http',status:r.status,text:t}});
      return r.json();
    },function(){throw {code:'net'}});
}
function readSheet(token){
  return api(token,'?fields=sheets.properties(sheetId,title,gridProperties)').then(function(m){
    var p=(m.sheets||[]).map(function(s){return s.properties}).filter(function(p){return p.sheetId===TABID})[0];
    if(!p)throw {code:'nosheet'};
    var range="'"+p.title.replace(/'/g,"''")+"'!A1:ZZ";
    return api(token,'/values/'+encodeURIComponent(range)+'?majorDimension=ROWS').then(function(v){
      return {rows:(v.values||[]).map(function(r){return r.map(function(c){return c==null?'':String(c)})}),
        dims:{rows:p.gridProperties.rowCount,cols:p.gridProperties.columnCount}};
    });
  });
}

/* ---------- Synchronisation ---------- */
var syncing=false, again=false, lastErr=null;
function sync(interactive){
  if(syncing){again=true;return Promise.resolve()}
  if(!navigator.onLine){status();return Promise.resolve()}
  if(!CFG.CLIENT_ID){lastErr='noclient';status();return Promise.resolve()}
  syncing=true; again=false; lastErr=null; status();
  var token, batchIds=[];
  return getToken(interactive).then(function(t){token=t;return readSheet(token)}).then(function(sh){
    if(!st.ops.length)return sh;
    var g=clone(sh.rows), reqs=[];
    st.ops.forEach(function(op){batchIds.push(op.id);applyOp(g,op,reqs,sh.dims)});
    st.ops.forEach(function(op){op.sent=true}); save();
    if(!reqs.length)return sh;
    return api(token,':batchUpdate',{requests:reqs}).then(function(){return readSheet(token)});
  }).then(function(sh){
    // vérification : on retire ce qui est bien arrivé dans le Sheet, on garde le reste pour un nouvel essai
    var g=clone(sh.rows), keep=[], missing=false;
    st.ops.forEach(function(op){
      if(batchIds.indexOf(op.id)<0){keep.push(op);return}
      if(op.type==='move')return;
      var r=applyOp(g,op);
      if(r==='done')return;
      if(r==='missing')missing=true;
      keep.push(op);
    });
    st.ops=keep; st.snap={rows:sh.rows}; st.lastSync=Date.now(); save();
    lastErr=missing?'missing':null;
    if(keep.some(function(o){return batchIds.indexOf(o.id)>=0&&o.type!=='move'})&&!missing)again=true;
  }).catch(function(e){
    var c=e&&(e.code||e.message);
    lastErr=c==='notoken'?'notoken':c==='auth'?'auth':c==='net'||c==='gis'?'net':c==='noclient'?'noclient':c==='nosheet'?'nosheet':'http';
    if(c==='http')console.warn(e);
  }).then(function(){
    syncing=false; render(); status();
    if(again&&!lastErr){again=false;return sync(false)}
  });
}
function hm(ts){return new Date(ts).toLocaleTimeString('fr-FR',{hour:'2-digit',minute:'2-digit'})}
function status(){
  var e=$('live'), wait=st.ops.length>0, t='', cls='';
  if(syncing)t='Synchronisation…';
  else if(!navigator.onLine){t=wait?'Hors connexion. Modifications en attente d’envoi.':'Hors connexion.';cls=wait?'warn':''}
  else if(lastErr==='noclient'){t='Identifiant OAuth manquant dans config.js.';cls='err'}
  else if(lastErr==='notoken'||lastErr==='auth'){t=(st.snap?'':'Aucune donnée pour le moment. ')+'Touchez Synchroniser pour vous connecter à Google.'+(wait?' Modifications en attente.':'');cls='warn'}
  else if(lastErr==='net'){t='Réseau indisponible.'+(wait?' Modifications en attente.':'');cls='warn'}
  else if(lastErr==='nosheet'){t='Onglet Élèves introuvable dans le Sheet.';cls='err'}
  else if(lastErr==='missing'){t='Une séance n’a pas pu être envoyée : élève ou année absent du Sheet.';cls='err'}
  else if(lastErr==='http'){t='Le Sheet a refusé la mise à jour. Nouvel essai à la prochaine synchronisation.';cls='err'}
  else if(wait)t='Modifications en attente d’envoi.';
  else if(st.lastSync)t='À jour avec le Sheet à '+hm(st.lastSync)+'.';
  else t='Touchez Synchroniser pour charger le Sheet.';
  e.textContent=t; e.className='sub'+(cls?' '+cls:'');
  $('sync').disabled=syncing;
}
$('sync').addEventListener('click',function(){sync(true)});
window.addEventListener('online',function(){sync(false)});
window.addEventListener('offline',status);
document.addEventListener('visibilitychange',function(){if(document.visibilityState==='visible')sync(false)});
setInterval(function(){if(document.visibilityState==='visible')sync(false)},5*60*1000);

/* ---------- Démarrage ---------- */
if('serviceWorker' in navigator&&location.protocol!=='file:')navigator.serviceWorker.register('sw.js').catch(function(){});
render(); status(); sync(false);
window.__app={applyOp:applyOp,view:view,state:function(){return st},sync:sync};
})();
