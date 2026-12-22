variable "projet" {
  description = "Identifiant du projet Google Cloud (l'ID, pas le nom affiché)."
  type        = string
}

variable "compte_facturation" {
  description = "Identifiant du compte de facturation, au format XXXXXX-XXXXXX-XXXXXX. Vide : mode sandbox de BigQuery, sans carte ni essai gratuit."
  type        = string
  default     = ""

  validation {
    condition     = var.compte_facturation == "" || can(regex("^[0-9A-F]{6}-[0-9A-F]{6}-[0-9A-F]{6}$", var.compte_facturation))
    error_message = "Vide (sandbox) ou au format XXXXXX-XXXXXX-XXXXXX (Facturation, « Gestion du compte »)."
  }
}

variable "region" {
  description = "Emplacement des jeux de données. Non modifiable après création."
  type        = string
  default     = "EU"
}

variable "plafond_lecture_go_par_jour" {
  description = "Volume maximal lu par les requêtes BigQuery, par jour, pour tout le projet. Au-delà, les requêtes sont refusées."
  type        = number
  default     = 30

  validation {
    condition     = var.plafond_lecture_go_par_jour > 0 && floor(var.plafond_lecture_go_par_jour) == var.plafond_lecture_go_par_jour
    error_message = "Le plafond est un nombre entier de Go, strictement positif."
  }
}

variable "budget_mensuel" {
  description = "Budget mensuel qui déclenche les alertes par e-mail. Il prévient, il ne bloque rien."
  type        = number
  default     = 5
}

variable "devise" {
  description = "Devise du budget : obligatoirement celle du compte de facturation."
  type        = string
  default     = "EUR"
}
