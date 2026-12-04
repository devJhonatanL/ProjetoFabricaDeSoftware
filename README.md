# Sistema de Agendamento de Ordem de Serviço

Sistema web interno para provedores de internet registrarem, agendarem, acompanharem e concluírem ordens de serviço. Projeto Fábrica de Software — UEG, Unidade Goianésia.

Stack: Angular 21 · NestJS 12 · Prisma 7 · PostgreSQL 17 · Docker Compose.

## Pré-requisitos
- Docker Desktop em execução.
- Node.js 22 LTS (apenas para desenvolver fora do Docker).

## Primeira execução
1. Copie `.env.example` para `.env` e troque as senhas e o `JWT_SECRET`.
2. Suba tudo:
   ```sh
   docker compose up -d --build
   ```
3. Crie o primeiro Administrador. A senha temporária aparece uma única vez e deve ser trocada no primeiro acesso:
   ```sh
   docker compose exec api node dist/scripts/criar-administrador.js --nome "Seu Nome" --email voce@empresa.com --telefone 62999999999
   ```
4. Acesse http://localhost:8080 e entre com esse e-mail. A API responde em http://localhost:8080/api.

A API aplica as migrações pendentes ao iniciar. Os dados ficam no volume `pgdata`: `docker compose down` preserva os dados, mas `docker compose down -v` **apaga o banco**.

## Desenvolvimento local
Com o banco do Compose rodando (`docker compose up -d db`):

```sh
# API em http://localhost:3000
cd apps/api && npm install && npx prisma generate && npm run start:dev

# Interface em http://localhost:4200 (encaminha /api para a porta 3000)
cd apps/web && npm install && npm start
```

Se o `npm install` falhar com `reading 'edgesOut'`, use `npx -y npm@11 install` (bug do npm 10).

## Testes
```sh
cd apps/api && npm test                 # unitários
cd apps/api && npm run test:e2e         # API + PostgreSQL de teste (os_teste)
cd apps/web && npm test -- --watch=false
sh scripts/verificar-ambiente.sh        # Compose, conexão e persistência após reinício
sh scripts/verificar-backup.sh          # backup e restauração em banco isolado
```

## Backup
O serviço `backup` do Compose faz um backup diário às 02:00 em `./backups` (7 diários, 4 semanais, 6 mensais). Responsável: Eliesio Junior.

```sh
docker compose exec backup sh /opt/backup/backup.sh   # backup imediato
sh scripts/verificar-backup.sh                        # confere o backup e restaura em banco isolado
```

## Documentação
- `Monografia.pdf`: fonte principal do projeto.
