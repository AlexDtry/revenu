# Revenu

Module d'application TizenBrew : un accueil plein écran pour une télé Samsung (Tizen 5.0, Chromium 63).

Les applis en grandes tuiles, l'heure, la météo et le prochain cours, devant une dune dont la lumière suit le soleil. Quand une appli lancée se ferme, l'accueil revient tout seul.

Le module ne contient aucune donnée personnelle. À la première ouverture, son service cherche sur le réseau local une machine qui répond à `http://<machine>:8790/revenu.json`, puis garde la réponse sur la télé.

Les icônes des applis ne sont pas dans le module : elles viennent aussi de cette machine.

Police : Figtree (SIL OFL, voir `app/v*/polices/OFL.txt`). Météo : Open-Meteo.
