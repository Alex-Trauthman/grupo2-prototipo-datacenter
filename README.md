# Protótipo Real (Antes × Depois) — Virtualização e Automação de Data Centers (Grupo 02 — UNITINS)

Repositório da execução local e da infraestrutura como código (IaC) desenvolvidas pelo **Grupo 02** (Alex Andrade Trauthman, Júlio César, Lucas Gabriel, Nedson e Sebastião Nogueira) para a disciplina de **Virtualização de Servidores e Automação de Data Centers** (Sistemas de Informação — UNITINS, Prof. Mailson Oliveira).

O projeto instancia **máquinas virtuais Linux reais (Debian 12 ou Ubuntu 24.04)** sobre o hypervisor **KVM/QEMU** com **HashiCorp Terraform**, **Cloud-init** (`seed.iso` + chave SSH Ed25519) e **Ansible**, oferecendo tanto um **painel web interativo** (comparando o fluxo manual de 72h com o provisionamento automatizado) quanto **scripts e módulos standalone** para uso direto pelo terminal em qualquer sistema operacional.

## Estrutura do Repositório

```text
grupo2-prototipo-datacenter/
├── infra/
│   ├── terraform/
│   │   ├── kvm-local/              # Módulo Terraform executável para KVM/QEMU local (main.tf, variables.tf)
│   │   ├── gcp-cloud/              # Referência Terraform usada no portal em nuvem (Google Compute Engine)
│   │   └── corporativo/            # Referência Terraform para Proxmox VE, VMware vSphere e Hyper-V
│   ├── scripts/
│   │   ├── kvm-up.sh               # Script Bash standalone: gera chave SSH, seed.iso, qcow2 e sobe KVM/QEMU
│   │   └── kvm-down.sh             # Script Bash standalone: encerra QEMU com SIGTERM limpo e remove artefatos
│   ├── cloud-init/                 # Templates NoCloud (user-data.example e meta-data.example)
│   └── ansible/                    # Playbook real (site.yml) e inventário (inventory.ini.example)
├── lib/vmProvisioner.js            # Orquestrador Node.js (KVM/HVF/TCG, Terraform, Cloud-init, Ansible)
├── public/                         # Interface web Antes (72h) × Depois (IaC real)
├── server.js                       # Servidor HTTP + streaming SSE dos logs ao vivo
├── install-deps.sh                 # Instalador automático (Ubuntu/Debian/WSL2, Fedora, Arch, openSUSE, macOS, NixOS)
├── baixar-imagem.sh                # Download da Golden Image oficial (Debian 12 ou Ubuntu 24.04)
├── start.sh                        # Inicializador multiplataforma (baixa imagem + Terraform da arquitetura e sobe o painel)
├── shell.nix                       # Ambiente reprodutível opcional para NixOS
└── MANUAL.md / .pdf                # Manual operacional do protótipo local
```

## Compatibilidade entre Sistemas Operacionais

| Sistema Operacional | Acelerador usado automaticamente | Instalação rápida |
| :--- | :--- | :--- |
| **Ubuntu / Debian / Mint** | **KVM (`/dev/kvm`)** — Tipo 1 (VT-x / AMD-V) | `./install-deps.sh && ./start.sh` |
| **Fedora / RHEL / Rocky** | **KVM (`/dev/kvm`)** — Tipo 1 (VT-x / AMD-V) | `./install-deps.sh && ./start.sh` |
| **Arch Linux / Manjaro** | **KVM (`/dev/kvm`)** — Tipo 1 (VT-x / AMD-V) | `./install-deps.sh && ./start.sh` |
| **openSUSE** | **KVM (`/dev/kvm`)** — Tipo 1 (VT-x / AMD-V) | `./install-deps.sh && ./start.sh` |
| **NixOS** | **KVM (`/dev/kvm`)** — via `shell.nix` | `./start.sh` |
| **macOS (Intel / Apple Silicon)** | **HVF** (Intel) ou **TCG** (ARM64) + `hdiutil`/`xorriso` | `./install-deps.sh && ./start.sh` |
| **Windows (via WSL2 Ubuntu)** | **KVM** (se nested virtualiz. ativa) ou **TCG** | Rodar `./install-deps.sh && ./start.sh` no WSL2 |

## 1. Execução via Painel Web (Antes × Depois)

```bash
git clone https://github.com/Alex-Trauthman/grupo2-prototipo-datacenter.git
cd grupo2-prototipo-datacenter

# Instala dependências no seu sistema (Ubuntu/Debian, Fedora, Arch, openSUSE ou macOS)
# No NixOS este passo é opcional — o start.sh carrega o shell.nix automaticamente
./install-deps.sh

# Baixa Golden Image + binário oficial do Terraform e abre o painel em http://127.0.0.1:8080
./start.sh
```

## 2. Execução Standalone via Terminal (Bash KVM + Terraform + Ansible)

Se quiser inspecionar ou executar cada camada diretamente sem o painel web:

```bash
# 1. Baixar a Golden Image (Debian 12 por padrão, ou './baixar-imagem.sh ubuntu-2404')
./baixar-imagem.sh debian-12

# 2A. Subir uma VM diretamente com Bash + KVM/QEMU + Cloud-init:
./infra/scripts/kvm-up.sh --hostname web-01 --vcpus 2 --ram 1024 --ssh-port 2222 --http-port 8092
# Encerrar e limpar:
./infra/scripts/kvm-down.sh --work-dir ./.vm-runtime --hostname web-01

# 2B. Ou provisionar via módulo Terraform local:
cd infra/terraform/kvm-local
terraform init
terraform apply -auto-approve -var="hostname=web-01" -var="ssh_port=2222" -var="http_port=8092"

# 3. Configurar a stack dentro da VM com Ansible (nginx, php-nginx, apache ou mariadb):
cd ../../ansible
cp inventory.ini.example inventory.ini
ansible-playbook -i inventory.ini site.yml -e "stack=php-nginx"

# 4. Destruir a VM e apagar o disco diferencial:
cd ../terraform/kvm-local
terraform destroy -auto-approve
```

## Documentação

- **[MANUAL.md](./MANUAL.md)** / **[MANUAL.pdf](./MANUAL.pdf)**: guia operacional passo a passo do protótipo local.
