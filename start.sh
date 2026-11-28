#!/usr/bin/env bash
# Inicializador multiplataforma do Protótipo Local (Ubuntu/Debian/WSL2, Fedora, Arch, macOS e NixOS)
set -euo pipefail

cd "$(dirname "$0")"
export PATH="$PWD/bin:$PATH"

# 1. Baixa a Golden Image Debian 12 automaticamente na primeira execução
if [ ! -f "images/debian-12-genericcloud-amd64.qcow2" ]; then
  ./baixar-imagem.sh debian-12
fi

# 2. Baixa o binário oficial HashiCorp Terraform compatível com SO/arquitetura caso não esteja instalado
if ! command -v terraform >/dev/null 2>&1 && ! command -v tofu >/dev/null 2>&1; then
  OS_RAW="$(uname -s)"
  ARCH_RAW="$(uname -m)"
  TF_OS=""
  TF_ARCH=""

  case "$OS_RAW" in
    Linux)  TF_OS="linux" ;;
    Darwin) TF_OS="darwin" ;;
  esac
  case "$ARCH_RAW" in
    x86_64|amd64)  TF_ARCH="amd64" ;;
    aarch64|arm64) TF_ARCH="arm64" ;;
  esac

  if [[ -n "$TF_OS" && -n "$TF_ARCH" ]]; then
    TF_VER="1.17.2"
    echo "[*] Baixando HashiCorp Terraform v${TF_VER} (${TF_OS}_${TF_ARCH}) em ./bin/terraform..."
    mkdir -p bin
    curl -fSL -o /tmp/terraform_g2.zip "https://releases.hashicorp.com/terraform/${TF_VER}/terraform_${TF_VER}_${TF_OS}_${TF_ARCH}.zip"
    if command -v unzip >/dev/null 2>&1; then
      unzip -o /tmp/terraform_g2.zip -d bin/ >/dev/null
    elif command -v nix-shell >/dev/null 2>&1; then
      nix-shell -p unzip --run "unzip -o /tmp/terraform_g2.zip -d bin/ >/dev/null"
    else
      echo "[ERRO] 'unzip' não encontrado. Rode ./install-deps.sh primeiro." >&2
      exit 1
    fi
    rm -f /tmp/terraform_g2.zip bin/LICENSE.txt
    chmod +x bin/terraform
  fi
fi

has_iac() {
  command -v terraform >/dev/null 2>&1 || command -v tofu >/dev/null 2>&1
}

has_iso() {
  command -v xorrisofs >/dev/null 2>&1 || command -v genisoimage >/dev/null 2>&1 || command -v mkisofs >/dev/null 2>&1 || command -v hdiutil >/dev/null 2>&1
}

# 3. Inicia nativamente em qualquer sistema que já tenha as ferramentas; usa nix-shell como fallback no NixOS
if command -v node >/dev/null 2>&1 && command -v qemu-system-x86_64 >/dev/null 2>&1 && has_iac && command -v ansible-playbook >/dev/null 2>&1 && has_iso; then
  exec node server.js
elif command -v nix-shell >/dev/null 2>&1; then
  echo "[*] Carregando ambiente completo (KVM/QEMU + Terraform + Ansible + xorriso) via nix-shell..."
  exec nix-shell --run "PATH=\"$PWD/bin:\$PATH\" node server.js"
else
  echo "[!] Algumas dependências não foram encontradas no PATH."
  echo "    Execute './install-deps.sh' para instalar automaticamente (Ubuntu/Debian/Fedora/Arch/macOS)."
  if command -v node >/dev/null 2>&1; then
    exec node server.js
  else
    exit 1
  fi
fi
