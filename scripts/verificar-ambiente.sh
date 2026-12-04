#!/usr/bin/env sh
# Verificação da Etapa 1: o Compose sobe, a API consulta o banco pelo Prisma
# e um registro sobrevive ao reinício do ambiente (volume pgdata).
# Uso (Git Bash ou Linux, na raiz do repositório): sh scripts/verificar-ambiente.sh
set -eu

URL_SAUDE="http://127.0.0.1:${WEB_PORTA_HOST:-8080}/api/saude"
MARCADOR="verificacao-persistencia-$$"
psql_db() { docker compose exec -T db sh -c "psql -v ON_ERROR_STOP=1 -U \"\$POSTGRES_USER\" -d \"\$POSTGRES_DB\" -Atc \"$1\""; }
esperar_saude() {
  for _ in $(seq 1 45); do
    if curl -sf "$URL_SAUDE" | grep -q '"banco":"ok"'; then return 0; fi
    sleep 2
  done
  echo "FALHA: $URL_SAUDE não respondeu com banco ok." >&2
  return 1
}

docker compose up -d --build
esperar_saude
echo "OK: API e banco respondem em $URL_SAUDE"

psql_db "INSERT INTO tipo_servico (nome) VALUES ('$MARCADOR')" >/dev/null
docker compose down
docker compose up -d
esperar_saude

ENCONTRADO=$(psql_db "SELECT count(*) FROM tipo_servico WHERE nome = '$MARCADOR'")
psql_db "DELETE FROM tipo_servico WHERE nome = '$MARCADOR'" >/dev/null
if [ "$ENCONTRADO" != "1" ]; then
  echo "FALHA: o registro não sobreviveu ao reinício." >&2
  exit 1
fi
echo "OK: dados preservados após reiniciar o ambiente."

# Reinício simultâneo de todos os containers (como ao reiniciar o Docker):
# a API pode subir antes do banco e precisa se recuperar sozinha.
docker compose restart
esperar_saude
echo "OK: o ambiente se recupera de um reinício simultâneo dos containers."
