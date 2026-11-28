#!/usr/bin/env bash
# Script standalone para criar e iniciar uma VM Linux real em KVM/QEMU + Cloud-init
# Suporta Linux com KVM (/dev/kvm), macOS (Hypervisor.framework HVF) e fallback TCG (software/WSL2).
set -euo pipefail

HOSTNAME="web-local-01"
VCPUS="2"
RAM_MB="1024"
DISK_SIZE="10G"
BASE_IMAGE=""
SSH_PORT="2222"
HTTP_PORT="8092"
WORK_DIR="./.vm-runtime"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --hostname)   HOSTNAME="$2"; shift 2 ;;
    --vcpus)      VCPUS="$2"; shift 2 ;;
    --ram)        RAM_MB="$2"; shift 2 ;;
    --disk-size)  DISK_SIZE="$2"; shift 2 ;;
    --base-image) BASE_IMAGE="$2"; shift 2 ;;
    --ssh-port)   SSH_PORT="$2"; shift 2 ;;
    --http-port)  HTTP_PORT="$2"; shift 2 ;;
    --work-dir)   WORK_DIR="$2"; shift 2 ;;
    *) echo "[ERRO] Parâmetro desconhecido: $1" >&2; exit 1 ;;
  esac
done

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
ROOT_DIR="$(cd "${SCRIPT_DIR}/../.." && pwd)"

if [[ -z "$BASE_IMAGE" ]]; then
  BASE_IMAGE="${ROOT_DIR}/images/debian-12-genericcloud-amd64.qcow2"
fi

if [[ ! -f "$BASE_IMAGE" ]]; then
  echo "[!] Golden Image não encontrada em: $BASE_IMAGE"
  echo "    Execute '${ROOT_DIR}/baixar-imagem.sh' primeiro."
  exit 1
fi

mkdir -p "$WORK_DIR"
DISK_PATH="${WORK_DIR}/disk.qcow2"
SEED_ISO="${WORK_DIR}/seed.iso"
PID_PATH="${WORK_DIR}/qemu.pid"
CONSOLE_LOG="${WORK_DIR}/console.log"
KEY_PATH="${WORK_DIR}/${HOSTNAME}.pem"

# 1. Gera par de chaves SSH Ed25519 efêmero se ainda não existir
if [[ ! -f "$KEY_PATH" ]]; then
  ssh-keygen -t ed25519 -N "" -C "devops@${HOSTNAME}" -f "$KEY_PATH" >/dev/null
  chmod 600 "$KEY_PATH"
fi
PUB_KEY="$(cat "${KEY_PATH}.pub")"

# 2. Monta user-data e meta-data do Cloud-init
cat > "${WORK_DIR}/user-data" <<EOF
#cloud-config
hostname: ${HOSTNAME}
fqdn: ${HOSTNAME}.corp.local
manage_etc_hosts: true
users:
  - name: devops
    groups: [sudo]
    shell: /bin/bash
    sudo: ALL=(ALL) NOPASSWD:ALL
    lock_passwd: false
    ssh_authorized_keys:
      - ${PUB_KEY}
ssh_pwauth: false
package_update: false
EOF

cat > "${WORK_DIR}/meta-data" <<EOF
instance-id: local-${HOSTNAME}
local-hostname: ${HOSTNAME}
EOF

# 3. Empacota seed.iso (volume cidata) — compatível com Linux (xorrisofs/genisoimage/mkisofs) e macOS (hdiutil)
if command -v xorrisofs >/dev/null 2>&1; then
  xorrisofs -output "$SEED_ISO" -volid cidata -joliet -rock "${WORK_DIR}/user-data" "${WORK_DIR}/meta-data" >/dev/null 2>&1
elif command -v genisoimage >/dev/null 2>&1; then
  genisoimage -output "$SEED_ISO" -volid cidata -joliet -rock "${WORK_DIR}/user-data" "${WORK_DIR}/meta-data" >/dev/null 2>&1
elif command -v mkisofs >/dev/null 2>&1; then
  mkisofs -output "$SEED_ISO" -volid cidata -joliet -rock "${WORK_DIR}/user-data" "${WORK_DIR}/meta-data" >/dev/null 2>&1
elif command -v hdiutil >/dev/null 2>&1; then
  TMP_CI="${WORK_DIR}/cidata-src"
  mkdir -p "$TMP_CI"
  cp "${WORK_DIR}/user-data" "${WORK_DIR}/meta-data" "$TMP_CI/"
  rm -f "$SEED_ISO"
  hdiutil makehybrid -o "$SEED_ISO" -hfs -joliet -iso -default-volume-name cidata "$TMP_CI" >/dev/null
  rm -rf "$TMP_CI"
else
  echo "[ERRO] Instale xorriso, genisoimage ou mkisofs para gerar o seed.iso do Cloud-init." >&2
  exit 1
fi

# 4. Cria disco diferencial copy-on-write (qcow2) sobre a Golden Image
rm -f "$DISK_PATH"
qemu-img create -f qcow2 -F qcow2 -b "$BASE_IMAGE" "$DISK_PATH" "$DISK_SIZE" >/dev/null

# 5. Detecta acelerador de hardware (KVM no Linux / HVF no macOS / fallback TCG por software)
OS_NAME="$(uname -s)"
ACCEL_FLAGS=("-accel" "tcg" "-cpu" "max")
ACCEL_LABEL="TCG (emulação software — sem /dev/kvm)"

if [[ "$OS_NAME" == "Linux" && -r /dev/kvm && -w /dev/kvm ]]; then
  ACCEL_FLAGS=("-enable-kvm" "-cpu" "host")
  ACCEL_LABEL="KVM (/dev/kvm — Tipo 1 via VT-x/AMD-V)"
elif [[ "$OS_NAME" == "Darwin" && "$(uname -m)" == "x86_64" ]]; then
  ACCEL_FLAGS=("-accel" "hvf" "-cpu" "host")
  ACCEL_LABEL="macOS Hypervisor.framework (HVF)"
fi

# 6. Inicia QEMU/KVM headless com dispositivos paravirtualizados virtio e rede user-mode sem root
qemu-system-x86_64 \
  "${ACCEL_FLAGS[@]}" \
  -m "$RAM_MB" \
  -smp "$VCPUS" \
  -drive "file=${DISK_PATH},format=qcow2,if=virtio" \
  -drive "file=${SEED_ISO},format=raw,if=virtio" \
  -netdev "user,id=net0,hostfwd=tcp:127.0.0.1:${SSH_PORT}-:22,hostfwd=tcp:127.0.0.1:${HTTP_PORT}-:80" \
  -device virtio-net-pci,netdev=net0 \
  -display none \
  -daemonize \
  -pidfile "$PID_PATH" \
  -serial "file:${CONSOLE_LOG}"

echo "[OK] VM '${HOSTNAME}' iniciada!"
echo "     Acelerador : ${ACCEL_LABEL}"
echo "     PID QEMU   : $(cat "$PID_PATH")"
echo "     SSH        : ssh -i ${KEY_PATH} -p ${SSH_PORT} devops@127.0.0.1"
echo "     HTTP       : http://127.0.0.1:${HTTP_PORT}"
