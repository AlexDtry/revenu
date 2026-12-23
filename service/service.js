/* Service Node de Revenu, exécuté par TizenBrew (Node 4.4 sur Tizen 5.0 : ES5 seulement).
   Il fait ce que la page ne peut pas faire : lancer une appli, réveiller le PC, sonder le réseau.
   Aucune donnée personnelle ici : tout vient de la borne, sur le réseau local, et reste sur la télé. */
'use strict';
(function () {
  var http = require('http');
  var net = require('net');
  var dgram = require('dgram');
  var os = require('os');
  var fs = require('fs');

  var VERSION = '0.2.0';
  var PORT = 8791;
  var PORT_BORNE = 8790;
  var FICHIER = '/home/owner/share/revenu.json';
  var ORIGINE = 'http://127.0.0.1:8081';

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
      rep.on('data', function (d) { t += d; if (t.length > 1e6) r.abort(); });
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
  var suivie = null, eteinte = false, dernier = Date.now();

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

  function suivre(id) { suivie = { id: id, vue: false, absences: 0, depuis: Date.now() }; gardien.etat = 'attend l\u2019ouverture'; }

  function surveiller() {
    var saut = Date.now() - dernier > 60000;      // la télé a dormi : le service était figé
    dernier = Date.now();
    function encore() { setTimeout(surveiller, PAS); }
    lire('', function (t) {
      if (!t || !t.device) return encore();
      if (t.device.PowerState && t.device.PowerState !== 'on') { eteinte = true; suivie = null; return encore(); }
      if (eteinte || saut) { eteinte = false; suivie = null; ramener('allumage'); return encore(); }
      var s = suivie;
      if (!s) return encore();
      visible(s.id, function (v) {
        if (s !== suivie || v === null) return encore();
        if (v) { s.vue = true; s.absences = 0; gardien.etat = 'surveille'; return encore(); }
        if (!s.vue) { if (Date.now() - s.depuis > 60000) { suivie = null; gardien.etat = 'appli jamais vue à l\u2019écran'; } return encore(); }
        if (++s.absences < 2) return encore();
        autreVisible(function (id) {
          if (s === suivie) { if (id) suivre(id); else { suivie = null; ramener('appli quittée'); } }
          encore();
        });
      });
    });
  }
  surveiller();

  /* ---- Dialogue avec la page ---- */
  var serveur = http.createServer(function (q, s) {
    var o = q.headers.origin, u = q.url.split('?');
    if (q.headers.host !== '127.0.0.1:' + PORT || (o && o !== ORIGINE)) { s.statusCode = 403; return s.end(); }
    s.setHeader('Access-Control-Allow-Origin', ORIGINE);
    s.setHeader('Content-Type', 'application/json; charset=utf-8');
    s.setHeader('Cache-Control', 'no-store');
    function dire(x) { s.end(JSON.stringify(x)); }
    function issue(e) { dire({ ok: !e, erreur: e || null }); }
    if (q.method === 'GET' && u[0] === '/etat') {
      return sonder(function () {
        dire({ version: VERSION, node: process.version, borne: garde.borne, config: garde.config, pc: pc, recherche: recherche, gardien: gardien.etat });
      });
    }
    if (q.method !== 'POST') { s.statusCode = 404; return s.end(); }
    q.resume();
    if (u[0] === '/lancer') return lancer(decodeURIComponent(u[1] || ''), issue);
    if (u[0] === '/reveil') return reveiller(issue);
    if (u[0] === '/chercher') { chercher(); return issue(null); }
    s.statusCode = 404; s.end();
  });
  serveur.on('error', function () { /* une version précédente tient déjà le port : on lui laisse */ });
  serveur.listen(PORT, '127.0.0.1');

  // À chaque démarrage : mise à jour discrète depuis la borne connue, sinon première recherche.
  if (garde.borne) demander(garde.borne, 2500, function () {});
  else chercher();
})();
