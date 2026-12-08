# Referência do Provisionamento em Nuvem — Google Compute Engine (KVM gerenciado pelo GCP)
# Equivalente declarativo usado pelo Portal Cloud em produção (grupo2-gcp-portal)

terraform {
  required_version = ">= 1.5.0"
  required_providers {
    google = {
      source  = "hashicorp/google"
      version = "~> 6.0"
    }
  }
}

variable "gcp_project" {
  description = "ID do projeto Google Cloud"
  type        = string
}

variable "gcp_region" {
  type    = string
  default = "southamerica-east1"
}

variable "gcp_zone" {
  type    = string
  default = "southamerica-east1-a"
}

variable "instance_name" {
  description = "Nome da instância (deve iniciar com g2- pela política IAM do projeto)"
  type        = string
  default     = "g2-web-demo-01"
}

variable "machine_type" {
  description = "e2-micro (1 GB RAM) ou e2-small (2 GB RAM)"
  type        = string
  default     = "e2-micro"
}

variable "os_image" {
  description = "debian-cloud/debian-12 ou ubuntu-os-cloud/ubuntu-2404-lts-amd64"
  type        = string
  default     = "debian-cloud/debian-12"
}

variable "ssh_public_key" {
  description = "Chave pública Ed25519 gerada para o usuário devops"
  type        = string
}

provider "google" {
  project = var.gcp_project
  region  = var.gcp_region
  zone    = var.gcp_zone
}

resource "google_compute_instance" "vm_cloud" {
  name         = var.instance_name
  machine_type = var.machine_type
  zone         = var.gcp_zone
  tags         = ["grupo2-vm", "http-server"]

  labels = {
    managed-by = "grupo2-portal"
  }

  boot_disk {
    initialize_params {
      image = var.os_image
      size  = 10
      type  = "pd-balanced"
    }
  }

  network_interface {
    network = "default"
    access_config {
      # Aloca IP externo público efêmero
    }
  }

  metadata = {
    block-project-ssh-keys = "true"
    ssh-keys               = "devops:${var.ssh_public_key}"
  }

  metadata_startup_script = <<-EOT
    #!/usr/bin/env bash
    set -euo pipefail
    export DEBIAN_FRONTEND=noninteractive
    apt-get update -qq
    apt-get install -y -qq nginx
    systemctl enable --now nginx
  EOT
}

output "external_ip" {
  value = google_compute_instance.vm_cloud.network_interface[0].access_config[0].nat_ip
}
