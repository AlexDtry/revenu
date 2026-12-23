/* Revenu — deux axes : haut/bas choisit quoi, gauche/droite choisit combien de temps.
   La page tourne sur http://127.0.0.1:8081 (TizenBrew) ; l'objet tizen n'y existe pas,
   tout ce qui touche à la télé passe donc par le service. */
(function () {
  'use strict';
  const VERSION = '0.2.0';
  const SERVICE = 'http://127.0.0.1:8791';
  const MIN = 60000, H = 3600000, L = 1920;
  const $ = id => document.getElementById(id);
  const scene = $('scene');

  /* Couleurs de revenu : film d'oxyde de 0 à 60 nm sur l'acier, calculé par interférence. */
  const OXYDE = ['c9c5bf', 'c4bbae', 'bead95', 'b59775', 'a77953', '915242', '6f2751', '38216a', '00497f', '006c8f', '008699', '539aa0', '77a7a3']
    .map(h => [0, 2, 4].map(i => parseInt(h.substr(i, 2), 16)));
  // heures de sommeil restantes -> épaisseur du film (nm)
  const REVENU = [[10, 0], [9, 8], [8, 16], [7, 22], [6, 28], [5, 34], [4, 40], [3, 48], [0, 60]];

  let config = null, service = null, meteo = null, erreurMeteo = '';
  let choix = 0, items = [], durees = {}, lignes = [];
  let action = null;         // réveil en cours
  let message = '', messageT = 0;
  let axe = null;

  try { config = JSON.parse(localStorage.revenuConfig); } catch (e) { /* première fois */ }

  /* ---- Mots ---- */
  const deux = n => (n < 10 ? '0' : '') + n;
  const heure = t => { const d = new Date(t); return d.getHours() + ' h ' + deux(d.getMinutes()); };
  const heureCourte = t => new Date(t).getMinutes() ? heure(t) : new Date(t).getHours() + ' h';
  const duree = ms => { const m = Math.round(ms / MIN); return m < 60 ? m + ' min' : Math.floor(m / 60) + ' h' + (m % 60 ? ' ' + deux(m % 60) : ''); };
  const JOURS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
  const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
  const date = t => { const d = new Date(t); return JOURS[d.getDay()] + ' ' + (d.getDate() === 1 ? '1er' : d.getDate()) + ' ' + MOIS[d.getMonth()]; };

  /* ---- L'axe du temps : de maintenant au réveil ---- */
  function calculerAxe() {
    const t0 = Date.now(), r = config ? config.rythme : { preparation_min: 60, lever_libre: '10:00' };
    const hm = r.lever_libre.split(':').map(Number), libre = new Date(t0);
    libre.setHours(hm[0], hm[1], 0, 0);
    if (libre <= t0) libre.setDate(libre.getDate() + 1);
    const cours = (config && config.cours || []).find(c => c.d > t0) || null;
    let lever = +libre, prochain = null;
    if (cours && cours.d - r.preparation_min * MIN <= lever) {
      prochain = cours;
      lever = Math.max(cours.d - r.preparation_min * MIN, t0);
      if (lever - t0 < 10 * MIN) lever = cours.d;
    }
    const t1 = prochain ? Math.max(prochain.d, lever) + 20 * MIN : lever + 40 * MIN;
    const nuit = new Date(t0); nuit.setHours(3, 30, 0, 0); if (nuit < t0) nuit.setDate(nuit.getDate() + 1);
    axe = { t0, t1, lever, prochain, suivant: prochain ? null : cours, nuit: +nuit < lever, x: t => (t - t0) / (t1 - t0) * L };
  }
  function nm(t) {
    if (t >= axe.lever) return 0;
    let h = (axe.lever - t) / H;
    if (!axe.nuit) h *= 4;                    // en journée, la chauffe se joue sur les deux dernières heures
    if (h >= 10) return 0;
    for (let i = 1; i < REVENU.length; i++) if (h >= REVENU[i][0]) {
      const a = REVENU[i - 1], b = REVENU[i];
      return a[1] + (a[0] - h) / (a[0] - b[0]) * (b[1] - a[1]);
    }
    return 60;
  }
  function rvb(t) {
    const e = nm(t) / 5, i = Math.min(Math.floor(e), OXYDE.length - 2), f = e - i;
    return OXYDE[i].map((v, k) => Math.round(v + (OXYDE[i + 1][k] - v) * f));
  }
  const css = c => 'rgb(' + c.join() + ')';
  const encre = t => { const c = rvb(t); return c[0] * .3 + c[1] * .59 + c[2] * .11 > 112 ? 'sombre' : 'clair'; };
  // La même teinte, éclaircie pour rester lisible sur la calamine.
  const lisible = c => { const l = c[0] * .3 + c[1] * .59 + c[2] * .11, k = Math.max(0, (165 - l) / (255 - l)); return css(c.map(v => Math.round(v + (255 - v) * k))); };

  /* ---- Dessin ---- */
  function el(parent, nom, style, texte, classe) {
    const e = document.createElement(nom);
    Object.assign(e.style, style);
    if (texte != null) e.textContent = texte;
    if (classe) e.className = classe;
    parent.appendChild(e);
    return e;
  }

  function dessinerLame() {
    calculerAxe();
    const { t0, t1, lever, prochain, suivant, x } = axe, stops = [];
    for (let i = 0; i <= 60; i++) {
      const t = t0 + (t1 - t0) * i / 60;
      if (t < lever) stops.push(css(rvb(t)) + ' ' + x(t).toFixed(0) + 'px');
    }
    stops.push(css(rvb(lever - 1)) + ' ' + x(lever).toFixed(0) + 'px', css(OXYDE[0]) + ' ' + x(lever).toFixed(0) + 'px', css(OXYDE[0]) + ' ' + L + 'px');
    $('acier').style.background = 'linear-gradient(90deg,' + stops.join() + ')';

    const g = $('gravure'), pxh = x(t0 + H);
    g.textContent = '';
    const pas = pxh > 420 ? 5 : pxh > 130 ? 10 : 30, num = pxh > 135 ? 1 : pxh > 60 ? 2 : 3;
    for (let t = Math.ceil(t0 / (pas * MIN)) * pas * MIN; t < t1; t += pas * MIN) {
      const d = new Date(t), m = d.getMinutes(), px = x(t);
      el(g, 'i', { left: px - 1.5 + 'px', height: (m ? m % 30 ? 20 : 34 : 54) + 'px' }, null, encre(t));
      if (!m && d.getHours() % num === 0 && px > 70 && px < L - 70 && Math.abs(px - x(lever)) > 66)
        el(g, 'b', { left: px + 'px' }, d.getHours() === 0 ? 'minuit' : d.getHours() === 12 ? 'midi' : d.getHours() + ' h', encre(t));
    }
    el(g, 'u', { left: x(lever) + 'px' });

    $('horloge').textContent = heure(t0);
    // Le repère du lever se grave avant l'encoche, ou après si la place manque.
    const lv = $('lever'), apres = x(lever) < 900;
    lv.style.left = apres ? x(lever) + 28 + 'px' : 'auto';
    lv.style.right = apres ? 'auto' : L - x(lever) + 24 + 'px';
    lv.style.textAlign = apres ? 'left' : 'right';
    lv.className = apres ? 'sombre' : encre(lever - H * .6);
    lv.children[0].textContent = (axe.nuit ? 'Lever ' : 'Départ ') + heureCourte(lever);
    lv.children[1].textContent = prochain
      ? prochain.titre + (prochain.detail ? ' · ' + prochain.detail : '') + ', ' + heureCourte(prochain.d)
      : axe.nuit ? 'pas de cours' : '';

    $('jour').textContent = date(t0);
    dessinerTemps(num);
    dessinerFin();
  }

  function dessinerTemps(num) {
    const c = $('temps');
    c.textContent = '';
    if (!meteo) return;
    const { t0, t1, x } = axe;
    let sec = true;
    meteo.time.forEach((s, i) => {
      const t = s * 1000, px = x(t), pluie = meteo.precipitation[i];
      if (t < t0 - H || t > t1) return;
      // précipitations de l'heure écoulée : elles se posent avant le repère
      if (pluie >= .1) {
        const a = Math.max(0, x(t - H)), b = Math.min(L, px), h = Math.min(26, 5 + pluie * 7);
        if (b > a) el(c, 'i', { left: a + 'px', width: b - a + 'px', height: h + 'px' });
        if (sec && a > 150) el(c, 'u', { left: a + 'px' }, 'pluie');
        sec = false;
      } else sec = true;
      if (new Date(t).getHours() % num === 0 && px > 60 && px < L - 60)
        el(c, 'b', { left: px + 'px' }, Math.round(meteo.temperature_2m[i]) + '°');
    });
  }

  /* ---- La roue ---- */
  const POSES = { '-2': [-14, .27, .34], '-1': [66, .38, .62], '0': [212, 1, 1], '1': [358, .38, .62], '2': [438, .27, .34] };
  function construireRoue() {
    const garde = items.length > 1 && items[choix].nom;   // la toute première configuration ramène en tête
    items = config ? config.applis.slice() : [];
    if (config && config.pc) {
      const i = items.findIndex(a => a.flux);
      items.splice(i < 0 ? items.length : i + 1, 0, { nom: 'Le PC', sorte: 'pc' });
    }
    items.push({ nom: 'Réglages', sorte: 'reglages' });
    const souvenir = garde || localStorage.revenuDernier;
    choix = Math.max(0, items.findIndex(a => a.nom === souvenir));
    $('roue').textContent = '';
    lignes = items.map(a => { const e = el($('roue'), 'div', {}, a.nom); e.setAttribute('role', 'option'); return e; });
    placerRoue();
  }
  function placerRoue() {
    lignes.forEach((e, i) => {
      const d = i - choix, p = POSES[Math.max(-2, Math.min(2, d))], vu = Math.abs(d) <= 2;
      e.style.transform = 'translateY(' + (vu ? p[0] : p[0] + (d < 0 ? -60 : 60)) + 'px) scale(' + p[1] + ')';
      e.style.opacity = vu ? p[2] : 0;
      e.setAttribute('aria-selected', d === 0);
    });
  }

  /* ---- La fin ---- */
  const dureeDe = a => durees[a.nom] || a.minutes;
  function dire(genre, grand, petit, teinte, classe) {
    $('genre').textContent = genre;
    $('heure-fin').textContent = grand;
    $('reste').textContent = petit;
    scene.style.setProperty('--teinte', teinte || 'var(--craie-2)');
    $('fin').className = classe || '';
    scene.classList.toggle('sans-duree', classe === 'phrase' || classe === 'releve');
  }
  function etatPC() {
    if (!service) return 'inconnu';
    return service.pc.etat;
  }
  function dessinerFin() {
    const a = items[choix];
    if (!a) return;
    const pc = etatPC();
    if (action) {
      const s = Math.round((Date.now() - action.depuis) / 1000);
      dire(action.titre, s + ' s', action.phrase, null, 'phrase');
    } else if (a.sorte === 'pc') {
      dire('En ce moment', pc === 'allumé' ? 'Allumé' : pc === 'absent' ? 'Endormi' : 'Pas de nouvelles',
        pc === 'allumé' ? (service.pc.flux ? 'Prêt pour Moonlight' : 'Sunshine ne répond pas') : pc === 'absent' ? 'OK pour le réveiller' : 'Le service ne répond pas encore', null, 'phrase');
    } else if (a.sorte === 'reglages') {
      dire('', releve(), config ? 'OK pour rechercher le Mac' : 'Lance la borne, puis OK', null, 'releve');
    } else {
      const fin = axe.t0 + dureeDe(a) * MIN, reste = axe.lever - fin;
      dire(a.genre + ' de ' + duree(dureeDe(a) * MIN) + ', jusqu\u2019à', heure(fin),
        reste > 10 * H ? 'Lever à ' + heureCourte(axe.lever) : reste > 0 ? duree(reste) + (axe.nuit ? ' de sommeil ensuite' : ' avant de partir') : axe.nuit ? 'Tu verras le réveil sonner' : 'Tu seras en retard',
        lisible(rvb(Math.min(fin, axe.lever - 1))));
      $('jeu').style.transform = 'translateX(' + Math.min(L + 20, axe.x(fin)) + 'px)';
    }
    dessinerNote();
  }
  function dessinerNote() {
    const n = $('note'), a = items[choix];
    let t = '';
    if (Date.now() < messageT) t = message;
    else if (action) t = '';
    else if (a.flux && etatPC() === 'absent') t = 'Le PC dort. OK le réveille, puis ouvre Moonlight.';
    else if (a.flux && etatPC() === 'allumé' && !service.pc.flux) t = 'Le PC est allumé, mais Sunshine ne répond pas.';
    n.className = t ? 'vif' : '';
    if (!t && config) t = axe.prochain ? 'cours ' + (axe.prochain.lieu ? 'en ' + axe.prochain.lieu : 'à ' + heureCourte(axe.prochain.d))
      : axe.suivant ? 'prochain cours ' + date(axe.suivant.d) + ', ' + heureCourte(axe.suivant.d)
      : 'aucun cours au calendrier';
    n.textContent = t;
  }
  function signaler(t, s) { message = t; messageT = Date.now() + (s || 8) * 1000; dessinerFin(); }
  function releve() {
    const r = service && service.recherche;
    return [
      'Page ' + VERSION + ', service ' + (service ? service.version + ' (Node ' + service.node.slice(1) + ')' : 'absent'),
      service && service.version !== VERSION ? 'Service ancien : débranche la télé 10 s' : null,
      'Configuration : ' + (config ? new Date(config.faite).getDate() + '/' + (new Date(config.faite).getMonth() + 1) + ' à ' + heure(config.faite) : 'aucune'),
      r && r.etat !== 'repos' ? 'Recherche du Mac : ' + r.etat + (r.message ? ' (' + r.message + ')' : '') : null,
      'PC : ' + etatPC() + (service && service.pc.flux ? ', Sunshine prêt' : ''),
      service && service.gardien ? 'Gardien : ' + service.gardien : null,
      'Météo : ' + (meteo ? 'reçue' : erreurMeteo || 'en attente'),
      'Écran : ' + innerWidth + ' × ' + innerHeight
    ].filter(Boolean).join('\n');
  }

  /* ---- Service ---- */
  const appeler = (chemin, post) => fetch(SERVICE + chemin, { method: post ? 'POST' : 'GET' }).then(r => r.json());
  function relever() {
    return appeler('/etat').then(e => {
      service = e;
      if (e.config && (!config || config.faite !== e.config.faite)) {
        const premiere = !config;
        config = e.config;
        localStorage.revenuConfig = JSON.stringify(config);
        construireRoue();
        dessinerLame();
        if (premiere) chargerMeteo();
      } else dessinerFin();
      return e;
    }, () => { service = null; dessinerFin(); return null; });
  }
  function chargerMeteo() {
    if (!config) return;
    const m = config.meteo;
    fetch('https://api.open-meteo.com/v1/forecast?latitude=' + m.lat + '&longitude=' + m.lon + '&hourly=temperature_2m,precipitation&timeformat=unixtime&forecast_days=3')
      .then(r => { if (!r.ok) throw new Error(r.status); return r.json(); })
      .then(j => { meteo = j.hourly; erreurMeteo = ''; dessinerLame(); })
      .catch(e => { erreurMeteo = 'refusée (' + e.message + ')'; });
  }

  /* ---- Agir ---- */
  function lancer(a) {
    localStorage.revenuDernier = a.nom;
    scene.classList.add('part');
    appeler('/lancer?' + encodeURIComponent(a.id), true).then(r => {
      if (!r.ok) throw new Error(r.erreur);
      setTimeout(() => scene.classList.remove('part'), 6000);
    }).catch(e => {
      scene.classList.remove('part');
      signaler(e.message === 'NotFoundError' ? a.nom + ' n\u2019est pas installé sur cette télé.' : a.nom + ' ne s\u2019ouvre pas (' + e.message + ').');
    });
  }
  function reveiller(ensuite) {
    const moi = action = { depuis: Date.now(), titre: 'Réveil du PC', phrase: 'Retour pour annuler' };
    const finir = (t) => { if (action === moi) { action = null; t ? signaler(t) : dessinerFin(); } };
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
          if (ok) { moi.titre = 'PC allumé'; moi.phrase = 'J\u2019attends Sunshine'; moi.allume = moi.allume || Date.now(); }
          if (ok && Date.now() - moi.allume > 40000) return finir('Le PC est allumé, mais Sunshine ne répond pas.');
          if (s > 120) return finir('Le PC n\u2019a pas répondu en 2 min.');
          if (!ok && Date.now() - relance > 15000) { relance = Date.now(); appeler('/reveil', true).catch(() => {}); }
          setTimeout(guetter, 1500);
        });
      })();
    }, () => finir('Le service ne répond pas.'));
    dessinerFin();
  }
  function valider() {
    const a = items[choix];
    if (action || scene.classList.contains('part')) return;
    if (a.sorte === 'pc') return etatPC() === 'allumé' ? signaler('Le PC est déjà allumé.') : reveiller(null);
    if (a.sorte === 'reglages') return appeler('/chercher', true).then(relever, () => signaler('Le service ne répond pas.'));
    if (a.flux && etatPC() === 'absent') return reveiller(a);
    lancer(a);
  }

  let repetition = 0;
  function touche(e) {
    const k = e.keyCode;
    repetition = e.repeat ? repetition + 1 : 0;
    if (k === 38 || k === 40) {
      if (action) return;
      const n = Math.max(0, Math.min(items.length - 1, choix + (k === 40 ? 1 : -1)));
      if (n !== choix) { choix = n; messageT = 0; placerRoue(); dessinerFin(); }
    } else if (k === 37 || k === 39) {
      const a = items[choix];
      if (action || a.sorte) return;
      const pas = repetition > 6 ? 30 : 10, max = Math.floor((axe.t1 - axe.t0) / MIN / 10) * 10;
      const d = dureeDe(a);
      const n = k === 39 ? Math.floor(d / 10) * 10 + pas : Math.ceil(d / 10) * 10 - pas;
      durees[a.nom] = Math.max(10, Math.min(Math.max(10, max), n));
      dessinerFin();
    } else if (k === 13) { if (!e.repeat) valider(); }
    else if (k === 10009 || k === 27) {
      if (action) { action = null; dessinerFin(); }
      else history.back();                    // rend la main à TizenBrew
    } else return;
    e.preventDefault();
  }

  /* ---- Vie de la page ---- */
  function cadrer() {
    const k = Math.min(innerWidth / 1920, innerHeight / 1080);
    scene.style.transform = k === 1 ? '' : 'scale(' + k + ')';
  }
  function minute() { dessinerLame(); setTimeout(minute, MIN - Date.now() % MIN + 50); }
  function veiller() {
    const pres = items[choix] && (items[choix].flux || items[choix].sorte);
    const suite = () => setTimeout(veiller, !config || !service ? 1500 : pres ? 4000 : 20000);
    if (document.hidden || action) return suite();
    relever().then(suite);
  }
  addEventListener('keydown', touche);
  addEventListener('resize', cadrer);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return;
    scene.classList.remove('part');
    dessinerLame(); relever(); chargerMeteo();
  });

  cadrer();
  construireRoue();
  minute();
  veiller();
  chargerMeteo();
  setInterval(chargerMeteo, 20 * MIN);
  setInterval(() => { if (action) dessinerFin(); else if (messageT && Date.now() > messageT) { messageT = 0; dessinerNote(); } }, 1000);
})();
