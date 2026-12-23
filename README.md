# Revenu

Module d'application TizenBrew : un accueil plein écran pour une télé Samsung (Tizen 5.0, Chromium 63).

Haut/bas choisit quoi regarder, gauche/droite choisit combien de temps. Une lame d'acier va de maintenant au réveil et prend les couleurs de revenu (paille, bronze, pourpre, bleu) à mesure que la nuit raccourcit.

Le module ne contient aucune donnée personnelle. À la première ouverture, son service cherche sur le réseau local une machine qui répond à `http://<machine>:8790/revenu.json`, puis garde la réponse sur la télé.

Police : Saira Semi Condensed (SIL OFL, voir `app/polices/OFL.txt`). Météo : Open-Meteo.
