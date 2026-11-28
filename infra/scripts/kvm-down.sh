#!/usr/bin/env bash
# Script standalone para desligamento limpo do processo QEMU/KVM e limpeza dos artefatos
set -euo pipefail

WORK_DIR="./.vm-runtime"
HOSTNAME="vm"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --work-dir) WORK_DIR="$2"; shift 2 ;;
    --hostname) HOSTNAME="$2"; shift 2 ;;
    *) echo "[ERRO] Parâmetro desconhecido: $1" >&2; exit 1 ;;
  esac
done

PID_PATH="${WORK_DIR}/qemu.pid"

if [[ -f "$PID_PATH" ]]; then
  PID="$(cat "$PID_PATH")"
  if kill -0 "$PID" 2>/dev/null; then
    echo "[*] Enviando SIGTERM para processo QEMU (PID ${PID})..."
    kill "$PID" 2>/dev/null || true
    for _ in 1 2 3 4 5; do
      kill -0 "$PID" 2>/dev/null || break
      sleep 1
    done
    if kill -0 "$PID" 2>/dev/null; then
      echo "[!] Processo ainda ativo — enviando SIGKILL (PID ${PID})."
      kill -9 "$PID" 2>/dev/null || true
    fi
  fi
fi

rm -f "${WORK_DIR}/disk.qcow2" "${WORK_DIR}/seed.iso" "${WORK_DIR}/qemu.pid" "${WORK_DIR}/console.log"
echo "[OK] VM '${HOSTNAME}' encerrada e arquivos temporários removidos de ${WORK_DIR}."
