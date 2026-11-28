// Script du Sheet "Séances par élève" pour l'appli Morceaux élèves.
// 1. Exécuter creerCle une fois, la clé s'affiche dans le journal d'exécution.
// 2. Déployer en application Web : exécuter en tant que Moi, accès Tout le monde.

var ONGLET_ID = 79263963;
var VERSION = 2;

function creerCle() {
  var cle = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
  PropertiesService.getScriptProperties().setProperty('CLE', cle);
  Logger.log('Clé à copier dans l’appli : ' + cle);
}

function doPost(e) {
  var q;
  try { q = JSON.parse(e.postData.contents); } catch (x) { return reponse({ ok: false, error: 'requete' }); }
  var props = PropertiesService.getScriptProperties();
  var cle = props.getProperty('CLE');
  if (!cle || q.cle !== cle) return reponse({ ok: false, error: 'cle' });
  var verrou = LockService.getScriptLock();
  verrou.waitLock(25000);
  try {
    var f = feuille();
    var faits = JSON.parse(props.getProperty('FAITS') || '[]');
    var done = [], missing = [];
    (q.ops || []).forEach(function (op) {
      if (!op || !op.id) return;
      if (faits.indexOf(op.id) >= 0) { done.push(op.id); return; }
      if (appliquer(f, op) === 'missing') { missing.push(op.id); return; }
      faits.push(op.id); done.push(op.id);
    });
    props.setProperty('FAITS', JSON.stringify(faits.slice(-400)));
    SpreadsheetApp.flush();
    return reponse({ ok: true, version: VERSION, rows: f.getDataRange().getDisplayValues(), done: done, missing: missing });
  } finally {
    verrou.releaseLock();
  }
}

function doGet() {
  return reponse({ ok: true, version: VERSION, info: 'Script Morceaux élèves en service.' });
}

function reponse(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

function feuille() {
  var f = SpreadsheetApp.getActive().getSheets().filter(function (s) { return s.getSheetId() === ONGLET_ID; })[0];
  if (!f) throw new Error('Onglet Élèves introuvable');
  return f;
}

function T(v) { return v == null ? '' : String(v).trim(); }
function vide(ligne) { return !ligne || !T(ligne[0]); }
function chercheEleve(g, nom) {
  var n = T(nom).toLowerCase();
  for (var i = 1; i < g.length; i++) if (T(g[i][0]).toLowerCase() === n) return i;
  return -1;
}
function chercheAnnee(g, y) {
  var h = g[0] || [];
  for (var c = 1; c < h.length; c++) if (T(h[c]) === y) return c;
  return -1;
}
function texte(cellule, valeur) {
  cellule.setNumberFormat('@');
  cellule.setValue(valeur);
}

// Les index de g commencent à 0, ceux du Sheet à 1.
function appliquer(f, op) {
  var g = f.getDataRange().getDisplayValues();

  if (op.type === 'session') {
    var r = chercheEleve(g, op.name), c = chercheAnnee(g, op.y);
    if (r < 0 || c < 0) return 'missing';
    var cel = f.getRange(r + 1, c + 1), ancien = cel.getDisplayValue();
    // On ajoute toujours à la suite, on n'écrase jamais
    texte(cel, T(ancien) ? ancien.replace(/\s+$/, '') + '\n' + op.line : op.line);
    return 'applied';
  }

  if (op.type === 'student') {
    if (chercheEleve(g, op.name) >= 0) return 'done';
    var idx;
    if (op.pos === 'first') idx = 1;
    else if (op.pos === 'after') { var a = chercheEleve(g, op.ref); idx = a >= 0 ? a + 1 : g.length; }
    else idx = g.length;
    if (idx === 1 && g.length > 1) f.insertRowBefore(2); else f.insertRowAfter(idx);
    texte(f.getRange(idx + 1, 1), op.name);
    return 'applied';
  }

  if (op.type === 'year') {
    if (chercheAnnee(g, op.y) >= 0) return 'done';
    if (f.getMaxColumns() > 1) f.insertColumnBefore(2); else f.insertColumnAfter(1);
    texte(f.getRange(1, 2), op.y);
    return 'applied';
  }

  if (op.type === 'move') {
    var s = chercheEleve(g, op.name);
    if (s < 0) return 'done';
    var g2 = g.slice(0, s).concat(g.slice(s + 1)), d;
    if (op.after == null) d = 1;
    else {
      var a2 = chercheEleve(g2, op.after);
      if (a2 < 0) return 'done';
      d = a2 + 1;
      if (op.afterSep) while (d < g2.length && vide(g2[d])) d++;
    }
    var dest = d <= s ? d : d + 1;
    if (dest === s || dest === s + 1) return 'done';
    if (dest + 1 > f.getMaxRows()) f.insertRowsAfter(f.getMaxRows(), 1);
    f.moveRows(f.getRange((s + 1) + ':' + (s + 1)), dest + 1);
    return 'applied';
  }

  if (op.type === 'edit' || op.type === 'del') {
    var r3 = chercheEleve(g, op.name), c3 = chercheAnnee(g, op.y);
    if (r3 < 0 || c3 < 0) return 'done';
    var cel3 = f.getRange(r3 + 1, c3 + 1);
    var lignes = cel3.getDisplayValue().split('\n'), k = -1;
    for (var i = 0; i < lignes.length; i++) if (T(lignes[i]) === T(op.old)) { k = i; break; }
    if (op.type === 'del') { if (k < 0) return 'done'; lignes.splice(k, 1); }
    else if (k >= 0) lignes[k] = op.line;
    // La séance a été changée ailleurs entre-temps : on garde les deux
    else if (lignes.map(T).indexOf(T(op.line)) < 0) lignes.push(op.line);
    else return 'done';
    texte(cel3, lignes.filter(function (l) { return T(l); }).join('\n'));
    return 'applied';
  }

  if (op.type === 'rename') {
    var r4 = chercheEleve(g, op.name);
    if (r4 < 0 || chercheEleve(g, op.to) >= 0) return 'done';
    texte(f.getRange(r4 + 1, 1), op.to);
    return 'applied';
  }

  if (op.type === 'delStudent') {
    var r5 = chercheEleve(g, op.name);
    if (r5 < 0) return 'done';
    f.deleteRow(r5 + 1);
    return 'applied';
  }

  if (op.type === 'addSep') {
    var r6 = chercheEleve(g, op.after);
    if (r6 < 0 || r6 + 1 >= g.length || vide(g[r6 + 1])) return 'done';
    f.insertRowAfter(r6 + 1);
    return 'applied';
  }

  if (op.type === 'delSep') {
    var r7 = chercheEleve(g, op.after), n7 = 0;
    if (r7 < 0) return 'done';
    while (r7 + 1 + n7 < g.length && vide(g[r7 + 1 + n7])) n7++;
    if (!n7) return 'done';
    f.deleteRows(r7 + 2, n7);
    return 'applied';
  }

  return 'done';
}
