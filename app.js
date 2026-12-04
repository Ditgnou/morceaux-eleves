(function(){
'use strict';
var KEY='morceaux.state.v1', APP_VERSION='11';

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
  if(op.type==='edit'||op.type==='del'){
    var r3=findStudent(g,op.name), c3=yearCol(g,op.y);
    if(r3<0||c3<0)return 'done';
    var lines=(g[r3][c3]==null?'':String(g[r3][c3])).split('\n'), k=-1;
    for(var i=0;i<lines.length;i++)if(T(lines[i])===T(op.old)){k=i;break}
    if(op.type==='del'){if(k<0)return 'done';lines.splice(k,1)}
    else if(k>=0)lines[k]=op.line;
    else if(lines.map(T).indexOf(T(op.line))<0)lines.push(op.line); // la séance a changé ailleurs : on garde les deux
    else return 'done';
    while(g[r3].length<=c3)g[r3].push('');
    g[r3][c3]=lines.filter(function(l){return T(l)}).join('\n');
    return 'applied';
  }
  if(op.type==='rename'){
    var r4=findStudent(g,op.name);
    if(r4<0||findStudent(g,op.to)>=0)return 'done';
    g[r4][0]=op.to; return 'applied';
  }
  if(op.type==='delStudent'){
    var r5=findStudent(g,op.name); if(r5<0)return 'done';
    g.splice(r5,1); return 'applied';
  }
  if(op.type==='addSep'){
    var r6=findStudent(g,op.after);
    if(r6<0||r6+1>=g.length||blank(g[r6+1]))return 'done';
    g.splice(r6+1,0,[]); return 'applied';
  }
  if(op.type==='delSep'){
    var r7=findStudent(g,op.after), n7=0;
    if(r7<0)return 'done';
    while(r7+1+n7<g.length&&blank(g[r7+1+n7]))n7++;
    if(!n7)return 'done';
    g.splice(r7+1,n7); return 'applied';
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
// Une séance : "jj/mm Morceau ⚠ Point d'attention ⚠ Autre point"
function splitNotes(txt){
  var p=String(txt).split(/\s*⚠\s*/);
  return {t:p[0].trim(),notes:p.slice(1).map(T).filter(Boolean)};
}
function parseItem(line,y){
  var m=RX.exec(line),sy=2000+parseInt(y.slice(0,2),10),it=null;
  if(m){var d=+m[1],mo=+m[2];
    if(d>=1&&d<=31&&mo>=1&&mo<=12){var yr=mo>=9?sy:sy+1;
      it=splitNotes(m[3]); it.d=yr+'-'+('0'+mo).slice(-2)+'-'+('0'+d).slice(-2)}}
  if(!it){it=splitNotes(line);it.d=null}
  it.raw=T(line); return it;
}
function clean(v){return String(v||'').replace(/⚠/g,' ').replace(/\s+/g,' ').trim()}
function buildLine(dv,txt,notes){
  return (dv?dv.slice(8,10)+'/'+dv.slice(5,7)+' ':'')+clean(txt)+notes.map(function(n){return ' ⚠ '+n}).join('');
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
var panel=$('panel'), list=$('list'), form=$('form'), sform=$('sform'), yform=$('yform'), rform=$('rform'), xform=$('xform'), eform=$('eform');
var data=null, cur=null;
function el(tag,cls,txt){var e=document.createElement(tag);if(cls)e.className=cls;if(txt!=null)e.textContent=txt;return e}
function fmt(iso){var p=iso.split('-');return p[2]+'/'+p[1]}
function setMsg(e,t,err){e.textContent=t||'';e.className='msg'+(err?' err':'')}
function students(){return data.students.filter(function(s){return !s.sep})}
function pendingLines(name,y){
  var out={};
  st.ops.forEach(function(o){if((o.type==='session'||o.type==='edit')&&o.y===y&&T(o.name).toLowerCase()===T(name).toLowerCase())out[T(o.line)]=1});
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
    var nb=el('button','nmb',s.name); nb.type='button'; nb.addEventListener('click',function(){openStudent(s.name)});
    nm.appendChild(g); nm.appendChild(nb); th.appendChild(nm); r.appendChild(th);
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
    if(found){found.classList.add('sel');cur.btn=found;if(form.hidden&&xform.hidden)fillList(found._s,cur.y)}
    else if(form.hidden&&xform.hidden)closePanel();
  }
}
function fillList(s,y){
  var items=s.years[y]||[], wait=pendingLines(s.name,y);
  $('pt').textContent=s.name; $('ps').textContent='Année '+y;
  list.textContent='';
  items.forEach(function(it){
    var li=el('li',wait[T(it.raw)]?'wait':null), b=el('button','it'); b.type='button';
    b.setAttribute('aria-label','Modifier la séance '+(it.d?fmt(it.d)+' ':'')+it.t+(it.notes.length?', attention : '+it.notes.join(', '):''));
    b.appendChild(el('span','d'+(it.d?'':' nd'),it.d?fmt(it.d):'—'));
    var tx=el('span','t',it.t);
    if(it.notes.length)tx.appendChild(el('span','nt','⚠ '+it.notes.join(' · ')));
    b.appendChild(tx);
    b.addEventListener('click',function(){openEdit(s.name,y,it)});
    li.appendChild(b); list.appendChild(li);
  });
  list.scrollTop=list.scrollHeight;
}
function showPanel(){panel.hidden=false;document.body.classList.add('open')}
function hideForms(){form.hidden=true;sform.hidden=true;yform.hidden=true;rform.hidden=true;xform.hidden=true;eform.hidden=true}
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
  if(typeof reloadIfReady==='function')setTimeout(reloadIfReady,0);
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
  if(t.closest('#panel')||t.closest('.c')||t.closest('.hbtn')||t.closest('.nmb'))return;
  closePanel();
});

/* ---------- Points d'attention ---------- */
var DEFAULT_NOTES=['Son','Aigus','Graves','Justesse','Rythme','Respiration','Articulation','Staccato','Doigtés','Nuances','Posture','Anche'];
function knownNotes(){
  var seen={}, out=[];
  function add(n){var k=n.toLowerCase();if(!seen[k]){seen[k]=1;out.push(n)}}
  DEFAULT_NOTES.forEach(add);
  var count={};
  data.students.forEach(function(s){if(s.sep)return;Object.keys(s.years).forEach(function(y){s.years[y].forEach(function(it){it.notes.forEach(function(n){count[n]=(count[n]||0)+1})})})});
  Object.keys(count).sort(function(a,b){return count[b]-count[a]}).forEach(add);
  return out;
}
function setupNotes(p,selected){
  var box=$(p+'chips'); box.textContent=''; $(p+'note').value='';
  var sel={}; selected.forEach(function(n){sel[n.toLowerCase()]=1});
  var all=knownNotes(); selected.forEach(function(n){if(all.map(function(x){return x.toLowerCase()}).indexOf(n.toLowerCase())<0)all.push(n)});
  all.forEach(function(n){
    var b=el('button','chip'+(sel[n.toLowerCase()]?' on':''),n); b.type='button';
    b.setAttribute('aria-pressed',sel[n.toLowerCase()]?'true':'false');
    b.addEventListener('click',function(){var on=b.classList.toggle('on');b.setAttribute('aria-pressed',on?'true':'false')});
    box.appendChild(b);
  });
}
function readNotes(p){
  var out=[], seen={};
  function add(n){n=clean(n);var k=n.toLowerCase();if(n&&!seen[k]){seen[k]=1;out.push(n)}}
  Array.prototype.forEach.call($(p+'chips').querySelectorAll('.chip.on'),function(b){add(b.textContent)});
  add($(p+'note').value);
  return out;
}
['f','x'].forEach(function(p){
  $(p+'note').addEventListener('keydown',function(e){
    if(e.key!=='Enter')return; e.preventDefault();
    var n=clean(this.value); if(!n)return;
    var cur=readNotes(p); this.value=''; setupNotes(p,cur);
  });
});

/* ---------- Ajouter une séance ---------- */
function todayIso(){var t=new Date();return t.getFullYear()+'-'+('0'+(t.getMonth()+1)).slice(-2)+'-'+('0'+t.getDate()).slice(-2)}
function schoolYear(iso){var y=+iso.slice(0,4),m=+iso.slice(5,7),a=m>=9?y:y-1;return ('0'+a%100).slice(-2)+'/'+('0'+(a+1)%100).slice(-2)}
function openSeance(name,inPanel){
  var fs=$('fs'); fs.textContent='';
  students().forEach(function(s){var o=el('option',null,s.name);o.value=s.name;fs.appendChild(o)});
  if(!fs.options.length){if(!inPanel)openHeaderMode('Ajouter une séance');list.hidden=true;$('add').hidden=true;$('ps').textContent='Aucun élève pour le moment.';return}
  if(name)fs.value=name;
  $('fd').value=todayIso(); $('ft').value=''; setMsg($('msg'),''); setupNotes('f',[]);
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
  var txt=clean($('ft').value), dv=$('fd').value, name=$('fs').value;
  if(!dv){setMsg($('msg'),'Choisissez la date.',true);return}
  if(!txt){setMsg($('msg'),'Écrivez le morceau.',true);return}
  var y=schoolYear(dv);
  if(data.years.indexOf(y)<0){setMsg($('msg'),'Ajoutez d’abord l’année '+y+'.',true);return}
  addOp({type:'session',name:name,y:y,line:buildLine(dv,txt,readNotes('f'))});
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

/* ---------- Corriger ou effacer une séance ---------- */
var editing=null;
function openMoved(name,y){
  var nb=null;
  Array.prototype.forEach.call(tbody.querySelectorAll('.c'),function(b){if(b._s.name===name&&b._y===y)nb=b});
  if(nb)openCell(nb._s,y,nb); else closePanel();
}
function backToList(){
  if(cur&&cur.btn){hideForms();list.hidden=false;$('add').hidden=false;$('ps').textContent='Année '+cur.y;fillList(cur.btn._s,cur.y)}else closePanel();
}
function openEdit(name,y,it){
  editing={name:name,y:y,old:it.raw,d:it.d};
  hideForms(); list.hidden=true; $('add').hidden=true;
  $('ps').textContent='Modifier la séance';
  var xs=$('xs'); xs.textContent='';
  students().forEach(function(s){var o=el('option',null,s.name);o.value=s.name;xs.appendChild(o)});
  xs.value=name;
  $('xd').value=it.d||''; $('xt').value=it.t; setupNotes('x',it.notes); setMsg($('xmsg'),''); xform.hidden=false;
}
$('xcancel').addEventListener('click',backToList);
xform.addEventListener('submit',function(e){
  e.preventDefault(); if(!editing)return;
  var txt=clean($('xt').value), dv=$('xd').value;
  if(!txt){setMsg($('xmsg'),'Écrivez le morceau.',true);return}
  var line=buildLine(dv,txt,readNotes('x')), y=dv?schoolYear(dv):editing.y, to=$('xs').value||editing.name;
  if(T(line)===T(editing.old)&&to===editing.name&&y===editing.y){backToList();return}
  if(y!==editing.y||to!==editing.name){
    // autre année ou autre élève : la séance change de case
    if(data.years.indexOf(y)<0){setMsg($('xmsg'),'Ajoutez d’abord l’année '+y+'.',true);return}
    addOp({type:'del',name:editing.name,y:editing.y,old:editing.old});
    addOp({type:'session',name:to,y:y,line:line});
    editing=null; openMoved(to,y); return;
  }
  addOp({type:'edit',name:editing.name,y:y,old:editing.old,line:line});
  editing=null; backToList();
});
$('xdel').addEventListener('click',function(){
  if(!editing||!confirm('Effacer cette séance ?'))return;
  addOp({type:'del',name:editing.name,y:editing.y,old:editing.old});
  editing=null; backToList();
});

/* ---------- Renommer, supprimer un élève, séparations ---------- */
var estu=null;
function sepAfter(name){
  var ss=data.students;
  for(var i=0;i<ss.length;i++)if(!ss[i].sep&&ss[i].name===name)return {has:!!(ss[i+1]&&ss[i+1].sep),last:i===ss.length-1};
  return {has:false,last:true};
}
function openStudent(name){
  openHeaderMode(name); estu=name;
  $('en').value=name; setMsg($('emsg'),'');
  var sp=sepAfter(name);
  $('esep').textContent=sp.has?'Retirer la séparation dessous':'Ajouter une séparation dessous';
  $('esep').hidden=!sp.has&&sp.last;
  eform.hidden=false;
}
eform.addEventListener('submit',function(e){
  e.preventDefault(); if(!estu)return;
  var to=$('en').value.replace(/\s+/g,' ').trim();
  if(!to){setMsg($('emsg'),'Écrivez le nom.',true);return}
  if(to===estu){closePanel();return}
  if(to.toLowerCase()!==estu.toLowerCase()&&students().some(function(s){return s.name.toLowerCase()===to.toLowerCase()})){setMsg($('emsg'),'Cet élève existe déjà.',true);return}
  addOp({type:'rename',name:estu,to:to}); closePanel();
});
$('esep').addEventListener('click',function(){
  if(!estu)return;
  addOp({type:sepAfter(estu).has?'delSep':'addSep',after:estu}); closePanel();
});
$('edel').addEventListener('click',function(){
  if(!estu||!confirm('Supprimer '+estu+' et toutes ses séances ?'))return;
  addOp({type:'delStudent',name:estu}); closePanel();
});

/* ---------- File d'attente ---------- */
function addOp(op){
  op.id=uid(); st.ops.push(op); save(); render(); status(); sync();
}

/* ---------- Réglages : adresse du script et clé ---------- */
$('reg').addEventListener('click',function(){
  openHeaderMode('Réglages'); $('ps').textContent='Version '+APP_VERSION; $('ru').value=st.url||''; $('rk').value=st.cle||''; setMsg($('rmsg'),''); rform.hidden=false;
});
rform.addEventListener('submit',function(e){
  e.preventDefault();
  var u=$('ru').value.trim(), k=$('rk').value.trim();
  if(!/^https:\/\/script\.google\.com\/.+\/exec$/.test(u)){setMsg($('rmsg'),'L’adresse doit commencer par https://script.google.com et finir par /exec.',true);return}
  if(!k){setMsg($('rmsg'),'Collez la clé.',true);return}
  st.url=u; st.cle=k; save(); setMsg($('rmsg'),'Test en cours…');
  sync().then(function(){
    if(lastErr)setMsg($('rmsg'),$('live').textContent,true);
    else{setMsg($('rmsg'),'C’est relié.');setTimeout(function(){if(!rform.hidden)closePanel()},900)}
  });
});

/* ---------- Synchronisation avec le script du Sheet ---------- */
var syncing=false, again=false, lastErr=null;
var NEW_TYPES=['edit','del','rename','delStudent','addSep','delSep'];
function call(body){
  return fetch(st.url,{method:'POST',body:JSON.stringify(body),redirect:'follow'})
    .then(function(r){if(!r.ok)throw {code:'http'};return r.json()},function(){throw {code:'net'}});
}
function sync(){
  if(syncing){again=true;return Promise.resolve()}
  if(!st.url||!st.cle){lastErr='noconf';status();return Promise.resolve()}
  if(!navigator.onLine){status();return Promise.resolve()}
  syncing=true; again=false; status();
  var sent=[];
  for(var i=0;i<st.ops.length;i++){
    if((st.srvVer||1)<2&&NEW_TYPES.indexOf(st.ops[i].type)>=0)break; // l'ordre doit être respecté
    sent.push(Object.assign({},st.ops[i]));
  }
  return call({cle:st.cle,ops:sent}).then(function(res){
    if(!res||!res.ok)throw {code:res&&res.error==='cle'?'cle':'http'};
    var done=res.done||[], missing=res.missing||[];
    var before=st.srvVer||1; st.srvVer=res.version||1;
    st.ops=st.ops.filter(function(o){return done.indexOf(o.id)<0});
    if(st.srvVer>=2&&before<2&&st.ops.length)again=true;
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
  else if(wait&&(st.srvVer||1)<2&&st.ops.some(function(o){return NEW_TYPES.indexOf(o.type)>=0})){t='Modifications en attente : le script du Sheet doit être mis à jour.';cls='err'}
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
// Nouvelle version de l'appli : on recharge dès que le volet est fermé
var needReload=false, reloaded=false;
function reloadIfReady(){if(needReload&&!reloaded&&panel.hidden){reloaded=true;location.reload()}}
if('serviceWorker' in navigator&&location.protocol!=='file:'){
  var hadCtl=!!navigator.serviceWorker.controller, swReg=null;
  navigator.serviceWorker.addEventListener('controllerchange',function(){if(hadCtl){needReload=true;reloadIfReady()}});
  navigator.serviceWorker.register('sw.js',{updateViaCache:'none'}).then(function(r){swReg=r;r.update()}).catch(function(){});
  document.addEventListener('visibilitychange',function(){if(document.visibilityState==='visible'&&swReg&&navigator.onLine)swReg.update().catch(function(){})});
}
render(); status(); sync();
window.__app={state:function(){return st},sync:sync};
})();
