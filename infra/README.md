# Infrastructure Google Cloud

Terraform crée l'entrepôt BigQuery d'Altarun et ses protections contre les coûts (issue #8, [ADR 0003](../docs/adr/0003-ecriture-bigquery.md)).

| Fichier | Contenu |
|---|---|
| `couts.tf` | API activées ; hors sandbox, plafond de lecture (30 Go par jour) et budget avec alertes |
| `bigquery.tf` | Jeux de données `altarun_raw`, `altarun_staging`, `altarun_intermediate`, `altarun_marts` et table brute |
| `acces.tf` | Comptes de service de l'ingestion et de dbt / Dagster, droits minimaux |
| `tests/` | Tests sans accès à Google Cloud (`terraform test`) |

## Deux modes

| | Sandbox | Avec facturation (essai gratuit) |
|---|---|---|
| `compte_facturation` | absent | renseigné |
| Carte bancaire | non | oui, sans débit pendant l'essai |
| Plafond et budget | inutiles, rien ne peut être facturé | créés |
| Durée de vie des tables | 60 jours | illimitée |
| Chargement de fichiers, vues, tables recalculées en entier | oui | oui |
| Écriture en continu (`ECRIVAIN_BRUT=bigquery`), `merge`, `DELETE` | **non** | oui |

Le sandbox suffit pour développer les modèles dbt. L'ingestion réelle demande le second mode.

## Avant la première création

1. **Se mettre d'accord sur le projet** Google Cloud utilisé, et noter son **ID** (différent du nom affiché).
2. **Vérifier la facturation** (console, Facturation, « Vos projets ») : désactivée pour le sandbox ; sinon, essai gratuit avec crédits et jours restants affichés. Ne jamais activer le compte payant sans décision commune.
3. Installer [Terraform](https://developer.hashicorp.com/terraform/install) et la [CLI Google Cloud](https://cloud.google.com/sdk/docs/install).
4. Se connecter, avec un compte propriétaire du projet (et administrateur de la facturation hors sandbox) :

```bash
gcloud auth login
gcloud config set project ID_DU_PROJET
gcloud services enable serviceusage.googleapis.com cloudresourcemanager.googleapis.com cloudbilling.googleapis.com
gcloud auth application-default login
gcloud auth application-default set-quota-project ID_DU_PROJET
```

## Créer en sandbox

Depuis `infra/`, copier `terraform.tfvars.example` en `terraform.tfvars` et y mettre l'ID du projet. Puis :

```bash
terraform init
terraform test
terraform apply
```

Si le projet est relié à un compte de facturation, la création est refusée : il faut alors suivre la section suivante.

## Créer avec facturation, ou passer du sandbox à l'essai gratuit

Relier le projet au compte de facturation, renseigner `compte_facturation` dans `terraform.tfvars`, puis :

```bash
# Le plafond de lecture d'abord, seul :
terraform apply -target=google_service_usage_consumer_quota_override.lecture_par_jour
```

Vérifier le plafond dans la console : IAM et administration, « Quotas et limites du système », filtre `Query usage per day`. La valeur doit être d'environ 30 Gio. Ensuite seulement :

```bash
terraform apply
```

Après un passage depuis le sandbox, la table brute garde son expiration d'origine, que Terraform ne retire pas. L'enlever à la main :

```bash
bq update --expiration 0 --time_partitioning_expiration 0 ID_DU_PROJET:altarun_raw.strava_activity_versions
```

Si une API vient d'être activée, la première exécution peut échouer (`SERVICE_DISABLED`) : attendre une à deux minutes et relancer.

**Une alerte de budget prévient, elle ne bloque pas les dépenses.** Le plafond de lecture bloque les requêtes, mais ne couvre ni le stockage ni l'écriture.

## Clés des comptes de service

Terraform ne les crée pas : elles se retrouveraient en clair dans son fichier d'état. À créer à la main, **hors du dépôt** :

```bash
gcloud iam service-accounts keys create CHEMIN_HORS_DU_DEPOT/gcp-ingestion.json --iam-account=altarun-ingestion@ID_DU_PROJET.iam.gserviceaccount.com
```

L'ingestion la lit avec `ECRIVAIN_BRUT=bigquery`, `BIGQUERY_PROJET` et `GOOGLE_APPLICATION_CREDENTIALS` (voir `.env.example`).

## À savoir

- **L'état Terraform (`terraform.tfstate`) est local et ignoré par git.** Une seule personne applique les changements. Ne pas le perdre : sans lui, il faut réimporter chaque ressource.
- **La table brute est protégée contre la suppression** : la reconstruire consommerait le quota Strava.
- **La région (`EU`) ne se change pas** après création.
