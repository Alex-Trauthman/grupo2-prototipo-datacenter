#!/usr/bin/env bash
# Baixa a Golden Image oficial (Debian 12 por padrão, ou Ubuntu 24.04 com --ubuntu)
set -euo pipefail

cd "$(dirname "$0")"
mkdir -p images

TARGET="${1:-debian-12}"

case "$TARGET" in
  debian|debian-12)
    IMG="images/debian-12-genericcloud-amd64.qcow2"
    URL="https://cloud.debian.org/images/cloud/bookworm/latest/debian-12-genericcloud-amd64.qcow2"
    LABEL="Debian 12 GenericCloud (~335 MB)"
    ;;
  ubuntu|--ubuntu|ubuntu-2404)
    IMG="images/ubuntu-24.04-server-cloudimg-amd64.img"
    URL="https://cloud-images.ubuntu.com/noble/current/noble-server-cloudimg-amd64.img"
    LABEL="Ubuntu 24.04 LTS Cloud Image (~600 MB)"
    ;;
  *)
    echo "Uso: $0 [debian-12 | ubuntu-2404]" >&2
    exit 1
    ;;
esac

if [ -f "$IMG" ]; then
  echo "[OK] Golden Image já existe em $IMG ($(du -h "$IMG" | cut -f1))."
  exit 0
fi

echo "[*] Baixando Golden Image oficial ${LABEL}..."
if command -v curl >/dev/null 2>&1; then
  curl -fSL -o "${IMG}.tmp" "$URL"
elif command -v wget >/dev/null 2>&1; then
  wget -O "${IMG}.tmp" "$URL"
else
  echo "[ERRO] Instale 'curl' ou 'wget' para baixar a imagem." >&2
  exit 1
fi

mv "${IMG}.tmp" "$IMG"
echo "[OK] Golden Image baixada com sucesso em $IMG."
