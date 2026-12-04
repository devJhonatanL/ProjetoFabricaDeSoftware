#!/usr/bin/env sh
# Gera um backup completo do banco (pg_dump em formato custom, compactado).
# Executado pelo serviço `backup` do Compose (agendar.sh) ou manualmente:
#   docker compose exec backup sh /opt/backup/backup.sh
# Conexão: variáveis PGHOST, PGUSER, PGPASSWORD e PGDATABASE do container.
# Saída: caminho do arquivo gerado na última linha; código 1 em caso de falha.
set -eu
umask 077 # backups contêm dados pessoais (LGPD): somente o dono lê.

DIR="${BACKUP_DIR:-/backups}"
mkdir -p "$DIR/diario" "$DIR/semanal" "$DIR/mensal"
ARQUIVO_LOG="$DIR/backup.log"
log() { echo "$(date '+%Y-%m-%d %H:%M:%S %z') $*" | tee -a "$ARQUIVO_LOG" >&2; }

NOME="os_$(date +%Y-%m-%d_%H%M%S).dump"
PARCIAL="$DIR/.parcial-$NOME"
DESTINO="$DIR/diario/$NOME"

# O pg_dump lê tudo em uma única transação (instantâneo consistente) e não
# bloqueia a API. O arquivo só ganha o nome final depois de conferido.
if ! pg_dump --format=custom --compress=6 --file="$PARCIAL" 2>>"$ARQUIVO_LOG"; then
  rm -f "$PARCIAL"
  log "FALHA: pg_dump de $PGDATABASE não concluiu."
  exit 1
fi
if ! pg_restore --list "$PARCIAL" >/dev/null 2>>"$ARQUIVO_LOG"; then
  rm -f "$PARCIAL"
  log "FALHA: o arquivo gerado não pôde ser lido pelo pg_restore."
  exit 1
fi
mv "$PARCIAL" "$DESTINO"

# Promoção para semanal e mensal (cópias do diário).
MES="$(date +%Y-%m)"
if [ -z "$(ls "$DIR/mensal" | grep "^os_$MES-" || true)" ]; then
  cp "$DESTINO" "$DIR/mensal/$NOME"
fi
if [ -z "$(find "$DIR/semanal" -name 'os_*.dump' -mtime -7 2>/dev/null)" ]; then
  cp "$DESTINO" "$DIR/semanal/$NOME"
fi

RETENCAO="$(dirname "$0")/retencao.sh"
sh "$RETENCAO" "$DIR/diario" "${BACKUP_RETENCAO_DIARIA:-7}"
sh "$RETENCAO" "$DIR/semanal" "${BACKUP_RETENCAO_SEMANAL:-4}"
sh "$RETENCAO" "$DIR/mensal" "${BACKUP_RETENCAO_MENSAL:-6}"

log "OK: $DESTINO ($(du -h "$DESTINO" | cut -f1))"
echo "$DESTINO"
