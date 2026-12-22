# Un compte de service par usage, avec les droits minimaux. Les clés ne sont pas créées ici :
# elles se retrouveraient en clair dans l'état Terraform (voir README.md).

resource "google_service_account" "ingestion" {
  account_id   = "altarun-ingestion"
  display_name = "Altarun : ingestion (écrit la table brute)"
  depends_on   = [google_project_service.api]
}

resource "google_service_account" "transformation" {
  account_id   = "altarun-transformation"
  display_name = "Altarun : dbt et Dagster (lit le brut, écrit les modèles)"
  depends_on   = [google_project_service.api]
}

# Ingestion : ajouter des lignes à la table brute, rien d'autre. Aucun rôle prédéfini
# n'est aussi étroit (dataEditor permet aussi de supprimer la table).
resource "google_project_iam_custom_role" "ajout_de_lignes" {
  role_id     = "altarunAjoutDeLignes"
  title       = "Altarun : ajout de lignes BigQuery"
  description = "Écriture par la Storage Write API, sans lecture ni suppression de table"
  permissions = ["bigquery.tables.get", "bigquery.tables.updateData"]
  depends_on  = [google_project_service.api]
}

resource "google_bigquery_table_iam_member" "ingestion_ecrit_le_brut" {
  dataset_id = google_bigquery_table.versions_activites.dataset_id
  table_id   = google_bigquery_table.versions_activites.table_id
  role       = google_project_iam_custom_role.ajout_de_lignes.name
  member     = google_service_account.ingestion.member
}

# dbt / Dagster : lancer des requêtes, lire le brut, écrire dans les trois autres couches.
resource "google_project_iam_member" "transformation_lance_des_requetes" {
  project = var.projet
  role    = "roles/bigquery.jobUser"
  member  = google_service_account.transformation.member
}

resource "google_bigquery_dataset_iam_member" "transformation" {
  for_each = google_bigquery_dataset.couche

  dataset_id = each.value.dataset_id
  role       = each.key == "raw" ? "roles/bigquery.dataViewer" : "roles/bigquery.dataEditor"
  member     = google_service_account.transformation.member
}
