#!/usr/bin/env sh
# Healthcheck do serviço `backup`: saudável se existe backup diário com menos
# de 26 horas. Caso contrário, `docker compose ps` mostra "unhealthy", que é o
# sinal para o responsável verificar o backup.log.
DIR="${BACKUP_DIR:-/backups}"
find "$DIR/diario" -name 'os_*.dump' -mmin -1560 2>/dev/null | grep -q .
