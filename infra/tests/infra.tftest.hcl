# Tests sans accès à Google Cloud : providers simulés. Lancement : terraform test
mock_provider "google" {}
mock_provider "google-beta" {}

variables {
  projet             = "altarun-test"
  compte_facturation = "ABCDEF-012345-ABCDEF"
}

run "protections_contre_les_couts" {
  command = plan

  assert {
    condition     = google_service_usage_consumer_quota_override.lecture_par_jour[0].override_value == "30720"
    error_message = "Le plafond par défaut doit être de 30 Go par jour (30 720 Mio)."
  }
  assert {
    condition     = length(google_billing_budget.mensuel) == 1
    error_message = "Un projet facturable a toujours un budget avec alertes."
  }
  assert {
    condition     = google_bigquery_dataset.couche["raw"].default_table_expiration_ms == null
    error_message = "Hors sandbox, les tables n'expirent pas."
  }
}

run "table_brute" {
  command = plan

  assert {
    condition     = alltrue([for d in google_bigquery_dataset.couche : d.location == "EU"])
    error_message = "Tous les jeux de données doivent être en région EU."
  }
  assert {
    condition     = google_bigquery_dataset.couche["raw"].dataset_id == "altarun_raw"
    error_message = "L'ingestion écrit par défaut dans altarun_raw."
  }
  assert {
    condition     = google_bigquery_table.versions_activites.time_partitioning[0].field == "fetched_at" && google_bigquery_table.versions_activites.time_partitioning[0].type == "DAY"
    error_message = "La table brute est partitionnée par jour de fetched_at (ADR 0003)."
  }
  assert {
    condition     = google_bigquery_table.versions_activites.clustering == tolist(["athlete_id"])
    error_message = "La table brute est regroupée par athlete_id (ADR 0003)."
  }
}

run "droits_minimaux" {
  command = plan

  assert {
    condition     = google_bigquery_dataset_iam_member.transformation["raw"].role == "roles/bigquery.dataViewer"
    error_message = "dbt ne doit jamais pouvoir modifier le brut."
  }
  assert {
    condition     = google_project_iam_custom_role.ajout_de_lignes.permissions == toset(["bigquery.tables.get", "bigquery.tables.updateData"])
    error_message = "L'ingestion ne fait qu'ajouter des lignes."
  }
}

run "compte_de_facturation_mal_saisi" {
  command = plan
  variables {
    compte_facturation = "mon-compte"
  }
  expect_failures = [var.compte_facturation]
}

run "sandbox_sans_facturation" {
  command = plan
  variables {
    compte_facturation = ""
  }
  override_data {
    target = data.google_project.altarun
    values = { billing_account = "" }
  }

  assert {
    condition     = length(google_billing_budget.mensuel) == 0 && length(google_service_usage_consumer_quota_override.lecture_par_jour) == 0
    error_message = "Sans compte de facturation, ni budget ni plafond."
  }
  assert {
    condition     = alltrue([for d in google_bigquery_dataset.couche : d.default_table_expiration_ms == 5184000000 && d.default_partition_expiration_ms == 5184000000])
    error_message = "Le sandbox impose une expiration à 60 jours."
  }
}

run "sandbox_refuse_sur_un_projet_facturable" {
  command = plan
  variables {
    compte_facturation = ""
  }
  override_data {
    target = data.google_project.altarun
    values = { billing_account = "ABCDEF-012345-ABCDEF" }
  }
  expect_failures = [google_bigquery_dataset.couche]
}
