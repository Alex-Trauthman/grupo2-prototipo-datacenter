# Manual de Instalação, Execução e Instanciação de VMs — Grupo 02

**Projeto A2:** Virtualização de Servidores e Automação de Data Centers  
**Integrantes:** Alex Andrade, Júlio César, Lucas Gabriel, Nedson, Sebastião Nogueira  
**Curso:** Sistemas de Informação — UNITINS (2026.2)

---

## 1. Sobre este pacote

Este pacote contém o protótipo real do Grupo 02 para demonstrar a diferença entre o fluxo manual tradicional (**Antes — 3 dias / 72h**) e o provisionamento automatizado (**Depois — menos de 1 minuto**).

Quando você cria um servidor pela interface web, o sistema sobe uma **máquina virtual Linux real (Debian 12)** no seu computador usando **HashiCorp Terraform**, **QEMU/KVM**, **Cloud-init** e **Ansible**. Ao final, você consegue acessar a máquina via **SSH real**, abrir o servidor web **HTTP real** no navegador e destruir tudo de forma limpa.

### Requisitos mínimos da máquina
* Processador x86_64 com virtualização habilitada na BIOS/UEFI (**Intel VT-x** ou **AMD-V**);
* Pelo menos **2 GB de memória RAM livre** (para rodar 1 VM de 1 GB com folga);
* Cerca de **1 GB de espaço livre em disco** (335 MB da Golden Image + discos temporários das VMs);
* Acesso à internet na primeira execução (para baixar a Golden Image Debian 12 e para o Ansible instalar pacotes `apt` dentro da VM).

---

## 2. Instalação por Sistema Operacional

As dependências necessárias em qualquer sistema são: **Node.js**, **QEMU (`qemu-system-x86_64` + `qemu-img`)**, **HashiCorp Terraform** (baixado automaticamente pelo `start.sh` em Linux x86_64/WSL2 se não estiver instalado), **Ansible**, **xorriso** (ou **genisoimage**), **OpenSSH**, **unzip** e **curl**.

### 2.1. Windows 10 / 11 (via WSL2 com Ubuntu — recomendado)

No Windows, o jeito mais estável de rodar QEMU + Ansible + OpenTofu é usando o **WSL2 (Windows Subsystem for Linux)**.

1. Abra o **PowerShell como Administrador** e instale o WSL2 com Ubuntu:
   ```powershell
   wsl --install -d Ubuntu
   ```
   *(Reinicie o computador se o Windows solicitar e crie seu usuário Linux ao abrir o Ubuntu pela primeira vez).*

2. **(Opcional, mas recomendado para ficar 5x mais rápido)** Ative virtualização aninhada (KVM) criando/editando o arquivo `C:\Users\<SEU_USUARIO>\.wslconfig` com o conteúdo:
   ```ini
   [wsl2]
   nestedVirtualization=true
   ```
   Depois reinicie o WSL no PowerShell com `wsl --shutdown`. *(Se o seu processador/Windows não suportar KVM no WSL2, o protótipo detecta automaticamente e cai para emulação em software TCG, funcionando normalmente — só demora cerca de 2 a 3 minutos para o boot).*

3. Abra o terminal do **Ubuntu (WSL2)** e **descompacte o ZIP dentro da pasta Linux (`~`)** — **não** rode de dentro de `/mnt/c/`, pois o NTFS do Windows quebra as permissões `chmod 600` exigidas pelas chaves SSH `.pem`:
   ```bash
   mkdir -p ~/projetos
   unzip /mnt/c/Users/SEU_USUARIO/Downloads/grupo2-prototipo-datacenter.zip -d ~/projetos/
   cd ~/projetos/grupo2-prototipo-datacenter
   ```

4. Instale as dependências dentro do Ubuntu (WSL2):
   ```bash
   sudo apt update
   sudo apt install -y nodejs qemu-system-x86 qemu-utils ansible xorriso openssh-client curl unzip
   ```

5. **HashiCorp Terraform:** não precisa instalar manualmente — o `./start.sh` baixa o binário oficial da HashiCorp (`v1.17.2`) automaticamente na primeira execução dentro de `./bin/terraform` (ou, se preferir instalar no sistema, basta seguir o repositório oficial `apt.releases.hashicorp.com`).

6. Se `/dev/kvm` existir, libere permissão para seu usuário:
   ```bash
   sudo usermod -aG kvm "$USER"
   ```
   *(Feche e abra o terminal do Ubuntu para a permissão valer).*

---

### 2.2. Linux — Ubuntu / Debian / Linux Mint / Pop!_OS

1. Extraia o ZIP e entre na pasta:
   ```bash
   unzip grupo2-prototipo-datacenter.zip
   cd grupo2-prototipo-datacenter
   ```

