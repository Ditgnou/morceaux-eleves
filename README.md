# Morceaux élèves

Appli web installable (PWA) pour consulter et saisir les séances des élèves, hors connexion, synchronisée avec le Google Sheet "Séances par élève" (onglet Élèves).

- Aucune donnée d'élève n'est dans ce dépôt. Les données arrivent du Sheet après connexion Google et restent dans la tablette.
- Les ajouts faits hors connexion sont mis en file d'attente puis envoyés au retour du réseau. Une séance est toujours ajoutée à la suite du contenu de la case, jamais par écrasement.
- Réglage : mettre l'identifiant client OAuth dans `config.js`.
- Après une modification du code, changer `VERSION` dans `sw.js`.
