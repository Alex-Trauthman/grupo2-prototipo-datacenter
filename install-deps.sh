#!/usr/bin/env bash
# Instalador multiplataforma de dependências do Protótipo Local (Grupo 02 — UNITINS)
# Suporta: Ubuntu/Debian/WSL2, Fedora/RHEL, Arch/Manjaro, openSUSE, macOS (Homebrew) e NixOS.
set -euo pipefail

OS="$(uname -s)"
echo "[*] Detectando sistema operacional (${OS})..."

if [[ "$OS" == "Darwin" ]]; then
  if ! command -v brew >/dev/null 2>&1; then
    echo "[ERRO] Instale o Homebrew primeiro: https://brew.sh"
    exit 1
  fi
  echo "[*] Instalando dependências no macOS via Homebrew..."
  brew install node qemu ansible xorriso
  echo "[OK] Dependências instaladas no macOS. Execute ./start.sh para baixar a imagem + Terraform e iniciar."
  exit 0
fi

if [[ "$OS" != "Linux" ]]; then
  echo "[!] Sistema '${OS}' detectado. No Windows, execute este projeto dentro do WSL2 (Ubuntu)."
  exit 1
fi

if [[ -f /etc/os-release ]]; then
  # shellcheck disable=SC1091
  source /etc/os-release
  DISTRO="${ID:-unknown}"
else
  DISTRO="unknown"
fi

case "$DISTRO" in
  ubuntu|debian|linuxmint|pop|kali)
    echo "[*] Instalando dependências via apt (${DISTRO})..."
    sudo apt-get update
    sudo apt-get install -y nodejs npm qemu-system-x86 qemu-utils ansible xorriso openssh-client curl unzip
    if [[ -e /dev/kvm ]]; then
      sudo usermod -aG kvm "$USER" || true
      echo "[*] Usuário '$USER' adicionado ao grupo 'kvm' (reabra o terminal se /dev/kvm pedir permissão)."
    fi
    ;;
  fedora|rhel|centos|rocky|almalinux)
    echo "[*] Instalando dependências via dnf (${DISTRO})..."
    sudo dnf install -y nodejs qemu-system-x86 qemu-img ansible xorriso openssh-clients curl unzip
    if [[ -e /dev/kvm ]]; then
      sudo usermod -aG kvm "$USER" || true
    fi
    ;;
  arch|manjaro|endeavouros)
    echo "[*] Instalando dependências via pacman (${DISTRO})..."
    sudo pacman -Sy --needed --noconfirm nodejs qemu-base ansible libisoburn openssh curl unzip
    if [[ -e /dev/kvm ]]; then
      sudo usermod -aG kvm "$USER" || true
    fi
    ;;
  opensuse*|sles)
    echo "[*] Instalando dependências via zypper (${DISTRO})..."
    sudo zypper install -y nodejs qemu-x86 qemu-tools ansible xorriso openssh curl unzip
    if [[ -e /dev/kvm ]]; then
      sudo usermod -aG kvm "$USER" || true
    fi
    ;;
  nixos)
    echo "[*] NixOS detectado — nenhuma instalação global necessária! Use './start.sh' (usa shell.nix automaticamente)."
    ;;
  *)
    echo "[!] Distribuição '${DISTRO}' não mapeada automaticamente."
    echo "    Instale manualmente: nodejs, qemu-system-x86_64, qemu-img, ansible-playbook, xorriso (ou genisoimage), openssh, curl e unzip."
    exit 1
    ;;
esac

echo "[OK] Ambiente pronto! Agora execute: ./start.sh"