2. Instale os pacotes base:
   ```bash
   sudo apt update
   sudo apt install -y nodejs qemu-system-x86 qemu-utils ansible xorriso openssh-client curl unzip
   ```

3. **HashiCorp Terraform:** o `./start.sh` baixa automaticamente o binário oficial em `./bin/terraform` na primeira vez que você rodar. *(Se já tiver `terraform` instalado no sistema, ele é usado automaticamente).*

4. Garanta acesso ao KVM para seu usuário:
   ```bash
   sudo usermod -aG kvm "$USER"
   newgrp kvm
   ```

---

### 2.3. Linux — Fedora

```bash
sudo dnf install -y nodejs qemu-kvm qemu-img ansible xorriso openssh-clients curl unzip
sudo usermod -aG kvm "$USER"
newgrp kvm
```
*(O `./start.sh` baixa o HashiCorp Terraform oficial automaticamente em `./bin/terraform`).*

---

### 2.4. Linux — Arch Linux / Manjaro

```bash
sudo pacman -S --needed nodejs qemu-full ansible libisoburn openssh curl unzip terraform
sudo usermod -aG kvm "$USER"
newgrp kvm
```

---

### 2.5. NixOS

Não precisa instalar nada globalmente. O arquivo `shell.nix` carrega QEMU/KVM, Ansible, xorriso e Node.js, e o `./start.sh` baixa o binário oficial do HashiCorp Terraform em `./bin/terraform`.

---

### 2.6. macOS (via Homebrew)

```bash
brew tap hashicorp/tap
brew install node qemu hashicorp/tap/terraform ansible xorriso
```
*(Em Macs Intel, o protótipo ativa automaticamente a aceleração `Hypervisor.framework / HVF`. Em Macs Apple Silicon, o QEMU executa a imagem Debian x86_64 via emulação `TCG`, levando um pouco mais de tempo no boot).*

---

## 3. Como Executar o Protótipo

Dentro da pasta `grupo2-prototipo-datacenter`:

```bash
chmod +x start.sh baixar-imagem.sh
./start.sh
```

Na primeira execução, se o arquivo `images/debian-12-genericcloud-amd64.qcow2` ainda não existir na pasta, o script chama `./baixar-imagem.sh` e baixa a imagem oficial do Debian 12 (~335 MB) uma única vez.

Quando o servidor subir, o terminal exibirá algo como:

```text
=============================================================
  Protótipo Real — Grupo 02 (QEMU + Terraform + Ansible)
  Interface Web:  http://127.0.0.1:8080
  Aceleração:     KVM (/dev/kvm)
  Golden Image:   OK (Debian 12 Cloud)
  Terraform:      Terraform v1.17.2
  Ansible:        ansible-playbook [core 2.21.5]
  Ferramenta ISO: xorrisofs
=============================================================
```

Abra no navegador a URL informada (`http://127.0.0.1:8080` — se a porta `8080` já estiver ocupada no seu computador, o sistema sobe automaticamente em `8081`, `8082`, etc.).

---

## 4. Como Funciona a Instanciação Real das Máquinas Virtuais

Para que todos os integrantes consigam explicar com segurança na apresentação o que acontece por baixo dos panos quando alguém clica em **"Provisionar VM Real"**, segue o ciclo completo de 5 etapas:

### Etapa 1 — Geração de chave SSH exclusiva (`ssh-keygen`)
O backend cria um diretório isolado em `generated/vm-001/` e gera um par de chaves criptográficas **Ed25519** (`<hostname>.pem` com permissão `600` e `<hostname>.pem.pub`). Nenhuma senha fixa é usada.

### Etapa 2 — Preparação do Cloud-init (`user-data`, `meta-data` e `seed.iso`)
Em vez de abrir um instalador gráfico de ISO e responder telas manualmente, o sistema grava dois arquivos YAML (`user-data` e `meta-data`) definindo:
* o **hostname** escolhido no formulário;
* a criação do usuário **`devops`** com permissão `sudo` sem senha;
* a injeção da **chave SSH pública** gerada na Etapa 1.

Em seguida, o `xorrisofs` (ou `genisoimage`) empacota esses dois arquivos em um pequeno disco virtual `seed.iso` com rótulo de volume **`cidata`** (padrão *NoCloud* reconhecido automaticamente pelo Cloud-init do Debian 12).

### Etapa 3 — Criação e Boot da VM via HashiCorp Terraform (`init` e `apply`)
O sistema gera dois arquivos Terraform:
* `tf-exec/main.tf`: módulo executável real usando o recurso `terraform_data`, que grava o estado em **`terraform.tfstate`**;
* `corporate-main.tf`: código HCL equivalente para o hipervisor corporativo escolhido no formulário (**VMware vSphere**, **Microsoft Hyper-V** ou **Proxmox VE**), demonstrando portabilidade da arquitetura.

