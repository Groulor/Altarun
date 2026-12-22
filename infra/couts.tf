# Protections contre les coûts. Le plafond est créé avant les jeux de données (depends_on
# dans bigquery.tf) : aucune table n'existe tant qu'il n'est pas en place.
#
# En sandbox (aucun compte de facturation), rien ne peut être facturé et BigQuery s'arrête
# de lui-même à 1 To lu par mois : ni plafond ni budget.

locals {
  sandbox = var.compte_facturation == ""
}

data "google_project" "altarun" {
  project_id = var.projet
}

resource "google_project_service" "api" {
  for_each = toset(concat(
    [
      "bigquery.googleapis.com",
      "bigquerystorage.googleapis.com", # Storage Write API, utilisée par l'ingestion (ADR 0003)
      "iam.googleapis.com",
    ],
    local.sandbox ? [] : ["billingbudgets.googleapis.com"],
  ))

  service            = each.key
  disable_on_destroy = false
}

# QueryUsagePerDay : le seul vrai garde-fou, il refuse les requêtes au-delà du plafond.
resource "google_service_usage_consumer_quota_override" "lecture_par_jour" {
  count    = local.sandbox ? 0 : 1
  provider = google-beta

  service        = "bigquery.googleapis.com"
  metric         = urlencode("bigquery.googleapis.com/quota/query/usage")
  limit          = urlencode("/d/project")
  override_value = tostring(var.plafond_lecture_go_par_jour * 1024) # l'API compte en Mio
  force          = true                                             # baisse de plus de 10 % assumée

  depends_on = [google_project_service.api]
}

resource "google_billing_budget" "mensuel" {
  count = local.sandbox ? 0 : 1

  billing_account = var.compte_facturation
  display_name    = "Altarun : budget mensuel"

  budget_filter {
    projects = ["projects/${data.google_project.altarun.number}"]
    # Crédits de l'essai gratuit ignorés : sinon la dépense affichée reste à zéro
    # et l'alerte ne part qu'une fois les crédits épuisés.
    credit_types_treatment = "EXCLUDE_ALL_CREDITS"
  }

  amount {
    specified_amount {
      currency_code = var.devise
      units         = tostring(var.budget_mensuel)
    }
  }

  dynamic "threshold_rules" {
    for_each = [0.2, 0.5, 1.0]
    content {
      threshold_percent = threshold_rules.value
    }
  }

  depends_on = [google_project_service.api]
}
