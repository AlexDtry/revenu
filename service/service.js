/* Socle de Revenu : la seule partie fixe, chargée par TizenBrew (Node 4.4 : ES5 seulement).
   Il tient le port local, sert la page, et remplace à chaud l'écran et le service quand le Mac
   propose un paquet plus récent. Un paquet sans signature valide est ignoré. */
'use strict';
(function () {
  var http = require('http'), fs = require('fs'), crypto = require('crypto');
  var PORT = 8791, PORT_BORNE = 8790, ORIGINE = 'http://127.0.0.1:8081';
  var RESERVE = '/home/owner/share/revenu-paquet.json', CONFIG = '/home/owner/share/revenu.json';
  var CLE = '-----BEGIN PUBLIC KEY-----\nMIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAkDq0W1jXqMKS8v9CU2qP\njWRj3e+ooWmD2rpznl95N5SXxbtvvJGcKvipdhkPFiygJEJym7r6SMoSbvK/1tlY\n1spPelqhQrwWKvxLHO9si3Y/kCOcyQ8iIdN4ftp7QTGBAnkYjGlCbLR2nRQ/bpFI\nWQtz8agmqTY+wWP85X87mQafGtKGsyOHM5kXPFT0nc+NGi78KxWibuCRuu1MxACW\nWssCrYGsn1j4HgePmAZdysbM64i08H9O8SKV/7txjp7WUOFxbAHKn/VzurN1hOK5\ng9OfNUc8RsfWhQxtzBYTyOrreqjcejVonVI8wzaYuKtAbcljSzKRdBWpKTg8SOmO\nLQIDAQAB\n-----END PUBLIC KEY-----';
  var TYPES = { js: 'application/javascript; charset=utf-8', css: 'text/css; charset=utf-8', html: 'text/html; charset=utf-8', jpg: 'image/jpeg', png: 'image/png', woff: 'font/woff' };
  var paquet = { n: 0, fichiers: {} };
  // Partagé avec le service : la mémoire survit aux remplacements (appli surveillée, etc.)
  var socle = { memoire: {}, repondre: null, arreter: null, etat: { n: 0, message: 'version d\u2019origine' } };

  function interieur(require, tizen, socle) {
/* Service Node de Revenu, exécuté par TizenBrew (Node 4.4 sur Tizen 5.0 : ES5 seulement).
   Il fait ce que la page ne peut pas faire : lancer une appli, réveiller le PC, sonder le réseau.
   Aucune donnée personnelle ici : tout vient de la borne, sur le réseau local, et reste sur la télé. */
  var http = require('http');
  var net = require('net');
  var dgram = require('dgram');
  var os = require('os');
  var fs = require('fs');

  var VERSION = '0.5.0';
  var PORT_BORNE = 8790;
  var FICHIER = '/home/owner/share/revenu.json';

  var garde = { borne: null, config: null };
  var recherche = { etat: 'repos', message: '' };
  var pc = { etat: 'inconnu', flux: false, vu: 0 };

  try { garde = JSON.parse(fs.readFileSync(FICHIER, 'utf8')); } catch (e) { /* premier lancement */ }

  function sauver() {
    try { fs.writeFileSync(FICHIER, JSON.stringify(garde)); } catch (e) { recherche.message = 'écriture impossible : ' + e.message; }
  }

  /* ---- Borne : le Mac donne la configuration ---- */
  function demander(ip, delai, cb) {
    var fini = false;
    function fin(ok) { if (!fini) { fini = true; cb(ok); } }
    var r = http.get({ host: ip, port: PORT_BORNE, path: '/revenu.json', agent: false }, function (rep) {
      var t = '';
      rep.setEncoding('utf8');
      rep.on('data', function (d) { t += d; if (t.length > 3e6) r.abort(); });
      rep.on('end', function () {
        try {
          var c = JSON.parse(t);
          if (c.format !== 'revenu-1') return fin(false);
          garde = { borne: ip, config: c };
          sauver();
          fin(true);
        } catch (e) { fin(false); }
      });
    });
    r.setTimeout(delai, function () { r.abort(); });
    r.on('error', function () { fin(false); });
  }

  function adresses() {
    var l = [], ifs = os.networkInterfaces();
    Object.keys(ifs).forEach(function (n) {
      ifs[n].forEach(function (a) {
        if (a.family !== 'IPv4' || a.internal) return;
        var base = a.address.split('.').slice(0, 3).join('.');
        for (var i = 1; i < 255; i++) if (base + '.' + i !== a.address) l.push(base + '.' + i);
      });
    });
    return l;
  }

  function chercher() {
    if (recherche.etat === 'en cours') return;
    recherche = { etat: 'en cours', message: '' };
    var file = adresses(), actifs = 0, trouve = false;
    if (garde.borne) file.unshift(garde.borne);
    function suite() {
      if (trouve) return;
      if (!file.length && !actifs) { recherche = { etat: 'introuvable', message: '' }; return; }
      while (file.length && actifs < 24) {
        actifs++;
        demander(file.shift(), 1200, function (ok) {
          actifs--;
          if (ok && !trouve) { trouve = true; recherche = { etat: 'reçue', message: '' }; }
          suite();
        });
      }
    }
    suite();
  }

  /* ---- PC ---- */
  function ouvert(ip, port, cb) {
    var fini = false, s = net.connect({ host: ip, port: port });
    function fin(ok) { if (!fini) { fini = true; s.destroy(); cb(ok); } }
    s.setTimeout(1500, function () { fin(false); });
    s.on('connect', function () { fin(true); });
    s.on('error', function () { fin(false); });
  }

  function sonder(cb) {
    var c = garde.config && garde.config.pc;
    if (!c) return cb();
    ouvert(c.ip, c.port, function (a) {
      if (!a) { pc = { etat: 'absent', flux: false, vu: Date.now() }; return cb(); }
      ouvert(c.ip, c.port_flux, function (f) {
        pc = { etat: 'allumé', flux: f, vu: Date.now() };
        cb();
      });
    });
  }

  function paquet(mac) {
    var o = mac.split(/[:-]/).map(function (h) { return parseInt(h, 16); });
    var b = new Buffer(102);
    b.fill(0xff, 0, 6);
    for (var i = 0; i < 16; i++) for (var j = 0; j < 6; j++) b[6 + i * 6 + j] = o[j];
    return b;
  }

  function reveiller(cb) {
    var c = garde.config && garde.config.pc;
    if (!c) return cb('pas de PC dans la configuration');
    var s = dgram.createSocket('udp4'), envois = [], reste, erreur = null, reussis = 0;
    c.macs.forEach(function (m) {
      c.diffusion.forEach(function (ip) {
        for (var n = 0; n < 3; n++) envois.push([paquet(m), ip]);
      });
    });
    reste = envois.length;
    if (!reste) return cb('aucune adresse à réveiller');
    s.on('error', function (e) { if (reste > 0) { reste = -1; cb(e.message); } });
    s.bind(0, function () {
      try { s.setBroadcast(true); } catch (e) { erreur = e.message; }
      envois.forEach(function (x) {
        s.send(x[0], 0, 102, 9, x[1], function (e) {
          if (e) erreur = e.message; else reussis++;
          if (--reste === 0) { s.close(); cb(reussis ? null : erreur); }
        });
      });
    });
  }

  /* ---- Applis ---- */
  function parApi(id, avant, cb) {
    // Secours : l'API locale de la télé, celle que TizenBrew interroge déjà.
    var fini = false;
    function fin(e) { if (!fini) { fini = true; cb(e); } }
    var r = http.request({ host: '127.0.0.1', port: 8001, method: 'POST', path: '/api/v2/applications/' + encodeURIComponent(id), agent: false }, function (rep) {
      rep.resume();
      fin(rep.statusCode < 300 ? null : avant);
    });
    r.setTimeout(4000, function () { r.abort(); });
    r.on('error', function () { fin(avant); });
    r.end();
  }

  function lancer(id, cb) {
    var connu = ((garde.config && garde.config.applis) || []).some(function (a) { return a.id === id; });
    if (!connu) return cb('appli absente de la configuration');
    function issue(e) { if (!e) suivre(id); cb(e); }
    try {
      tizen.application.launch(id, function () { suivre(id); cb(null); }, function (e) { parApi(id, e.name || e.message, issue); });
    } catch (e) { parApi(id, e.name || e.message, issue); }
  }

  /* ---- Gardien : ramène Revenu quand l'appli lancée se ferme, et à l'allumage ----
     L'écran de TizenBrew est fermé dès qu'une autre appli s'ouvre ; ce service, lui, continue. */
  var TIZENBREW = 'xvvl3S1bvH.TizenBrewStandalone';
  var CONFIG_TB = '/home/owner/share/tizenbrewConfig.json';
  var PAS = 1500;
  var gardien = { etat: 'au repos' };
  var arrete = false, dernier = Date.now();
  var m = socle.memoire;                        // { suivie, eteinte } : survit aux mises à jour

  function lire(chemin, cb) {
    var fini = false;
    function fin(x) { if (!fini) { fini = true; cb(x); } }
    var r = http.get({ host: '127.0.0.1', port: 8001, path: '/api/v2/' + chemin, agent: false }, function (rep) {
      var t = '';
      rep.setEncoding('utf8');
      rep.on('data', function (d) { t += d; });
      rep.on('end', function () { try { fin(JSON.parse(t)); } catch (e) { fin(null); } });
    });
    r.setTimeout(3000, function () { r.abort(); });
    r.on('error', function () { fin(null); });
  }
  function visible(id, cb) { lire('applications/' + encodeURIComponent(id), function (a) { cb(a ? !!a.visible : null); }); }

  // Première appli de Revenu visible à l'écran, ou null.
  function autreVisible(cb) {
    var l = ((garde.config && garde.config.applis) || []).map(function (a) { return a.id; });
    (function suite() {
      if (!l.length) return cb(null);
      var id = l.shift();
      visible(id, function (v) { if (v) cb(id); else suite(); });
    })();
  }

  function ramener(raison) {
    function simple(e) {
      try {
        tizen.application.launch(TIZENBREW, function () { gardien.etat = raison + ', TizenBrew rouvert' + (e ? ' (' + e + ')' : ''); },
          function (x) { gardien.etat = raison + ', échec : ' + (x.name || x.message); });
      } catch (x) { gardien.etat = raison + ', échec : ' + (x.name || x.message); }
    }
    visible(TIZENBREW, function (v) {
      if (v) { gardien.etat = 'au repos'; return; }
      try {
        var moi = JSON.parse(fs.readFileSync(CONFIG_TB, 'utf8')).modules.filter(function (m) { return /\/revenu(-tv)?$/i.test(m); })[0];
        if (!moi) return simple('module introuvable');
        var i = moi.indexOf('/');
        // new Array : les tableaux littéraux du bac à sable ne sont pas ceux qu'attend l'API Tizen
        var valeur = new Array(1), donnees = new Array(1);
        valeur[0] = JSON.stringify({ moduleType: moi.slice(0, i), moduleName: moi.slice(i + 1), args: 'retour=1' });
        donnees[0] = new tizen.ApplicationControlData('module', valeur);
        tizen.application.launchAppControl(
          new tizen.ApplicationControl('http://tizen.org/appcontrol/operation/default', null, null, null, donnees), TIZENBREW,
          function () { gardien.etat = raison + ', Revenu rouvert'; }, function (e) { simple(e.name || e.message); });
      } catch (e) { simple(e.name || e.message); }
    });
  }

  function suivre(id) { m.suivie = { id: id, vue: false, absences: 0, depuis: Date.now() }; gardien.etat = 'attend l\u2019ouverture'; }

  function surveiller() {
    if (arrete) return;
    var saut = Date.now() - dernier > 60000;      // la télé a dormi : le service était figé
    dernier = Date.now();
    function encore() { if (!arrete) setTimeout(surveiller, PAS); }
    lire('', function (t) {
      if (!t || !t.device) return encore();
      if (t.device.PowerState && t.device.PowerState !== 'on') { m.eteinte = true; m.suivie = null; return encore(); }
      if (m.eteinte || saut) { m.eteinte = false; m.suivie = null; ramener('allumage'); return encore(); }
      var s = m.suivie;
      if (!s) return encore();
      visible(s.id, function (v) {
        if (s !== m.suivie || v === null) return encore();
        if (v) { s.vue = true; s.absences = 0; gardien.etat = 'surveille'; return encore(); }
        if (!s.vue) { if (Date.now() - s.depuis > 60000) { m.suivie = null; gardien.etat = 'appli jamais vue à l\u2019écran'; } return encore(); }
        if (++s.absences < 2) return encore();
        autreVisible(function (id) {
          if (s === m.suivie) { if (id) suivre(id); else { m.suivie = null; ramener('appli quittée'); } }
          encore();
        });
      });
    });
  }
  surveiller();

  // Ouvre YouTube sur une vidéo par DIAL, le protocole de diffusion que la télé expose ; sinon YouTube tout court.
  function video(id, cb) {
    var YT = '111299001912', fini = false;
    if (!/^[\w-]{11}$/.test(id)) return lancer(YT, cb);
    function fin(ok) { if (fini) return; fini = true; if (ok) { suivre(YT); cb(null); } else lancer(YT, cb); }
    var r = http.request({ host: '127.0.0.1', port: 8080, method: 'POST', path: '/ws/apps/YouTube', agent: false,
      headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Content-Length': id.length + 2 } }, function (rep) { rep.resume(); fin(rep.statusCode < 300); });
    r.setTimeout(4000, function () { r.abort(); });
    r.on('error', function () { fin(false); });
    r.end('v=' + id);
  }

  /* ---- Dialogue avec la page ---- */
  // Les icônes pèsent lourd : la page reçoit la liste des applis qui en ont une, puis les charge une à une.
  function sansIcones() {
    var c = garde.config, l = {};
    if (!c) return null;
    Object.keys(c).forEach(function (k) { l[k] = c[k]; });
    l.icones = Object.keys(c.icones || {});
    return l;
  }
  // Le socle a déjà vérifié l'origine de la demande.
  socle.repondre = function (q, s) {
    var u = q.url.split('?');
    s.setHeader('Content-Type', 'application/json; charset=utf-8');
    s.setHeader('Cache-Control', 'no-store');
    function dire(x) { s.end(JSON.stringify(x)); }
    function issue(e) { dire({ ok: !e, erreur: e || null }); }
    if (q.method === 'GET' && u[0] === '/etat') {
      return sonder(function () {
        dire({ version: VERSION, node: process.version, borne: garde.borne, config: sansIcones(), pc: pc, recherche: recherche, gardien: gardien.etat, paquet: socle.etat });
      });
    }
    if (q.method === 'GET' && u[0] === '/icone') {
      var i = garde.config && garde.config.icones && garde.config.icones[decodeURIComponent((u[1] || '').split('&')[0])];
      if (!i) { s.statusCode = 404; return s.end(); }
      s.setHeader('Content-Type', 'image/jpeg');
      return s.end(new Buffer(i, 'base64'));
    }
    if (q.method !== 'POST') { s.statusCode = 404; return s.end(); }
    q.resume();
    if (u[0] === '/lancer') return lancer(decodeURIComponent(u[1] || ''), issue);
    if (u[0] === '/video') return video(u[1] || '', issue);
    if (u[0] === '/reveil') return reveiller(issue);
    if (u[0] === '/chercher') { chercher(); return issue(null); }
    s.statusCode = 404; s.end();
  };
  socle.arreter = function () { arrete = true; };

  // À chaque démarrage : mise à jour discrète depuis la borne connue, sinon première recherche.
  if (garde.borne) demander(garde.borne, 2500, function () {});
  else chercher();

  }

  function ouvrir(brut) {
    var e = JSON.parse(brut), v = crypto.createVerify('RSA-SHA256');
    v.update(new Buffer(e.corps, 'utf8'));
    if (!v.verify(CLE, e.signature, 'base64')) throw new Error('signature refusée');
    return JSON.parse(e.corps);
  }
  function lancer(f) {
    if (socle.arreter) try { socle.arreter(); } catch (e) { /* l'ancien service se tait */ }
    socle.repondre = socle.arreter = null;
    f(require, tizen, socle);
    if (!socle.repondre) throw new Error('service muet');
  }
  function installer(p) {
    var code = p.fichiers['service.js'], avant = paquet;
    try {
      lancer(new Function('require', 'tizen', 'socle', new Buffer(code, 'base64').toString('utf8')));
      paquet = p;
      socle.etat = { n: p.n, message: 'à jour' };
      return true;
    } catch (e) {
      socle.etat = { n: avant.n, refus: p.n, message: 'mise à jour refusée : ' + e.message };
      try { lancer(avant.n ? new Function('require', 'tizen', 'socle', new Buffer(avant.fichiers['service.js'], 'base64').toString('utf8')) : interieur); } catch (x) { lancer(interieur); }
      return false;
    }
  }

  function verifier() {
    var ip = null;
    try { ip = JSON.parse(fs.readFileSync(CONFIG, 'utf8')).borne; } catch (e) { /* Mac pas encore trouvé */ }
    if (!ip) return;
    var r = http.get({ host: ip, port: PORT_BORNE, path: '/paquet.json?' + Math.max(paquet.n, socle.etat.refus || 0), agent: false }, function (rep) {
      if (rep.statusCode !== 200) return rep.resume();
      var l = [], t = 0;
      rep.on('data', function (d) { l.push(d); t += d.length; if (t > 2e7) r.abort(); });
      rep.on('end', function () {
        try {
          var brut = Buffer.concat(l).toString('utf8'), p = ouvrir(brut);
          if (p.n > paquet.n && installer(p)) fs.writeFileSync(RESERVE, brut);
        } catch (e) { socle.etat.message = e.message; }
      });
    });
    r.setTimeout(5000, function () { r.abort(); });
    r.on('error', function () { /* Mac éteint : on garde ce qu'on a */ });
  }

  var serveur = http.createServer(function (q, s) {
    var o = q.headers.origin, u = q.url.split('?')[0];
    if (q.headers.host !== '127.0.0.1:' + PORT || (o && o !== ORIGINE)) { s.statusCode = 403; return s.end(); }
    s.setHeader('Access-Control-Allow-Origin', ORIGINE);
    if (u === '/paquet') { s.setHeader('Cache-Control', 'no-store'); s.setHeader('Content-Type', 'application/json; charset=utf-8'); return s.end(JSON.stringify(socle.etat)); }
    var m = /^\/f\/\d+\/(.+)$/.exec(u);
    if (m) {
      if (!Object.prototype.hasOwnProperty.call(paquet.fichiers, m[1])) { s.statusCode = 404; return s.end(); }
      s.setHeader('Content-Type', TYPES[m[1].split('.').pop()] || 'application/octet-stream');
      s.setHeader('Cache-Control', 'max-age=86400');
      return s.end(new Buffer(paquet.fichiers[m[1]], 'base64'));
    }
    if (socle.repondre) return socle.repondre(q, s);
    s.statusCode = 503; s.end();
  });
  serveur.on('error', function () { /* une version précédente tient déjà le port */ });
  serveur.listen(PORT, '127.0.0.1');

  var garde = null;
  try { garde = ouvrir(fs.readFileSync(RESERVE, 'utf8')); } catch (e) { /* rien en réserve */ }
  if (!garde || !installer(garde)) if (!socle.repondre) lancer(interieur);
  verifier();
  setInterval(verifier, 20000);
})();
