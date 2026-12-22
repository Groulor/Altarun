terraform {
  required_version = ">= 1.9"

  required_providers {
    google = {
      source  = "hashicorp/google"
      version = "~> 8.12"
    }
    # Le plafond de lecture (quota override) n'existe que dans le provider bêta.
    google-beta = {
      source  = "hashicorp/google-beta"
      version = "~> 8.12"
    }
  }
}

# L'API des budgets refuse un compte utilisateur sans projet de facturation explicite :
# d'où user_project_override et billing_project.
provider "google" {
  project               = var.projet
  region                = var.region
  billing_project       = var.projet
  user_project_override = true
}

provider "google-beta" {
  project               = var.projet
  region                = var.region
  billing_project       = var.projet
  user_project_override = true
}
