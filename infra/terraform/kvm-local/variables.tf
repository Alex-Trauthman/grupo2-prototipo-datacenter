# Variáveis do módulo Terraform local (KVM / QEMU + Cloud-init)

variable "hostname" {
  description = "Hostname da máquina virtual convidada"
  type        = string
  default     = "web-local-01"
}

variable "vcpus" {
  description = "Quantidade de vCPUs alocadas para a VM"
  type        = number
  default     = 2
}

variable "ram_mb" {
  description = "Memória RAM em MB"
  type        = number
  default     = 1024
}

variable "disk_size" {
  description = "Tamanho máximo do disco diferencial qcow2 (copy-on-write)"
  type        = string
  default     = "10G"
}

variable "base_image_path" {
  description = "Caminho para a Golden Image qcow2 (Debian 12 ou Ubuntu 24.04)"
  type        = string
  default     = "../../../images/debian-12-genericcloud-amd64.qcow2"
}

variable "ssh_port" {
  description = "Porta local (127.0.0.1) redirecionada para a porta 22 da VM"
  type        = number
  default     = 2222
}

variable "http_port" {
  description = "Porta local (127.0.0.1) redirecionada para a porta 80 da VM"
  type        = number
  default     = 8092
}

variable "work_dir" {
  description = "Diretório de trabalho onde disco, seed.iso, chave SSH e PID serão gravados"
  type        = string
  default     = "./.vm-runtime"
}
