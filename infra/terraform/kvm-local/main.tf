# Provisionamento Local Executável — HashiCorp Terraform + KVM/QEMU + Cloud-init
# Grupo 02 — Virtualização de Servidores e Automação de Data Centers (UNITINS)
#
# Uso standalone:
#   terraform init
#   terraform apply -auto-approve -var="hostname=srv-demo" -var="ssh_port=2222" -var="http_port=8092"
#   terraform destroy -auto-approve

terraform {
  required_version = ">= 1.4.0"
}

locals {
  work_dir    = abspath(var.work_dir)
  base_image  = abspath(var.base_image_path)
  kvm_up_sh   = abspath("${path.module}/../../scripts/kvm-up.sh")
  kvm_down_sh = abspath("${path.module}/../../scripts/kvm-down.sh")
}

resource "terraform_data" "vm_kvm_local" {
  triggers_replace = [
    var.hostname,
    var.vcpus,
    var.ram_mb,
    var.disk_size,
    var.ssh_port,
    var.http_port,
  ]

  input = {
    hostname    = var.hostname
    work_dir    = local.work_dir
    kvm_down_sh = local.kvm_down_sh
  }

  provisioner "local-exec" {
    command = <<-EOT
      bash "${local.kvm_up_sh}" \
        --hostname "${var.hostname}" \
        --vcpus "${var.vcpus}" \
        --ram "${var.ram_mb}" \
        --disk-size "${var.disk_size}" \
        --base-image "${local.base_image}" \
        --ssh-port "${var.ssh_port}" \
        --http-port "${var.http_port}" \
        --work-dir "${local.work_dir}"
    EOT
  }

  provisioner "local-exec" {
    when    = destroy
    command = <<-EOT
      bash "${self.input.kvm_down_sh}" --work-dir "${self.input.work_dir}" --hostname "${self.input.hostname}"
    EOT
  }
}

output "vm_access" {
  description = "Comandos de acesso SSH e HTTP para a VM local criada"
  value = {
    hostname = var.hostname
    ssh      = "ssh -i ${local.work_dir}/${var.hostname}.pem -p ${var.ssh_port} devops@127.0.0.1"
    http_url = "http://127.0.0.1:${var.http_port}"
    work_dir = local.work_dir
  }
}
