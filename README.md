# Como executar o Sistema de Agendamento de OS

Guia passo a passo para instalar, ligar, usar e manter o sistema num computador com Windows. Os comandos são para o **PowerShell**, executados na pasta do projeto.

## 1. Visão geral

O sistema roda em quatro containers do Docker, iniciados juntos pelo Docker Compose:

| Serviço | Função | Endereço |
|---|---|---|
| `web` | Telas do sistema (Angular servido pelo nginx) | http://localhost:8080 |
| `api` | Regras de negócio (NestJS), atrás do nginx | http://localhost:8080/api |
| `db` | Banco PostgreSQL 17 | `localhost:5434` (só nesta máquina) |
| `backup` | Backup diário do banco às 02:00 | pasta `backups/` |

Os dados ficam num volume do Docker (`pgdata`). Desligar ou reiniciar o computador **não apaga** os dados, e os containers voltam sozinhos quando o Docker Desktop abre.

## 2. Pré-requisitos

- **Windows 10 ou 11** com virtualização habilitada.
- **Docker Desktop** instalado e **aberto** (o ícone da baleia deve indicar "Engine running").
- **Git**, para baixar o código.
- **Node.js 22 LTS**: só para quem for desenvolver fora do Docker (seção 7).

As portas **8080** e **5434** precisam estar livres. Se não estiverem, veja a seção 9.

## 3. Primeira execução

### 3.1 Baixar o código

```powershell
git clone https://github.com/devJhonatanL/sistema-agendamento-os.git
```

```powershell
cd sistema-agendamento-os
```

### 3.2 Criar o arquivo de configuração (`.env`)

O `.env` guarda as senhas e **nunca** vai para o GitHub. Crie-o a partir do modelo:

```powershell
Copy-Item .env.example .env
```

Gere dois valores aleatórios, um para a senha do banco e outro para o segredo do login (JWT). Rode o comando abaixo **duas vezes** e copie cada resultado:

```powershell
$b = New-Object byte[] 32; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b); -join ($b | ForEach-Object { $_.ToString('x2') })
```

Abra o `.env` (por exemplo, `notepad .env`) e troque:

| Variável | O que colocar |
|---|---|
| `POSTGRES_PASSWORD` | o primeiro valor gerado |
| `DATABASE_URL` e `DATABASE_URL_TESTE` | troque `troque-esta-senha` pelo mesmo primeiro valor (usadas só no desenvolvimento e nos testes) |
| `JWT_SECRET` | o segundo valor gerado |

Os demais valores podem ficar como estão. **Importante:** defina a senha do banco antes da primeira subida. Depois que o banco é criado, mudar `POSTGRES_PASSWORD` no `.env` não muda a senha dentro do banco.

### 3.3 Subir o sistema

```powershell
docker compose up -d --build
```

A primeira vez demora alguns minutos (o Docker baixa as imagens e compila a API e a interface). Para acompanhar o estado:

```powershell
docker compose ps
```

O sistema está pronto quando `db`, `api` e `backup` aparecem como **(healthy)** e `web` como **Up**. Ao iniciar, a API aplica sozinha as migrações do banco.

### 3.4 Criar o Administrador

O sistema admite **um único Administrador**, criado por linha de comando. Troque nome, e-mail e telefone pelos dados reais:

```powershell
docker compose exec api node dist/scripts/criar-administrador.js --nome "Nome do Administrador" --email admin@empresa.com.br --telefone 62999999999
```

O comando mostra o código do funcionário, o e-mail e uma **senha temporária**. **Anote a senha na hora:** ela não aparece de novo.

### 3.5 Primeiro acesso

1. Abra http://localhost:8080.
2. Entre com o e-mail e a senha temporária.
3. O sistema pede uma senha nova: pelo menos 8 caracteres, diferente da temporária e igual na confirmação.
4. Pronto: o menu mostra todas as áreas do Administrador.

### 3.6 Preparar o uso

Para só experimentar o sistema, dá para carregar uma base fictícia pronta, com equipe, clientes e 150 OS. Na pasta `apps/api`, com o banco do Compose no ar:

Popular:

```powershell
cd apps/api; node test/dados-ficticios.mjs
```

Remover:

```powershell
cd apps/api; node test/dados-ficticios.mjs --limpar
```

Para uso real, sugestão de ordem, toda pela tela:

1. **Funcionários:** cadastre a equipe (Atendente, Supervisor técnico, Técnico, Gestor) com uma senha temporária para cada um. Cada pessoa troca a senha no primeiro acesso.
2. **Catálogo:** cadastre os tipos de serviço e depois os planos.
3. **Clientes** e **Contratações:** feitos pelo Atendente ou pelo Administrador.
4. **Ordens de serviço:** abrir (Atendente), agendar (Supervisor técnico), executar (Técnico), aprovar e cancelar conforme o perfil.
5. **Relatórios:** Administrador e Gestor consultam, imprimem e exportam PDF.

A sessão expira após **30 minutos sem uso**. Basta entrar de novo.

## 4. Uso diário

Ligar (se estiver parado):

```powershell
docker compose up -d
```

Ver o estado dos serviços:

```powershell
docker compose ps
```

Desligar **sem perder dados**:

```powershell
docker compose down
```

Ver os registros da API (útil quando algo dá errado):

