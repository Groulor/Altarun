# 0008. Import de l'historique en deux temps : résumé complet, détail récent

- **Statut** : Acceptée (2 décembre 2026)
- **Date** : 2026-12-02

## Contexte
Le contrat `fct_activities` attendu par l'app comprend les calories et le temps passé dans chaque zone cardio (`hr_zones_min`).
- La liste paginée `GET /athlete/activities` renvoie 200 résumés par appel, sans calories ni zones.
- Les calories demandent le détail (`GET /activities/{id}`) et les zones un autre appel (`GET /activities/{id}/zones`), soit **2 appels par activité**.

Pour un utilisateur qui a 600 séances, tout récupérer coûte environ 1 200 appels, soit 40 % du quota de lecture quotidien accordé à Altarun (3 000), pour un seul utilisateur.

## Décision
1. **Phase 1, résumé complet** : tout l'historique en résumés, de la plus ancienne à la plus récente, avec un curseur sauvegardé après chaque page. Cela coûte environ 3 appels pour 600 séances, et le tableau de bord est utilisable dès la fin de cette phase.
2. **Phase 2, enrichissement récent** : zones cardio pour les **26 dernières semaines**, soit 1 appel par séance, en priorité basse (file `strava-enrich`), en commençant par les plus récentes.
3. **Au fil de l'eau** : chaque nouvelle séance reçue par webhook est récupérée en détail, puis ses zones sont demandées aussitôt (2 appels).
4. **Détail d'appoint** : le quota journalier non consommé est perdu à minuit UTC. Une quatrième file, `strava-backfill-detail`, servie uniquement quand il reste plus de 30 % du quota du jour après 20 h UTC, récupère le détail des séances de l'historique, courses à pied en premier. Le détail apporte les calories et les meilleurs efforts (`best_efforts` : 1 km, 5 km, 10 km, semi…), qui donnent les records réalisés à l'entraînement. Les zones cardio ne sont pas demandées pour ces séances.
5. **Données manquantes** : avant enrichissement, `calories` et `hr_zones_min` valent `null` dans `fct_activities`. L'app les traite comme « non disponibles », sans les remplacer par une estimation présentée comme une mesure.

## Pourquoi 26 semaines suffisent pour les zones cardio
Les indicateurs de charge reposent sur des moyennes exponentielles. La forme de fond (CTL) a une constante de temps de 42 jours : une séance d'il y a 26 semaines (182 jours) n'y pèse plus que e^(−182/42) ≈ 1,3 % de son poids initial. Au-delà de 26 semaines, les zones cardio ne changent donc plus aucun indicateur affiché. La répartition par intensité n'a de sens que sur une période récente.

## Ce dont le Coach IA a besoin sur tout l'historique
Le coach exploite tout l'historique, pas seulement les 26 dernières semaines :
- l'évolution du volume et de l'allure sur plusieurs années ;
- le kilométrage cumulé ;
- les compétitions passées (`workout_type` course) et leurs chronos ;
- la régularité.

Tout cela est dans les **résumés**, récupérés en totalité dès la phase 1. Les zones cardio n'y ajoutent rien. Seuls les records réalisés pendant des séances d'entraînement demandent le détail : c'est l'objet de l'enrichissement d'appoint (point 4).

## Alternatives écartées
- **Tout enrichir dès la connexion.** Trois nouveaux utilisateurs consomment une journée entière de quota, et l'arrivée de 50 utilisateurs bloque tout le monde pendant des semaines.
- **Estimer les zones à partir de la FC moyenne.** C'est faux pour les séances fractionnées, qui sont justement celles qui comptent pour la charge.
- **Ne jamais récupérer les zones.** La répartition par intensité, l'un des indicateurs clés du tableau de bord, disparaîtrait.

## Conséquences
- **Le coût de l'arrivée d'un utilisateur passe d'environ 1 200 à environ 103 appels**, soit plus de 10 fois moins (voir la section 5 du document d'architecture).
- **Le contrat `fct_activities` change** : `calories` et `hr_zones_min` deviennent nullables. Il faut adapter `REQUIRED_COLUMNS`, le contrat dbt et `metrics.js` (répartition calculée sur les seules séances enrichies, avec la mention du taux de couverture).
- **La profondeur de 26 semaines** reste un paramètre de configuration.
- **Les records d'entraînement apparaissent progressivement**, au rythme du quota inutilisé. Le coach doit savoir quelle part de l'historique est enrichie, et ne pas affirmer un record « absolu » tant qu'elle n'est pas complète.
