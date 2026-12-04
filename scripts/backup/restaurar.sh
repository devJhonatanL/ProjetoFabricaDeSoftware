#!/usr/bin/env sh
# Restaura um backup em um banco ISOLADO (nunca no banco em uso).
# Uso: docker compose exec backup sh /opt/backup/restaurar.sh <arquivo.dump> [banco]
# O banco de destino (padrão os_restauracao) precisa ter "restauracao" ou
# "teste" no nome e ser diferente de PGDATABASE. Ele é recriado do zero.
set -eu
ARQUIVO="${1:?informe o arquivo .dump}"
DESTINO="${2:-os_restauracao}"

if [ "$DESTINO" = "$PGDATABASE" ]; then
  echo "Recusado: o destino não pode ser o banco em uso ($PGDATABASE)." >&2
  exit 1
fi
case "$DESTINO" in
  *restauracao*|*teste*) ;;
  *) echo "Recusado: o banco de destino precisa ter 'restauracao' ou 'teste' no nome." >&2; exit 1 ;;
esac
[ -f "$ARQUIVO" ] || { echo "Arquivo não encontrado: $ARQUIVO" >&2; exit 1; }

dropdb --if-exists --force "$DESTINO"
createdb "$DESTINO"
# Os dados entram antes dos gatilhos e das chaves, então o gatilho que impede
# alterar o histórico não interfere. Qualquer erro interrompe a restauração.
pg_restore --exit-on-error --no-owner --dbname="$DESTINO" "$ARQUIVO"
echo "Restaurado $ARQUIVO em $DESTINO." >&2
