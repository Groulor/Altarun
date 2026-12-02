# 0009. Un seul dépôt pour l'application et le pipeline de données

- **Statut** : Acceptée
- **Date** : 2026-12-02

## Contexte
Jusqu'en décembre 2026, le projet vivait dans deux dépôts : `Altarun-app` (API et front) et `StravaProject-ELT` (ingestion Strava et modèles dbt).

Le contrat de données `fct_activities` est défini à trois endroits qui doivent rester identiques :
- le modèle dbt qui le produit ;
- la validation de l'API (`REQUIRED_COLUMNS`) ;
- les calculs du front (`metrics.js`).

Avec deux dépôts, une colonne ajoutée ou renommée demande deux PR synchronisées à la main, et rien ne vérifie qu'elles concordent. L'équipe est petite, et les deux dépôts sont modifiés par les mêmes personnes.

## Décision
- **Un seul dépôt**, `Altarun` : l'application à la racine (`api/`, `frontend/`) et le pipeline dans `pipeline/` (`ingestion/`, `transformation/`).
- **L'historique Git des deux dépôts est conservé**. Le pipeline a été déplacé dans `pipeline/` par réécriture de chemins, puis fusionné.
- **Les anciens dépôts sont archivés** en lecture seule, avec un lien vers le nouveau.
- **La CI ne lance que ce qui est concerné** par une PR, grâce à des filtres de chemins : tests Python pour `api/` et `frontend/`, `dbt build` pour `pipeline/transformation/`. Une vérification de bout en bout du contrat tourne dès que l'une des trois définitions change.

## Alternatives écartées
- **Garder deux dépôts, avec un paquet partagé pour le contrat.** C'est la solution naturelle pour des équipes séparées. Ici, elle ajoute la publication et le versionnage d'un paquet, pour une seule équipe, sans supprimer les PR croisées.
- **Des sous-modules Git.** Ils gardent deux historiques et compliquent chaque clonage et chaque mise à jour. C'est une source d'erreurs fréquente pour peu de bénéfice.

## Conséquences
- **Une modification du contrat** se fait en une seule PR, testée de bout en bout.
- **Une seule CI, une seule documentation**, un seul endroit où chercher, et un seul lien à donner au jury.
- **Tout le monde a accès à tout.** C'est acceptable pour une équipe projet, et la relecture par PR reste obligatoire sur `main`.
- **Le dépôt grossit.** Les filtres de chemins gardent la CI rapide.
