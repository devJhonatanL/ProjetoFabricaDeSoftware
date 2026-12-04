#!/usr/bin/env sh
# Verificação do backup e da restauração (RNF-08, Etapa 10).
# Uso (Git Bash ou Linux, na raiz do repositório, com o Compose no ar):
#   sh scripts/verificar-backup.sh
# Não altera o banco em uso: só lê dele. Restaura no banco isolado
# os_restauracao, compara e apaga esse banco no fim (MANTER_RESTAURACAO=1 mantém).
set -eu
# Git Bash (Windows) converteria /opt/... e /backups/... em caminhos do Windows.
export MSYS_NO_PATHCONV=1

RESTAURADO="os_restauracao"
falhar() { echo "FALHA: $*" >&2; exit 1; }
bk() { docker compose exec -T "$@"; }
# Consulta em um banco pelo container de backup (que tem o cliente psql).
sql() { bk backup psql -v ON_ERROR_STOP=1 -X -At -d "$1" -c "$2"; }
ORIGEM="$(bk backup sh -c 'echo $PGDATABASE' | tr -d '\r')"

docker compose up -d backup >/dev/null 2>&1

echo "1. Backup sob demanda"
ARQUIVO="$(bk backup sh /opt/backup/backup.sh | tail -n 1 | tr -d '\r')"
case "$ARQUIVO" in /backups/diario/os_*.dump) ;; *) falhar "backup.sh não devolveu o arquivo ($ARQUIVO)" ;; esac
echo "   OK: $ARQUIVO"

echo "2. Restauração no banco isolado $RESTAURADO"
bk backup sh /opt/backup/restaurar.sh "$ARQUIVO" "$RESTAURADO"

echo "3. Mesmo conteúdo, tabela por tabela (quantidade de linhas e md5 do conteúdo)"
TABELAS="$(sql "$ORIGEM" "SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY 1" | tr -d '\r')"
[ -n "$TABELAS" ] || falhar "nenhuma tabela encontrada em $ORIGEM"
TOTAL_LINHAS=0
for t in $TABELAS; do
  CONSULTA="SELECT count(*) || ':' || coalesce(md5(string_agg(x::text, '|' ORDER BY x::text)), '-') FROM \"$t\" x"
  A="$(sql "$ORIGEM" "$CONSULTA" | tr -d '\r')"
  B="$(sql "$RESTAURADO" "$CONSULTA" | tr -d '\r')"
  [ "$A" = "$B" ] || falhar "tabela $t difere (origem $A, restaurado $B)"
  printf '   %-22s %s linhas\n' "$t" "${A%%:*}"
  TOTAL_LINHAS=$((TOTAL_LINHAS + ${A%%:*}))
done
echo "   OK: $(echo "$TABELAS" | wc -l | tr -d ' ') tabelas e $TOTAL_LINHAS linhas idênticas."

echo "4. Mesma estrutura (gatilhos, índices com lower(), CHECKs, funções, sequências)"
# O pg_dump 17 escreve \restrict/\unrestrict com uma chave aleatória por execução.
esquema() { bk backup pg_dump --schema-only --no-owner -d "$1" | tr -d '\r' | grep -Ev '^.(un)?restrict '; }
[ "$(esquema "$ORIGEM")" = "$(esquema "$RESTAURADO")" ] || falhar "o esquema restaurado difere do original"
[ -n "$(esquema "$RESTAURADO" | grep 'CREATE TRIGGER')" ] || falhar "dump de esquema vazio"
for s in $(sql "$ORIGEM" "SELECT sequencename FROM pg_sequences WHERE schemaname = 'public' ORDER BY 1" | tr -d '\r'); do
  A="$(sql "$ORIGEM" "SELECT coalesce(last_value, 0) FROM pg_sequences WHERE sequencename = '$s'" | tr -d '\r')"
  B="$(sql "$RESTAURADO" "SELECT coalesce(last_value, 0) FROM pg_sequences WHERE sequencename = '$s'" | tr -d '\r')"
  [ "$A" = "$B" ] || falhar "sequência $s difere ($A × $B)"
done
GATILHOS="$(sql "$RESTAURADO" "SELECT count(*) FROM pg_trigger WHERE NOT tgisinternal" | tr -d '\r')"
[ "$GATILHOS" -ge 3 ] || falhar "esperava pelo menos 3 gatilhos, encontrou $GATILHOS"
echo "   OK: esquema idêntico, sequências no mesmo valor, $GATILHOS gatilhos."

echo "5. Regras do banco funcionando no restaurado"
if sql "$RESTAURADO" "BEGIN; UPDATE historico_status SET motivo_ou_observacoes = 'x'; ROLLBACK;" >/dev/null 2>&1; then
  # Sem linhas no histórico o UPDATE não dispara o gatilho; prova com uma linha.
  [ "$(sql "$RESTAURADO" "SELECT count(*) FROM historico_status" | tr -d '\r')" = "0" ] \
    || falhar "o histórico restaurado aceitou UPDATE"
  echo "   (histórico vazio: gatilho conferido só pela estrutura)"
else
  echo "   OK: o histórico restaurado recusa UPDATE (fn_historico_somente_inclusao)."
fi
sql "$RESTAURADO" "SELECT f_sem_acento('Instalação') = 'Instalacao'" | grep -q '^t' \
  || falhar "f_sem_acento ausente no restaurado"
