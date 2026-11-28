# Referência Didática: Mesmo padrão declarativo de IaC aplicado a Hypervisors Corporativos
# (Apenas referência de estudo — descomente o bloco do hypervisor desejado em um diretório próprio)

/*
# 1. Proxmox VE (Hypervisor Tipo 1 baseado em KVM)
provider "proxmox" {
  pm_api_url = "https://pve.empresa.local:8006/api2/json"
}

resource "proxmox_vm_qemu" "srv_proxmox" {
  name        = "web-corp-01"
  target_node = "pve-node-01"
  clone       = "debian-12-cloudinit-template"
  cores       = 2
  memory      = 2048
  scsihw      = "virtio-scsi-pci"
  os_type     = "cloud-init"
  ciuser      = "devops"
  ipconfig0   = "ip=dhcp"
}

# 2. VMware vSphere (ESXi + vCenter — Hypervisor Tipo 1)
provider "vsphere" {
  vsphere_server = "vcenter.empresa.local"
}

resource "vsphere_virtual_machine" "srv_vsphere" {
  name             = "web-corp-01"
  num_cpus         = 2
  memory           = 2048
  guest_id         = "debian12_64Guest"
  clone {
    template_uuid = data.vsphere_virtual_machine.debian_template.id
  }
}

# 3. Microsoft Hyper-V (SCVMM — Hypervisor Tipo 1)
provider "hyperv" {
  host = "hyperv.empresa.local"
}

resource "hyperv_machine_instance" "srv_hyperv" {
  name            = "web-corp-01"
  generation      = 2
  processor_count = 2
  static_memory   = true
  memory_startup_bytes = 2147483648
}
*/
