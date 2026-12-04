#!/usr/bin/env sh
# Processo principal do serviço `backup`: faz um backup por dia a partir do
# horário configurado (BACKUP_HORARIO, padrão 02:00, fuso TZ do container).
# Se o container estava parado no horário, o backup do dia é feito assim que
# ele voltar. Uma falha é registrada no log e repetida na volta seguinte.
set -u
HORARIO="${BACKUP_HORARIO:-02:00}"
ALVO="$(echo "$HORARIO" | tr -d ':')"
DIR="${BACKUP_DIR:-/backups}"
INTERVALO_FALHA=900 # 15 minutos entre tentativas depois de uma falha
mkdir -p "$DIR/diario"
echo "Serviço de backup iniciado: diário às $HORARIO ($TZ), pasta $DIR." >&2

while true; do
  AGORA="$(date +%H%M)"
  HOJE="$(date +%Y-%m-%d)"
  if [ "$AGORA" -ge "$ALVO" ] && ! ls "$DIR/diario" | grep -q "^os_$HOJE"; then
    if ! sh /opt/backup/backup.sh >/dev/null; then
      sleep "$INTERVALO_FALHA"
      continue
    fi
  fi
  sleep 60
done