```powershell
docker compose logs api --tail 100
```

> **Atenção:** `docker compose down -v` apaga o volume e **todo o banco de dados**. Não use, a não ser que queira começar do zero.

## 5. Atualizar para uma nova versão

```powershell
git pull
```

```powershell
docker compose up -d --build
```

Os dados são preservados. Novas migrações são aplicadas pela API ao iniciar. Por segurança, faça um backup imediato antes de atualizar (seção 6).

## 6. Backup

O backup é automático: todo dia às 02:00, na pasta `backups/` do projeto, guardando 7 cópias diárias, 4 semanais e 6 mensais. Responsável: **Eliesio Junior**.

- **Conferir:** em `docker compose ps`, o serviço `backup` deve estar **(healthy)**. Se aparecer **(unhealthy)**, não há backup nas últimas 26 horas; veja `backups/backup.log`.
- **Backup imediato:**

  ```powershell
  docker compose exec backup sh /opt/backup/backup.sh
  ```

- **Testar a restauração** (mensalmente; não mexe no banco em uso). Rode no **Git Bash**:

  ```sh
  sh scripts/verificar-backup.sh
  ```

A política completa e o procedimento de recuperação estão em [backup.md](backup.md). Os backups ficam só neste computador: copie a pasta `backups/` para outro lugar de vez em quando, se puder.

## 7. Desenvolvimento (opcional)

Para alterar o código com recarga automática, suba só o banco pelo Docker e rode API e interface pelo Node.js 22:

```powershell
docker compose up -d db
```

Em um terminal (API em http://localhost:3000):

```powershell
cd apps/api; npx -y npm@11 install; npx prisma generate; npm run start:dev
```

Em outro terminal (interface em http://localhost:4200, que encaminha `/api` para a porta 3000):

```powershell
cd apps/web; npx -y npm@11 install; npm start
```

Use `npx -y npm@11 install` em vez de `npm install`: o npm 10 falha com o erro `edgesOut`.

**Alterações no banco** são feitas por migração SQL escrita à mão em `apps/api/prisma/migrations/`. Nunca use `prisma migrate dev` nem `prisma db push`: eles apagariam gatilhos, CHECKs e índices que o Prisma não representa. Detalhes no `CLAUDE.md` e em `docs/decisoes.md`.

## 8. Testes

Com o banco do Compose no ar:

| O que | Comando (na pasta indicada) |
|---|---|
| Testes unitários da API | `cd apps/api; npm test` |
| Testes da API com banco (usa o banco `os_teste`, nunca o real) | `cd apps/api; npm run test:e2e` |
| Testes das telas | `cd apps/web; npx ng test --watch=false` |
| Ambiente e persistência (Git Bash) | `sh scripts/verificar-ambiente.sh` |
| Backup e restauração em banco isolado (Git Bash) | `sh scripts/verificar-backup.sh` |
| Desempenho com 1.000 OS (exige banco vazio; limpa no fim) | `cd apps/api; node test/desempenho/pesquisa-os.mjs` |

## 9. Problemas comuns

| Sintoma | Causa provável e solução |
|---|---|
| `docker` não é reconhecido, ou erro ao conectar no Docker | O Docker Desktop não está aberto. Abra-o e espere "Engine running". |
| Erro "port is already allocated" ao subir | A porta 8080 ou 5434 está em uso por outro programa. Troque `WEB_PORTA_HOST` ou `POSTGRES_PORTA_HOST` no `.env` e suba de novo. Com outra porta web, o endereço muda (ex.: http://localhost:8081). |
| Página não abre logo após ligar | A API ainda está iniciando. Espere `api` ficar **(healthy)** em `docker compose ps`. |
| `api` reiniciando sem parar | Veja `docker compose logs api --tail 100`. Causa comum: `POSTGRES_PASSWORD` alterado depois de o banco ter sido criado. Volte a senha original no `.env`. |
| "Muitas tentativas. Aguarde um minuto" | Limite de 10 tentativas de login por minuto. Espere um minuto. |
| Entra e volta para o login | A sessão expirou (30 minutos sem uso) ou o funcionário foi inativado. Entre de novo ou fale com o Administrador. |
| O script do Administrador diz que já existe um | O sistema admite só um. Se a senha dele foi esquecida, use o comando de redefinição abaixo. |
| Esqueci a senha do Administrador | No servidor, rode `docker compose exec api node dist/scripts/redefinir-senha-administrador.js`. O comando mostra o e-mail de login e uma senha temporária nova (uma única vez), encerra as sessões abertas e exige a troca no primeiro acesso. |
| `backup` aparece **(unhealthy)** | Leia `backups/backup.log` e rode um backup imediato (seção 6). |

## 10. Acesso por outros computadores

Pela configuração atual, o sistema **só aceita conexões do próprio computador** (as portas estão ligadas a `127.0.0.1` no `compose.yaml`, por segurança). Para outros computadores da rede acessarem, é preciso:

1. publicar a porta web para a rede no `compose.yaml` (trocar `127.0.0.1:` pelo IP do servidor ou removê-lo);
2. de preferência, servir por **HTTPS** e então colocar `COOKIE_SEGURO=true` no `.env`;
3. liberar a porta no Firewall do Windows.

Essa mudança expõe o sistema na rede: combine antes com o responsável.
