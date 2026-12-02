# 0008. Import de l'historique en deux temps : résumé complet, détail récent

- **Statut** : Proposée
- **Date** : 2026-12-02

## Contexte
Le contrat `fct_activities` attendu par l'app comprend les calories et le temps passé dans chaque zone cardio (`hr_zones_min`).
- La liste paginée `GET /athlete/activities` renvoie 200 résumés par appel, sans calories ni zones.
- Les calories demandent le détail (`GET /activities/{id}`) et les zones un autre appel (`GET /activities/{id}/zones`), soit **2 appels par activité**.

Pour un utilisateur qui a 600 séances, tout récupérer coûte environ 1 200 appels, plus que le quota de lecture quotidien par défaut, et pour un seul utilisateur.

## Décision
1. **Phase 1, résumé complet** : tout l'historique en résumés, de la plus ancienne à la plus récente, avec un curseur sauvegardé après chaque page. Cela coûte environ 3 appels pour 600 séances, et le tableau de bord est utilisable dès la fin de cette phase.
2. **Phase 2, enrichissement récent** : détail et zones pour les **26 dernières semaines**, en priorité basse (file `strava-enrich`), en commençant par les plus récentes.
3. **Au fil de l'eau** : chaque nouvelle séance reçue par webhook est enrichie aussitôt.
4. **Données manquantes** : avant enrichissement, `calories` et `hr_zones_min` valent `null` dans `fct_activities`. L'app les traite comme « non disponibles », sans les remplacer par une estimation présentée comme une mesure.

## Alternatives écartées
- **Tout enrichir dès la connexion.** Un seul nouvel utilisateur consomme une journée de quota par défaut, et l'arrivée de 50 utilisateurs bloque tout le monde pendant des semaines.
- **Estimer les zones à partir de la FC moyenne.** C'est faux pour les séances fractionnées, qui sont justement celles qui comptent pour la charge.
- **Ne jamais récupérer les zones.** La répartition par intensité, l'un des indicateurs clés du tableau de bord, disparaîtrait.

## Conséquences
- **Le coût de l'arrivée d'un utilisateur passe d'environ 1 200 à environ 103 appels**, soit plus de 10 fois moins (voir la section 5 du document d'architecture).
- **Le contrat `fct_activities` change** : `calories` et `hr_zones_min` deviennent nullables. Il faut adapter `REQUIRED_COLUMNS`, le contrat dbt et `metrics.js` (répartition calculée sur les seules séances enrichies, avec la mention du taux de couverture).
- **La profondeur de 26 semaines** est un paramètre. C'est la question 3 de la section 14.
