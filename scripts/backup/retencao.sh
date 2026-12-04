#!/usr/bin/env sh
# Mantém somente os N backups mais recentes de uma pasta.
# Uso: sh retencao.sh <pasta> <quantidade>
# Os nomes (os_AAAA-MM-DD_HHMMSS.dump) ordenam pela data.
set -eu
PASTA="$1"
MANTER="$2"
case "$MANTER" in
  ''|*[!0-9]*) echo "retencao.sh: quantidade inválida: $MANTER" >&2; exit 1 ;;
esac
[ "$MANTER" -ge 1 ] || { echo "retencao.sh: a quantidade deve ser pelo menos 1" >&2; exit 1; }

ls -1 "$PASTA" | grep '^os_.*\.dump$' | sort -r | tail -n +"$((MANTER + 1))" | while read -r antigo; do
  rm -f "$PASTA/$antigo"
done
