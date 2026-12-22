locals {
  # Les couches de docs/architecture/README.md (section 6.1). altarun_raw est la valeur
  # par défaut de BIGQUERY_DATASET_BRUT dans l'ingestion.
  jeux_de_donnees = {
    raw          = "Réponses de Strava telles quelles, en ajout seul"
    staging      = "dbt : dernière version de chaque activité, typée et dédoublonnée"
    intermediate = "dbt : sports et zones cardio normalisés"
    marts        = "dbt : tables servies à l'application (fct_activities, agg_athlete_week)"
  }

  # Le sandbox impose 60 jours de vie aux tables et aux partitions.
  expiration_sandbox_ms = 60 * 24 * 3600 * 1000
}

resource "google_bigquery_dataset" "couche" {
  for_each = local.jeux_de_donnees

  dataset_id  = "altarun_${each.key}"
  description = each.value
  location    = var.region

  default_table_expiration_ms     = local.sandbox ? local.expiration_sandbox_ms : null
  default_partition_expiration_ms = local.sandbox ? local.expiration_sandbox_ms : null

  lifecycle {
    # Un oubli dans terraform.tfvars ne doit pas laisser un projet facturable sans plafond.
    precondition {
      condition     = !local.sandbox || coalesce(data.google_project.altarun.billing_account, "aucun") == "aucun"
      error_message = "Ce projet est relié à un compte de facturation : renseigner compte_facturation pour créer le plafond de lecture et le budget."
    }
  }

  depends_on = [google_service_usage_consumer_quota_override.lecture_par_jour]
}

# Le schéma fait foi côté ingestion : le même fichier sert à écrire et à créer la table.
resource "google_bigquery_table" "versions_activites" {
  dataset_id  = google_bigquery_dataset.couche["raw"].dataset_id
  table_id    = "strava_activity_versions"
  description = "Une ligne par version d'une activité Strava (ADR 0003)"
  schema      = file("${path.module}/../pipeline/ingestion/schemas/strava_activity_versions.json")
  clustering  = ["athlete_id"]

  time_partitioning {
    type  = "DAY"
    field = "fetched_at"
  }

  # Le brut ne se reconstruit pas sans consommer le quota Strava.
  deletion_protection = true
}
