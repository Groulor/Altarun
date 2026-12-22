output "table_brute" {
  description = "Table écrite par l'ingestion"
  value       = "${var.projet}.${google_bigquery_table.versions_activites.dataset_id}.${google_bigquery_table.versions_activites.table_id}"
}

output "compte_ingestion" {
  value = google_service_account.ingestion.email
}

output "compte_transformation" {
  value = google_service_account.transformation.email
}
