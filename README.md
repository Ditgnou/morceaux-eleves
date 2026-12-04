# Morceaux élèves

Appli web installable (PWA) pour consulter et saisir les séances des élèves, hors connexion, synchronisée avec le Google Sheet "Séances par élève" (onglet Élèves).

- Aucune donnée d'élève ni aucune clé n'est dans ce dépôt. L'adresse du script et la clé se saisissent dans Réglages, sur l'appareil.
- La synchro passe par le script `apps-script/Code.gs`, installé dans le Sheet (Extensions > Apps Script) et déployé en application Web.
- Dans l’appli : ajouter, corriger ou effacer une séance, ajouter, renommer, supprimer ou déplacer un élève, ajouter ou retirer une séparation, ajouter une année.
- Les modifications faites hors connexion attendent dans l'appareil puis partent au retour du réseau. Une séance est toujours ajoutée à la suite du contenu de la case, jamais par écrasement. Chaque modification porte un identifiant, le script ne l'applique jamais deux fois.
- Après une modification du code, changer `VERSION` dans `sw.js`.
- ditgnou.github.io héberge plusieurs applis qui partagent le même Cache Storage. Le service worker ne touche qu'à ses propres copies (préfixe `morceaux-eleves-`) et garde une copie de secours dans IndexedDB, au cas où une autre appli effacerait la sienne.
