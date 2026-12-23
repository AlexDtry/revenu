/* Revenu — l'accueil de la télé : tes applis, devant une dune éclairée à l'heure qu'il est.
   La page tourne sur http://127.0.0.1:8081 (TizenBrew) ; l'objet tizen n'y existe pas,
   tout ce qui touche à la télé passe donc par le service. */
(function () {
  'use strict';
  const VERSION = '0.5.0', PAQUET = window.REVENU || { base: '', n: 0 };
  const SERVICE = 'http://127.0.0.1:8791';
  const MIN = 60000, H = 3600000, COL = 5, PASX = 340, PASY = 270;
  const $ = id => document.getElementById(id);
  const scene = $('scene');

  let config = null, service = null, meteo = null, erreurMeteo = '';
  let choix = 0, items = [], tuiles = [];
  let action = null;         // réveil en cours
  let message = '', messageT = 0;
  let panneau = -1;          // ligne visée dans les réglages, -1 si fermé

  try { config = JSON.parse(localStorage.revenuConfig); } catch (e) { /* première fois */ }

  /* ---- Mots ---- */
  const deux = n => (n < 10 ? '0' : '') + n;
  const heure = t => { const d = new Date(t); return d.getHours() + ' h ' + deux(d.getMinutes()); };
  const heureCourte = t => new Date(t).getMinutes() ? heure(t) : new Date(t).getHours() + ' h';
  const JOURS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
  const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
  const date = t => { const d = new Date(t); return JOURS[d.getDay()] + ' ' + (d.getDate() === 1 ? '1er' : d.getDate()) + ' ' + MOIS[d.getMonth()]; };
  const minuit = t => new Date(t).setHours(0, 0, 0, 0);

  function el(parent, nom, classe, texte) {
    const e = document.createElement(nom);
    if (classe) e.className = classe;
    if (texte != null) e.textContent = texte;
    parent.appendChild(e);
    return e;
  }

  /* ---- Le paysage suit le soleil ---- */
  let lumiere = '';
  function eclairer() {
    const t = Date.now();
    let lever = new Date(t).setHours(7, 30, 0, 0), coucher = new Date(t).setHours(19, 30, 0, 0);
    if (meteo && meteo.daily) meteo.daily.sunrise.forEach((s, i) => {
      if (minuit(s * 1000) === minuit(t)) { lever = s * 1000; coucher = meteo.daily.sunset[i] * 1000; }
    });
    const l = t < lever - 40 * MIN || t > coucher + 45 * MIN ? 'nuit' : t < lever + 70 * MIN ? 'aube' : t < coucher - 60 * MIN ? 'jour' : 'soir';
    if (l === lumiere) return;
    lumiere = l;
    const im = new Image();
    im.onload = () => {
      if (l !== lumiere) return;
      const i = el($('fond'), 'i');
      i.style.backgroundImage = 'url(' + PAQUET.base + 'fonds/' + l + '.jpg)';
      i.offsetWidth;                                    // force le départ du fondu
      i.className = 'vu';
      setTimeout(() => { while ($('fond').children.length > 1) $('fond').removeChild($('fond').firstChild); }, 2000);
    };
    im.src = PAQUET.base + 'fonds/' + l + '.jpg';
  }

  /* ---- Heure, météo, cours ---- */
  function dessinerTete() {
    const t = Date.now(), d = new Date(t), l = [];
    $('horloge').textContent = d.getHours() + ':' + deux(d.getMinutes());
    $('jour').textContent = date(t);
    if (meteo) {
      const h = meteo.hourly, i = Math.max(0, h.time.findIndex(s => s * 1000 > t) - 1);
      const p = h.precipitation;                        // cumul de l'heure écoulée
      let ciel = '';
      if (p[i + 1] >= .1) ciel = 'il pleut';
      else for (let k = i + 2; k < i + 13 && !ciel; k++) if (p[k] >= .1) ciel = 'pluie vers ' + new Date(h.time[k - 1] * 1000).getHours() + ' h';
      l.push(Math.round(h.temperature_2m[i]) + '°' + (ciel ? ', ' + ciel : ''));
    }
    const c = (config && config.cours || []).find(x => x.d > t);
    if (c && c.d - t < 36 * H) {
      l.push(c.titre + (minuit(c.d) === minuit(t) ? ' à ' : ' demain à ') + heureCourte(c.d) + (c.lieu ? ', ' + c.lieu : ''));
    }
    $('infos').textContent = l.join('\n');
    $('coin').children[0].textContent = $('horloge').textContent;
    $('coin').children[1].textContent = l.join('\n');
    $('heures').textContent = '';
    if (meteo) {
      const h = meteo.hourly, i = h.time.findIndex(s => s * 1000 > t);
      for (let k = i; i >= 0 && k < i + 8 && k < h.time.length; k++) {
        const e = el($('heures'), 'div', '', new Date(h.time[k] * 1000).getHours() + ' h');
        el(e, 'b', '', Math.round(h.temperature_2m[k]) + '°');
        if (h.precipitation[k + 1] >= .1) el(e, 'u', '', 'pluie');
      }
    }
    eclairer();
  }

  /* ---- Les tuiles ---- */
  const TRAITS = {
    pc: ['#5b6cf0', '#2b2f8f', '<rect x="14" y="20" width="92" height="60" rx="8"/><path d="M60 80v20M38 102h44"/>'],
    reglages: ['#8d93a5', '#4b5061', '<path d="M16 34h48M88 34h16M16 60h14M54 60h50M16 86h42M82 86h22"/><circle cx="76" cy="34" r="11"/><circle cx="42" cy="60" r="11"/><circle cx="70" cy="86" r="11"/>'],
    'org.tizen.browser': ['#35b6e8', '#1261b8', '<circle cx="60" cy="60" r="44"/><path d="M16 60h88M60 16c-32 26-32 62 0 88M60 16c32 26 32 62 0 88"/>']
  };
  function construire() {
    const garde = items.length > 1 && items[choix].nom;   // la toute première configuration ramène en tête
    items = config ? config.applis.slice() : [];
    if (config && config.pc) items.push({ nom: 'PC', sorte: 'pc' });
    items.push({ nom: 'Réglages', sorte: 'reglages' });
    choix = Math.max(0, items.findIndex(a => a.nom === (garde || localStorage.revenuDernier)));
    $('grille').textContent = '';
    tuiles = items.map(a => {
      const e = el($('grille'), 'div', 'tuile'), t = TRAITS[a.sorte || a.id];
      e.setAttribute('role', 'option');
      el(e, 'div', 'ombre');
      const c = el(e, 'div', 'carte');
      if (config && (config.icones || []).indexOf(a.id) >= 0) c.style.backgroundImage = 'url("' + SERVICE + '/icone?' + encodeURIComponent(a.id) + '&' + config.faite + '")';
      else if (t) {
        c.style.background = 'linear-gradient(160deg,' + t[0] + ',' + t[1] + ')';
        c.innerHTML = '<svg viewBox="0 0 120 120">' + t[2] + '</svg>';
      } else el(c, 'span', '', a.nom);
      el(c, 'div', 'reflet');
      el(e, 'b', '', a.nom);
      return e;
    });
    placer();
  }
  function placer(pousse) {
    const rang = Math.floor(choix / COL), p = pousse || [0, 0];
    tuiles.forEach((e, i) => {
      const vise = i === choix;
      e.style.transform = 'translate(' + (i % COL * PASX + (vise ? p[0] : 0)) + 'px,' + (Math.floor(i / COL) * PASY + (vise ? p[1] : 0)) + 'px) scale(' + (vise ? 1.14 : 1) + ')';
      e.classList.toggle('vise', vise);
      e.setAttribute('aria-selected', vise);
    });
    const n = Math.ceil(items.length / COL);
    scene.classList.toggle('bas', rang > 0);
    // première rangée : l'étagère en bas ; ensuite, la grille monte et se centre
    $('tout').style.transform = 'translateY(' + (rang ? -(776 - (1080 - (n * PASY - 90)) / 2) : 0) + 'px)';
    dessinerAvis();
    dessinerUne();
  }

  /* ---- Avis : une phrase, seulement quand elle sert ---- */
  const etatPC = () => service ? service.pc.etat : 'inconnu';
  function dessinerAvis() {
    const a = items[choix], pc = etatPC();
    let t = '';
    if (action) t = action.titre + ', ' + Math.round((Date.now() - action.depuis) / 1000) + ' s. Retour pour annuler.';
    else if (Date.now() < messageT) t = message;
    else if (!config) t = 'Je cherche ta configuration sur le Mac.';
    else if (a.flux && pc === 'absent') t = 'Le PC dort. OK le réveille, puis ouvre Moonlight.';
    else if (a.flux && pc === 'allumé' && !service.pc.flux) t = 'Le PC est allumé, mais Sunshine ne répond pas.';
    else if (a.sorte === 'pc') t = pc === 'allumé' ? 'Le PC est allumé.' : pc === 'absent' ? 'Le PC dort. OK pour le réveiller.' : 'Je n\u2019ai pas encore de nouvelles du PC.';
    if (t) $('avis').firstElementChild.textContent = t;
    $('avis').className = t && panneau < 0 ? 'vu' : '';
    if (panneau >= 0) dessinerPanneau();
  }
  function signaler(t, s) { message = t; messageT = Date.now() + (s || 8) * 1000; dessinerAvis(); }

  /* ---- Réglages ---- */
  const REGLAGES = [
    ['Rechercher le Mac', () => appeler('/chercher', true).then(relever, () => signaler('Le service ne répond pas.'))],
    ['Ouvrir le menu de TizenBrew', () => history.back()]
  ];
  function releve() {
    const r = service && service.recherche;
    return [
      'Page ' + VERSION + ', service ' + (service ? service.version + ' (Node ' + service.node.slice(1) + ')' : 'absent'),
      service && service.paquet ? 'Mises à jour : ' + service.paquet.message + (PAQUET.n ? ', du ' + new Date(PAQUET.n).getDate() + '/' + (new Date(PAQUET.n).getMonth() + 1) + ' à ' + heure(PAQUET.n) : '') : null,
      'Configuration : ' + (config ? new Date(config.faite).getDate() + '/' + (new Date(config.faite).getMonth() + 1) + ' à ' + heure(config.faite) : 'aucune'),
      r && r.etat !== 'repos' ? 'Recherche du Mac : ' + r.etat + (r.message ? ' (' + r.message + ')' : '') : null,
      'PC : ' + etatPC() + (service && service.pc.flux ? ', Sunshine prêt' : ''),
      service && service.gardien ? 'Gardien : ' + service.gardien : null,
      'Météo : ' + (meteo ? 'reçue' : erreurMeteo || 'en attente'),
      'Écran : ' + innerWidth + ' × ' + innerHeight
    ].filter(Boolean).join('\n');
  }
  function dessinerPanneau() {
    const p = $('panneau');
    p.children[0].textContent = 'Réglages';
    p.children[1].textContent = releve();
    $('choix').textContent = '';
    REGLAGES.forEach((r, i) => el($('choix'), 'div', i === panneau ? 'vise' : '', r[0]));
  }
  function ouvrirPanneau(n) {
    panneau = n;
    scene.classList.toggle('reglages', n >= 0);
    dessinerAvis();
  }

  /* ---- À la une : ce qui marche en ce moment dans l'appli choisie ----
     Catalogues au protocole public des extensions Stremio, titres français de Wikidata. */
  const CAT = 'https://7a82163c306e-stremio-netflix-catalog-addon.baby-beamup.club/catalog/', CINE = 'https://v3-cinemeta.strem.io/catalog/';
  const paire = (b, i) => [b + 'movie/' + i + '.json', b + 'series/' + i + '.json'];
  const SOURCES = {
    '3201907018807': ['Populaire sur Netflix', paire(CAT, 'nfx')],
    '3201512006785': ['Populaire sur Prime Video', paire(CAT, 'amp')],
    '3201901017640': ['Populaire sur Disney+', paire(CAT, 'dnp')],
    '3202010022094': ['Populaire sur Canal+', paire(CAT, 'cpd')],
    '111299001912': ['Bandes-annonces du moment', [CINE + 'movie/top.json'], true]
  };
  const GENRES = { Action: 'Action', Adventure: 'Aventure', Animation: 'Animation', Biography: 'Biographie', Comedy: 'Comédie', Crime: 'Policier', Documentary: 'Documentaire', Drama: 'Drame', Family: 'Famille', Fantasy: 'Fantastique', History: 'Histoire', Horror: 'Horreur', Music: 'Musique', Musical: 'Comédie musicale', Mystery: 'Mystère', Romance: 'Romance', 'Sci-Fi': 'Science-fiction', Sport: 'Sport', Thriller: 'Thriller', War: 'Guerre', Western: 'Western' };
  let une = {}, rangUne = {}, haut = false, montree = '', tour = 0;
  try { une = JSON.parse(localStorage.revenuUne).s; } catch (e) { /* première fois */ }

  const json = u => fetch(u).then(r => { if (!r.ok) throw new Error(r.status); return r.json(); });
  function chargerUne() {
    try { if (Date.now() - JSON.parse(localStorage.revenuUne).t < 6 * H) return; } catch (e) { /* rien en réserve */ }
    const neuf = {};
    Promise.all(Object.keys(SOURCES).map(id => Promise.all(SOURCES[id][1].map(json)).then(rs => {
      const l = [], vus = {}, an = new Date().getFullYear();
      const listes = rs.map(r => r.metas.filter(m => m.background && m.logo && (!SOURCES[id][2] || m.trailers && m.trailers.length && parseInt(m.year, 10) >= an - 1)));
      for (let i = 0; l.length < 6 && i < 12; i++) listes.forEach(x => {
        const m = x[i];
        if (!m || vus[m.id] || l.length >= 6) return;
        vus[m.id] = 1;
        l.push({ id: m.id, nom: m.name, fond: m.background, logo: m.logo, note: +m.imdbRating || 0, min: parseInt(m.runtime, 10) || 0, serie: m.type === 'series',
          genres: (m.genres || []).map(g => GENRES[g]).filter(Boolean).slice(0, 2), video: m.trailers && m.trailers[0] && m.trailers[0].source });
      });
      if (l.length) neuf[id] = l;
    }).catch(() => {}))).then(() => {
      const tous = [].concat.apply([], Object.keys(neuf).map(k => neuf[k]));
      if (!tous.length) return;
      const q = 'SELECT ?t ?iLabel ?iDescription WHERE { VALUES ?t {' + tous.map(m => '"' + m.id + '"').join(' ') + '} ?i wdt:P345 ?t. SERVICE wikibase:label { bd:serviceParam wikibase:language "fr". } }';
      return json('https://query.wikidata.org/sparql?format=json&query=' + encodeURIComponent(q)).then(r => {
        const fr = {};
        r.results.bindings.forEach(b => { fr[b.t.value] = b; });
        tous.forEach(m => {
          const b = fr[m.id];
          if (!b) return;
          if (!/^Q\d+$/.test(b.iLabel.value)) m.titre = b.iLabel.value;
          if (b.iDescription) m.mots = b.iDescription.value.replace(/\.$/, '');
        });
      }, () => {}).then(() => {
        une = neuf;
        localStorage.revenuUne = JSON.stringify({ t: Date.now(), s: neuf });
        dessinerUne();
      });
    });
  }

  const uneDe = a => a && a.id && une[a.id] || null;
  const simple = s => s.toLowerCase().replace(/[^a-z0-9]/g, '');
  function dessinerUne(sens) {
    const a = items[choix], l = Math.floor(choix / COL) === 0 ? uneDe(a) : null;
    if (Math.floor(choix / COL) > 0) return;            // plus bas, le fond reste, assombri
    if (!l) { haut = false; montree = ''; scene.classList.remove('contenu', 'haut'); return; }
    if (sens) rangUne[a.id] = ((rangUne[a.id] || 0) + sens + l.length) % l.length;
    const n = rangUne[a.id] || 0, m = l[n], cle = a.id + n;
    scene.classList.toggle('haut', haut);
    $('note').innerHTML = '';
    el($('note'), 'span', '', a.id === '111299001912' ? 'OK pour voir la bande-annonce' : 'OK pour ouvrir ' + a.nom);
    if (cle === montree) return scene.classList.add('contenu');
    montree = cle;
    // Le fond et le logo d'abord : rien ne change à l'écran tant qu'ils ne sont pas là.
    const fond = new Image(), logo = new Image();
    let reste = 2, sansLogo = false;
    const pret = () => {
      if (--reste || montree !== cle) return;
      const i = el($('affiche'), 'i');
      i.style.backgroundImage = 'url("' + m.fond + '")';
      i.offsetWidth;
      i.className = 'vu';
      setTimeout(() => { while ($('affiche').children.length > 1 && $('affiche').lastChild === i) $('affiche').removeChild($('affiche').firstChild); }, 700);
      $('rubrique').textContent = SOURCES[a.id][0];
      $('logo').textContent = '';
      $('logo').style.backgroundImage = sansLogo ? 'none' : 'url("' + m.logo + '")';
      if (sansLogo) el($('logo'), 'span', '', m.titre || m.nom);
      const autre = !sansLogo && m.titre && simple(m.titre) !== simple(m.nom);
      $('une').className = autre ? '' : 'court';
      $('une').children[2].textContent = autre ? m.titre : '';
      const mots = m.mots || (m.serie ? 'série' : 'film');
      $('fiche').textContent = mots.charAt(0).toUpperCase() + mots.slice(1) + '\n' +
        [m.genres.join(', '), m.min && !m.serie ? (m.min < 60 ? m.min + ' min' : Math.floor(m.min / 60) + ' h ' + deux(m.min % 60)) : '', m.note ? String(m.note).replace('.', ',') + ' sur IMDb' : ''].filter(Boolean).join('\u2003');
      $('points').textContent = '';
      l.forEach((x, k) => el($('points'), 'i', k === n ? 'vu' : ''));
      scene.classList.add('contenu');
    };
    fond.onload = logo.onload = pret;
    logo.onerror = () => { sansLogo = true; pret(); };
    fond.onerror = () => { if (montree === cle && l.length > 1) { l.splice(n, 1); rangUne[a.id] = 0; montree = ''; dessinerUne(); } };
    fond.src = m.fond; logo.src = m.logo;
  }
  function tourner() {
    clearInterval(tour);
    tour = setInterval(() => { if (!document.hidden && !action && panneau < 0 && !scene.classList.contains('veille')) dessinerUne(1); }, 10000);
  }

  /* ---- Veille ---- */
  let sommeil = 0;
  function reveilEcran() {
    clearTimeout(sommeil);
    sommeil = setTimeout(() => { if (!action && panneau < 0) scene.classList.add('veille'); }, 3 * MIN);
    if (!scene.classList.contains('veille')) return false;
    scene.classList.remove('veille');
    return true;
  }

  /* ---- Service ---- */
  const appeler = (chemin, post) => fetch(SERVICE + chemin, { method: post ? 'POST' : 'GET' }).then(r => r.json());
  function relever() {
    return appeler('/etat').then(e => {
      service = e;
      if (e.paquet && e.paquet.n !== PAQUET.n && Date.now() - derniereTouche > 4000 && !action) { location.reload(); return e; }
      if (e.config && (!config || config.faite !== e.config.faite || !config.icones)) {
        const premiere = !config;
        config = e.config;
        localStorage.revenuConfig = JSON.stringify(config);
        construire();
        dessinerTete();
        if (premiere) chargerMeteo();
      } else dessinerAvis();
      return e;
    }, () => { service = null; dessinerAvis(); return null; });
  }
  function chargerMeteo() {
    if (!config) return;
    const m = config.meteo;
    fetch('https://api.open-meteo.com/v1/forecast?latitude=' + m.lat + '&longitude=' + m.lon + '&hourly=temperature_2m,precipitation&daily=sunrise,sunset&timezone=auto&timeformat=unixtime&forecast_days=3')
      .then(r => { if (!r.ok) throw new Error(r.status); return r.json(); })
      .then(j => { meteo = j; erreurMeteo = ''; dessinerTete(); })
      .catch(e => { erreurMeteo = 'refusée (' + e.message + ')'; });
  }

  /* ---- Agir ---- */
  function lancer(a) {
    localStorage.revenuDernier = a.nom;
    const e = tuiles[choix];
    e.style.transform = e.style.transform.replace(/scale\(.*\)/, 'scale(1.3)');
    scene.classList.add('part');
    const revenir = () => { scene.classList.remove('part'); placer(); };
    const m = haut && a.id === '111299001912' && uneDe(a)[rangUne[a.id] || 0];
    appeler(m ? '/video?' + m.video : '/lancer?' + encodeURIComponent(a.id), true).then(r => {
      if (!r.ok) throw new Error(r.erreur);
      setTimeout(revenir, 6000);
    }).catch(e => {
      revenir();
      signaler(e.message === 'NotFoundError' ? a.nom + ' n\u2019est pas installé sur cette télé.' : a.nom + ' ne s\u2019ouvre pas (' + e.message + ').');
    });
  }
  function reveiller(ensuite) {
    const moi = action = { depuis: Date.now(), titre: 'Réveil du PC' };
    const finir = (t) => { if (action === moi) { action = null; t ? signaler(t) : dessinerAvis(); } };
    appeler('/reveil', true).then(r => {
      if (!r.ok) return finir('Réveil impossible : ' + r.erreur + '.');
      let relance = Date.now();
      (function guetter() {
        if (action !== moi) return;
        relever().then(e => {
          if (action !== moi) return;
          const s = (Date.now() - moi.depuis) / 1000, ok = e && e.pc.etat === 'allumé';
          if (ok && !ensuite) return finir('Le PC est réveillé.');
          if (ok && e.pc.flux) { action = null; return lancer(ensuite); }
          if (ok) { moi.titre = 'PC allumé, j\u2019attends Sunshine'; moi.allume = moi.allume || Date.now(); }
          if (ok && Date.now() - moi.allume > 40000) return finir('Le PC est allumé, mais Sunshine ne répond pas.');
          if (s > 120) return finir('Le PC n\u2019a pas répondu en 2 min.');
          if (!ok && Date.now() - relance > 15000) { relance = Date.now(); appeler('/reveil', true).catch(() => {}); }
          setTimeout(guetter, 1500);
        });
      })();
    }, () => finir('Le service ne répond pas.'));
    dessinerAvis();
  }
  function valider() {
    const a = items[choix];
    if (action || scene.classList.contains('part')) return;
    if (panneau >= 0) return REGLAGES[panneau][1]();
    if (a.sorte === 'reglages') return ouvrirPanneau(0);
    if (a.sorte === 'pc') return etatPC() === 'allumé' ? signaler('Le PC est déjà allumé.') : reveiller(null);
    if (a.flux && etatPC() === 'absent') return reveiller(a);
    lancer(a);
  }

  let retourBute = 0, derniereTouche = 0;
  function aller(dx, dy) {
    if (panneau >= 0) { if (dy) ouvrirPanneau(Math.max(0, Math.min(REGLAGES.length - 1, panneau + dy))); return; }
    if (haut) {
      if (dx) { tourner(); dessinerUne(dx); } else if (dy > 0) { haut = false; dessinerUne(); }
      return;
    }
    if (dy < 0 && choix < COL && scene.classList.contains('contenu')) { haut = true; tourner(); dessinerUne(); return; }
    let n = choix + dx + dy * COL;
    if (dy > 0 && n >= items.length && Math.floor(choix / COL) < Math.floor((items.length - 1) / COL)) n = items.length - 1;
    const bute = n < 0 || n >= items.length || (dx && Math.floor(n / COL) !== Math.floor(choix / COL));
    clearTimeout(retourBute);
    if (bute) { placer([dx * 14, dy * 10]); retourBute = setTimeout(placer, 110); return; }
    choix = n; messageT = 0; tourner();
    placer();
  }
  function touche(e) {
    const k = e.keyCode;
    derniereTouche = Date.now();
    if (reveilEcran()) { e.preventDefault(); return; }
    if (k >= 37 && k <= 40) { if (!action && !scene.classList.contains('part')) aller(k === 37 ? -1 : k === 39 ? 1 : 0, k === 38 ? -1 : k === 40 ? 1 : 0); }
    else if (k === 13) { if (!e.repeat) valider(); }
    else if (k === 10009 || k === 27) {
      if (action) { action = null; dessinerAvis(); }
      else if (panneau >= 0) ouvrirPanneau(-1);
      else if (haut) { haut = false; dessinerUne(); }
      else { choix = 0; placer(); }                     // ici, c'est l'accueil : Retour ramène en haut
    } else return;
    e.preventDefault();
  }

  /* ---- Vie de la page ---- */
  function cadrer() {
    const k = Math.min(innerWidth / 1920, innerHeight / 1080);
    scene.style.transform = k === 1 ? '' : 'scale(' + k + ')';
  }
  function minute() { dessinerTete(); setTimeout(minute, MIN - Date.now() % MIN + 50); }
  function veiller() {
    const pres = panneau >= 0 || items[choix] && (items[choix].flux || items[choix].sorte);
    const suite = () => setTimeout(veiller, !config || !service ? 1500 : pres ? 4000 : 20000);
    if (document.hidden || action) return suite();
    relever().then(suite);
  }
  addEventListener('keydown', touche);
  addEventListener('resize', cadrer);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return;
    scene.classList.remove('part');
    placer(); dessinerTete(); relever(); chargerMeteo(); chargerUne(); reveilEcran();
  });

  cadrer();
  construire();
  minute();
  veiller();
  chargerMeteo();
  chargerUne();
  tourner();
  reveilEcran();
  setInterval(() => { chargerMeteo(); chargerUne(); }, 20 * MIN);
  setInterval(() => { if (action || messageT && Date.now() > messageT) { if (!action) messageT = 0; dessinerAvis(); } }, 1000);
})();