Ao rodar `terraform apply -auto-approve`, o provisioner executa dois comandos reais:
1. **Clone instantâneo (*Copy-on-Write*):**
   ```bash
   qemu-img create -f qcow2 -F qcow2 -b images/debian-12-genericcloud-amd64.qcow2 disk.qcow2 10G
   ```
   Em vez de copiar os 335 MB inteiros da Golden Image, o `qemu-img` cria um disco diferencial de poucos kilobytes que grava apenas as alterações da nova VM — levando menos de 1 segundo.
2. **Inicialização do hipervisor QEMU/KVM:**
   O processo `qemu-system-x86_64` sobe em segundo plano (`-daemonize`), salva o número do processo em `qemu.pid`, anexa o `disk.qcow2` + `seed.iso` via barramento rápido `virtio` e configura redirecionamento de rede isolado (`hostfwd`):
   * Porta `127.0.0.1:2221` do host → porta `22` (SSH) da VM;
   * Porta `127.0.0.1:8091` do host → porta `80` (HTTP) da VM.
   *(Cada nova VM recebe automaticamente as próximas portas livres: `2222`/`8092`, `2223`/`8093`, etc.).*

### Etapa 4 — Boot do Debian 12 e Handshake SSH
Enquanto o kernel Linux inicia (~15 a 20 segundos com KVM), o serviço `cloud-init` lê o disco `seed.iso`, configura o hostname, cria o usuário `devops` e libera o daemon OpenSSH. O backend faz sondagens SSH a cada 2 segundos até a máquina responder com o hostname e a versão do kernel.

### Etapa 5 — Configuração da Stack via Ansible (`ansible-playbook`)
Assim que o SSH responde, o sistema gera `inventory.ini` e `site.yml` sob medida para a stack escolhida (**Nginx**, **PHP 8.2 + Nginx**, **Apache** ou **MariaDB + Nginx**) e executa o **Ansible** real via SSH dentro da VM:
* atualiza o cache `apt` e instala os pacotes da stack;
* coleta fatos reais da VM (`ansible_hostname`, `ansible_distribution`, `ansible_kernel`, `ansible_processor_vcpus`, `ansible_memtotal_mb`);
* gera e publica a página de status em `/var/www/html/index.html` (ou `index.php`);
* garante que o serviço (`nginx`, `apache2` ou `mariadb`) esteja iniciado e habilitado no boot.

---

## 5. Como Acessar e Comprovar a VM ao Vivo

Quando o console exibir **`[PRONTO]`**, aparecem duas provas diretas:

1. **Acesso HTTP real:** clique em **Abrir `http://127.0.0.1:8091` ↗**. A página carregada vem de dentro da VM Debian 12 recém-criada.
2. **Acesso SSH real:** clique em **Copiar SSH** e cole no seu terminal. Você entrará dentro da VM Linux (`devops@srv-web-01:~$`). Comandos rápidos para mostrar na demonstração:
   ```bash
   hostname              # Confirma o nome configurado pelo Cloud-init
   uname -a              # Mostra o kernel Linux da VM Debian 12
   lscpu | grep "CPU(s)" # Confirma as vCPUs alocadas pelo OpenTofu
   free -h               # Confirma a memória RAM alocada
   systemctl status nginx --no-pager  # Confirma o serviço instalado pelo Ansible
   ```
3. **Desprovisionamento limpo (`terraform destroy`):** na tabela **Servidores Virtuais Ativos**, clique em **Destruir**. O backend executa `terraform destroy -auto-approve`, que lê `qemu.pid`, encerra o processo QEMU, apaga `disk.qcow2` e `seed.iso` e limpa o `terraform.tfstate` — demonstrando o controle contra *VM Sprawl*.

---

## 6. Solução de Problemas Comuns

* **Erro `Permission denied` em `/dev/kvm`:** adicione seu usuário ao grupo `kvm` (`sudo usermod -aG kvm $USER`) e reinicie a sessão do terminal. Sem acesso a `/dev/kvm`, o protótipo ainda roda em modo software (`TCG`), apenas levando mais tempo no boot.
* **Erro `Permissions 0777 for '*.pem' are too open` no Windows WSL2:** você extraiu o projeto dentro de `/mnt/c/`. Mova a pasta para dentro da home do Linux (`~/grupo2-prototipo-datacenter`) e rode `./start.sh` de lá.
* **Porta 8080 já em uso:** não precisa alterar nada; o servidor detecta automaticamente e sobe na porta `8081` (ou seguinte), imprimindo a URL exata no terminal.
* **Timeout de SSH em máquinas sem KVM:** se estiver rodando em emulação software (`TCG`), dê preferência à stack **Nginx** e 1 ou 2 vCPUs para um boot mais leve.