MIGRACOES_A="$(sql "$ORIGEM" "SELECT string_agg(migration_name, ',' ORDER BY migration_name) FROM _prisma_migrations WHERE finished_at IS NOT NULL" | tr -d '\r')"
MIGRACOES_B="$(sql "$RESTAURADO" "SELECT string_agg(migration_name, ',' ORDER BY migration_name) FROM _prisma_migrations WHERE finished_at IS NOT NULL" | tr -d '\r')"
[ "$MIGRACOES_A" = "$MIGRACOES_B" ] || falhar "migrações registradas diferem"
echo "   OK: f_sem_acento e as migrações ($MIGRACOES_B) restauradas."

echo "6. A API sobe sobre o banco restaurado"
USUARIO="$(bk backup sh -c 'echo $PGUSER' | tr -d '\r')"
SENHA="$(bk backup sh -c 'echo $PGPASSWORD' | tr -d '\r')"
SAIDA="$(docker compose run --rm --no-deps -T \
  -e DATABASE_URL="postgresql://$USUARIO:$SENHA@db:5432/$RESTAURADO" \
  api sh -c 'npx prisma migrate status' 2>&1 || true)"
echo "$SAIDA" | grep -q "Database schema is up to date" || { echo "$SAIDA" >&2; falhar "migrate status no restaurado"; }
echo "   OK: o Prisma reconhece o banco restaurado como atualizado (nenhuma migração pendente)."
# Uma segunda API, isolada (sem porta publicada), sobre o banco restaurado.
API_ISOLADA="sistema-os-api-restauracao"
docker rm -f "$API_ISOLADA" >/dev/null 2>&1 || true
docker compose run -d --rm --no-deps --name "$API_ISOLADA" \
  -e DATABASE_URL="postgresql://$USUARIO:$SENHA@db:5432/$RESTAURADO" api >/dev/null
SAUDE=""
for _ in $(seq 1 30); do
  SAUDE="$(docker exec "$API_ISOLADA" wget -qO- http://127.0.0.1:3000/api/saude 2>/dev/null || true)"
  case "$SAUDE" in *'"banco":"ok"'*) break ;; esac
  sleep 2
done
docker rm -f "$API_ISOLADA" >/dev/null 2>&1 || true
case "$SAUDE" in *'"banco":"ok"'*) ;; *) falhar "a API isolada não respondeu sobre o banco restaurado" ;; esac
echo "   OK: uma API isolada iniciou sobre o banco restaurado e respondeu /api/saude com banco ok."

echo "7. Proteções do script de restauração"
if bk backup sh /opt/backup/restaurar.sh "$ARQUIVO" "$ORIGEM" >/dev/null 2>&1; then falhar "restaurou sobre o banco em uso"; fi
if bk backup sh /opt/backup/restaurar.sh "$ARQUIVO" producao2 >/dev/null 2>&1; then falhar "aceitou destino sem 'restauracao'"; fi
echo "   OK: recusa o banco em uso e destinos sem 'restauracao'/'teste' no nome."

echo "8. Falha no backup não deixa arquivo pela metade"
ANTES="$(bk backup sh -c 'ls /backups/diario | wc -l' | tr -d '\r ')"
if bk -e PGPASSWORD=senha-errada backup sh /opt/backup/backup.sh >/dev/null 2>&1; then falhar "backup com senha errada não falhou"; fi
DEPOIS="$(bk backup sh -c 'ls /backups/diario | wc -l' | tr -d '\r ')"
PARCIAIS="$(bk backup sh -c 'ls -A /backups | grep -c "^\.parcial" || true' | tr -d '\r ')"
[ "$ANTES" = "$DEPOIS" ] && [ "$PARCIAIS" = "0" ] || falhar "falha deixou arquivos ($ANTES → $DEPOIS, parciais $PARCIAIS)"
bk backup tail -n 1 /backups/backup.log | grep -q FALHA || falhar "a falha não foi registrada no backup.log"
echo "   OK: código de erro, nenhum arquivo novo e FALHA registrada no backup.log."

echo "9. Retenção (7 diários, 4 semanais, 6 mensais)"
bk backup sh -c 'set -e; d=$(mktemp -d)
  for i in 01 02 03 04 05 06 07 08 09 10; do : > "$d/os_2026-01-${i}_020000.dump"; done
  : > "$d/outro-arquivo.txt"
  sh /opt/backup/retencao.sh "$d" 7
  [ "$(ls "$d" | grep -c "^os_")" = 7 ] || exit 1
  [ -e "$d/os_2026-01-10_020000.dump" ] && [ ! -e "$d/os_2026-01-03_020000.dump" ] && [ -e "$d/outro-arquivo.txt" ] || exit 1
  ! sh /opt/backup/retencao.sh "$d" 0 2>/dev/null
  rm -rf "$d"' || falhar "a retenção não manteve exatamente os 7 mais recentes"
echo "   OK: mantém os 7 mais recentes, apaga os antigos e não toca em outros arquivos."

echo "10. Saúde do serviço"
bk backup sh /opt/backup/saude.sh || falhar "healthcheck do backup não passa com um backup recente"
echo "   OK: healthcheck saudável com backup de menos de 26 horas."

if [ "${MANTER_RESTAURACAO:-0}" != "1" ]; then
  bk backup dropdb --if-exists --force "$RESTAURADO"
fi
echo "OK: backup e restauração verificados."
