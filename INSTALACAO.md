# Guia de Instalação do Zero — 4diac Web IDE

Este guia detalha o passo a passo completo para preparar uma máquina totalmente nova (**Windows 10/11** ou **Linux**), sem nenhuma ferramenta previamente instalada, até deixar o **4diac Web IDE** rodando e validado.

> [!IMPORTANT]
> Leia os dois requisitos críticos abaixo antes de iniciar:
> 1. **Versão do Node.js:** o backend (`@4diac/api`) utiliza `registerHooks` de `node:module` e execução nativa de TypeScript em `scripts/ts-loader.mjs`, exigindo **Node.js >= 22.18.0** (recomendado **Node.js v24 LTS**). Versões anteriores (como Node.js 20.x) falham ao iniciar a API.
> 2. **Gerenciador de pacotes (`pnpm`):** o pacote `apps/api/package.json` usa o protocolo `"workspace:*"` (definido junto a `pnpm-workspace.yaml`). Portanto, utilize **`pnpm install`** para instalar as dependências — rodar `npm install` diretamente falha com `EUNSUPPORTEDPROTOCOL`.

---

## Visão Geral dos Requisitos

| Ferramenta | Obrigatória? | Versão Recomendada | Finalidade no Projeto |
| :--- | :--- | :--- | :--- |
| **Git** | Sim | Mais recente | Clonar o repositório do projeto |
| **Node.js** | Sim | **v24 LTS** (`>= 22.18.0`) | Executar `@4diac/api`, `@4diac/web` e scripts do monorepo |
| **pnpm** | Sim | **v9+** ou **v10+** | Instalar dependências do monorepo com suporte a `workspace:*` |
| **Navegador Web** | Sim | Chrome, Edge ou Firefox | Acessar a IDE Web, SCADA e documentação OpenAPI |
| **Docker** | Opcional | Docker Desktop (Win) / Engine (Linux) | Subir o container `4diac-mongodb` (MongoDB 7). Sem Docker, o sistema usa automaticamente `local_db.json`. |
| **VS Code** | Opcional | Mais recente | Edição de código-fonte e configuração |

> [!NOTE]
> Não é necessário instalar compiladores C/C++ (`node-gyp`, Visual Studio Build Tools ou `build-essential`) para este projeto: as dependências são JavaScript puro ou distribuem binários pré-compilados.

---

## 1. Preparar o Ambiente no Windows (Windows 10 / 11)

Abra um terminal **PowerShell** (pressione `Win + X` e escolha **Terminal** ou **Windows PowerShell**). Sempre que instalar uma nova ferramenta, **feche e abra novamente** o terminal para atualizar a variável `PATH`.

### Passo 1.1 — Instalar o Git

**Opção A — Via `winget` (mais rápido, já vem no Windows 10/11):**
```powershell
winget install --id Git.Git -e --source winget
```

**Opção B — Instalador oficial:**
1. Baixe o instalador em: https://git-scm.com/download/win
2. Execute o `.exe` mantendo as opções padrão (*Next* até concluir).

Feche e reabra o PowerShell e valide:
```powershell
git --version
```

### Passo 1.2 — Instalar o Node.js (v24 LTS)

**Opção A — Via `winget`:**
```powershell
winget install --id OpenJS.NodeJS.LTS -e --source winget
```

**Opção B — Instalador oficial (`.msi`):**
1. Acesse: https://nodejs.org/
2. Baixe a versão **LTS (v24.x)** para Windows (x64 ou ARM64 conforme o seu processador).
3. Execute o `.msi` mantendo as opções padrão (certifique-se de que *Add to PATH* está marcado).

Feche e reabra o PowerShell e confirme que a versão exibida é `v22.18.0` ou superior (idealmente `v24.x`):
```powershell
node -v
npm -v
```

### Passo 1.3 — Liberar scripts no PowerShell e instalar o `pnpm`

No Windows, a política padrão do PowerShell pode bloquear scripts globais instalados via npm (`pnpm.ps1`). Configure para o seu usuário atual e instale o `pnpm`:

```powershell
Set-ExecutionPolicy -Scope CurrentUser -ExecutionPolicy RemoteSigned
npm install -g pnpm
```

Valide a instalação:
```powershell
pnpm -v
```

### Passo 1.4 — Instalar o Docker Desktop *(Opcional — para usar MongoDB 7)*

> [!TIP]
> Se você não quiser instalar o Docker agora, pule para a **Seção 3**. O projeto detecta a ausência do Docker e grava os dados automaticamente em `local_db.json` na raiz do repositório.

1. Abra o PowerShell **como Administrador** e habilite o WSL 2 (caso ainda não esteja ativo):
   ```powershell
   wsl --install
   ```
   Reinicie o computador se o Windows solicitar.
2. Instale o **Docker Desktop**:
   - Via `winget`:
     ```powershell
     winget install --id Docker.DockerDesktop -e --source winget
     ```
   - Ou baixe o instalador oficial em: https://www.docker.com/products/docker-desktop/
3. Abra o **Docker Desktop** pelo Menu Iniciar pela primeira vez, aceite os termos e aguarde até o ícone indicar *Engine running*.
4. Valide no PowerShell:
   ```powershell
   docker --version
   docker compose version
   ```

> [!NOTE]
> No Windows, quando o Docker Desktop está instalado no caminho padrão (`C:\Program Files\Docker\Docker\Docker Desktop.exe`), o script `scripts/ensure-docker.mjs` (executado por `npm run dev`) abre o Docker Desktop automaticamente se ele estiver fechado.

---

## 2. Preparar o Ambiente no Linux

As instruções abaixo funcionam nas principais distribuições (**Ubuntu / Debian**, **Fedora** e **Arch Linux**). Abra o Terminal do sistema.

### Passo 2.1 — Instalar `git` e `curl`

- **Ubuntu / Debian / Linux Mint:**
  ```bash
  sudo apt update && sudo apt install -y git curl ca-certificates
  ```
- **Fedora / RHEL:**
  ```bash
  sudo dnf install -y git curl ca-certificates
  ```
- **Arch Linux:**
  ```bash
  sudo pacman -Syu --noconfirm git curl ca-certificates
  ```

Valide o Git:
```bash
git --version
```

### Passo 2.2 — Instalar o Node.js (v24 LTS) via `nvm`

> [!WARNING]
> **Não instale o Node.js diretamente pelo `apt install nodejs` padrão** no Ubuntu/Debian, pois os repositórios da distribuição costumam fornecer versões antigas (v12, v18 ou v20) incompatíveis com o loader TypeScript deste projeto.

1. Instale o **nvm** (Node Version Manager):
   ```bash
   curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.3/install.sh | bash
   ```
2. Recarregue o perfil do shell (ou feche e reabra o terminal):
   ```bash
   export NVM_DIR="$HOME/.nvm"
   [ -s "$NVM_DIR/nvm.sh" ] && \. "$NVM_DIR/nvm.sh"
   ```
3. Instale e defina o **Node.js v24 LTS** como padrão:
   ```bash
   nvm install 24
   nvm alias default 24
   ```

*(Alternativa para Ubuntu/Debian sem `nvm` via NodeSource)*:
```bash
curl -fsSL https://deb.nodesource.com/setup_24.x | sudo -E bash -
sudo apt install -y nodejs
```

Valide as versões (confirme `v24.x` ou no mínimo `v22.18.0`):
```bash
node -v
npm -v
```

### Passo 2.3 — Instalar o `pnpm`

```bash
npm install -g pnpm
pnpm -v
```

### Passo 2.4 — Instalar o Docker Engine e Docker Compose *(Opcional — para usar MongoDB 7)*

> [!TIP]
> Se não desejar usar MongoDB em container agora, pule para a **Seção 3**. O projeto funciona integralmente com fallback local em `local_db.json`.

**Exemplo oficial para Ubuntu / Debian:**
```bash
sudo install -m 0755 -d /etc/apt/keyrings
curl -fsSL https://download.docker.com/linux/ubuntu/gpg | sudo gpg --dearmor -o /etc/apt/keyrings/docker.gpg
sudo chmod a+r /etc/apt/keyrings/docker.gpg

echo \
  "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.gpg] https://download.docker.com/linux/ubuntu \
  $(. /etc/os-release && echo "$VERSION_CODENAME") stable" | \
  sudo tee /etc/apt/sources.list.d/docker.list > /dev/null

sudo apt update
sudo apt install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
```

*(Para Debian, substitua `/ubuntu` por `/debian` na URL acima. Para Fedora, use o repositório oficial `docker-ce` via `dnf`; para Arch, `sudo pacman -S docker docker-compose`.)*

**Ativar o serviço e permitir rodar Docker sem `sudo` (obrigatório para o `scripts/ensure-docker.mjs` funcionar):**
```bash
sudo systemctl enable --now docker
sudo usermod -aG docker $USER
newgrp docker
```

Valide (deve responder sem pedir `sudo`):
```bash
docker info
docker compose version
```

---

## 3. Baixar e Instalar o Projeto (Windows e Linux)

### Passo 3.1 — Clonar o repositório

Escolha uma pasta de trabalho e execute:

```bash
git clone https://github.com/Asllow/4deacis-web-ide.git
cd 4deacis-web-ide
```

> [!NOTE]
> Caso o repositório esteja configurado como privado no GitHub, o Git solicitará autenticação:
> - **Windows:** o Git Credential Manager abrirá uma janela de login no navegador.
> - **Linux:** autentique usando uma chave SSH cadastrada no GitHub (`git@github.com:Asllow/4deacis-web-ide.git`) ou um Personal Access Token (PAT).

### Passo 3.2 — Instalar as dependências do monorepo

Na raiz do projeto (`4deacis-web-ide/`), execute:

```bash
pnpm install
```

Esse comando instala e vincula todos os workspaces declarados em `pnpm-workspace.yaml`:
- `apps/api` (`@4diac/api`)
- `apps/web` (`@4diac/web`)
- `packages/shared` (`@4diac/shared`)
- `packages/config` (`@4diac/config`)

> [!NOTE]
> Caso queira utilizar exclusivamente `npm install` sem `pnpm`, seria necessário substituir `"workspace:*"` por `"*"` em `apps/api/package.json`. Com `pnpm install`, o projeto funciona diretamente sem alterar nenhum arquivo.

### Passo 3.3 — Configurar variáveis de ambiente *(Opcional)*

Em ambiente de desenvolvimento local, **todas as variáveis possuem valores padrão seguros** — você pode rodar o projeto sem criar nenhum arquivo `.env`.

Caso queira personalizar a conexão com o MongoDB ou portas, crie o arquivo `.env.local` na raiz do projeto:

```env
MONGODB_URI=mongodb://127.0.0.1:27017/4diac_web_ide
MONGODB_DB=4diac_web_ide
```

Referência completa das variáveis reconhecidas pelo sistema:

| Variável | Padrão | Descrição |
| :--- | :--- | :--- |
| `MONGODB_URI` | `mongodb://127.0.0.1:27017/4diac_web_ide` | String de conexão do MongoDB |
| `MONGODB_DB` | `4diac_web_ide` | Nome do banco de dados |
| `LOCAL_DB_PATH` | `local_db.json` (na raiz) | Caminho customizado para o banco JSON de contingência |
| `API_PORT` | `3333` | Porta HTTP de escuta do backend `@4diac/api` |
| `API_INTERNAL_URL` | `http://127.0.0.1:3333` | URL interna usada pelo proxy `/api/*` do Next.js |
| `AUTH_SECRET` | Chave determinística local (dev) | Segredo HMAC-SHA256 dos cookies `HttpOnly` de sessão (**obrigatório trocar em produção**) |
| `ALLOWED_ORIGINS` | `localhost:3000`, `127.0.0.1:3000`, `3333` | Origens extras permitidas em CORS, separadas por vírgula |

> [!TIP]
> O frontend Next.js (`@4diac/web`) carrega `.env.local` automaticamente. Já o backend (`@4diac/api`) lê as variáveis diretamente do processo do sistema operacional (ele não usa biblioteca `dotenv`); portanto, se customizar `MONGODB_URI`, `API_PORT` ou `AUTH_SECRET` para a API, exporte-as no terminal antes de rodar `npm run dev`.

---

## 4. Banco de Dados (MongoDB 7 ou Fallback Local)

O projeto possui **persistência resiliente**:

- **Opção A — Com Docker (MongoDB 7):**
  Suba o container `4diac-mongodb` na porta `27017` executando na raiz:
  ```bash
  npm run db:up
  ```
  Para parar o container depois:
  ```bash
  npm run db:stop
  ```
  Na primeira conexão, a API cria automaticamente os índices das coleções (`users`, `projects`, `dashboards`, `devices`, `telemetry_channels` e `telemetry_history`).

- **Opção B — Sem Docker (Fallback Local Automático):**
  Se o Docker não estiver instalado ou não estiver rodando, a API cria e utiliza automaticamente o arquivo `local_db.json` na raiz do projeto, preservando o mesmo comportamento e validações de chave única.

---

## 5. Executar e Validar a Instalação

### Passo 5.1 — Iniciar o ambiente de desenvolvimento

Na raiz do projeto, execute:

```bash
npm run dev
```

O que acontece ao rodar esse comando:
1. O hook `predev` executa `scripts/ensure-docker.mjs` (verifica o Docker; no Windows tenta abrir o Docker Desktop se existir; sobe `docker compose up -d`; se não houver Docker, prossegue usando `local_db.json`).
2. Em seguida, `scripts/dev-monorepo.mjs` sobe simultaneamente:
   - **`@4diac/api`** na porta **`3333`**
   - **`@4diac/web`** na porta **`3000`**

**Outros comandos úteis disponíveis na raiz:**

| Comando | O que faz |
| :--- | :--- |
| `npm run dev:fast` | Sobe API + Web imediatamente sem checar o Docker antes |
| `pnpm run db:up && pnpm run dev` | Alternativa usando apenas `pnpm` (sobe o banco e inicia API + Web) |
| `npm run dev:api` | Inicia apenas o backend (`@4diac/api`) na porta `3333` |
| `npm run dev:web` | Inicia apenas o frontend (`@4diac/web`) na porta `3000` |
| `npm run typecheck` | Valida a tipagem TypeScript em `shared`, `api` e `web` |
| `npm run lint` | Executa o ESLint e valida fronteiras arquiteturais |
| `npm run build` | Gera o build de produção do frontend `@4diac/web` |

### Passo 5.2 — Checklist de verificação no navegador

Com `npm run dev` em execução, acesse:

1. **Interface Web (IDE & Supervisório SCADA):**  
   http://localhost:3000  
   Crie um usuário operador na tela inicial de login/registro e confirme o redirecionamento para a central de projetos (*Workspace Hub*).
2. **Documentação Interativa da API (Scalar UI):**  
   http://localhost:3000/api/docs (ou http://localhost:3333/api/docs)
3. **Especificação OpenAPI 3.1.0:**  
   http://localhost:3000/api/openapi.json

Opcionalmente, abra um segundo terminal na raiz e valide a saúde estática do código:
```bash
npm run typecheck
npm run lint
```

---

## 6. Rede, Firewall e Hardware ESP32 / SCADA *(Opcional)*

Se você for utilizar controladores **ESP32** reais na rede local (descoberta mDNS, deploy de malha IEC 61499 ou telemetria UDP/MQTT/Modbus), confira os requisitos de rede abaixo:

| Porta / Protocolo | Direção | Uso no Sistema |
| :--- | :--- | :--- |
| `3000/TCP` | Entrada local | Frontend Web Next.js (`@4diac/web`) |
| `3333/TCP` | Entrada local | Backend REST (`@4diac/api`) |
| `27017/TCP` | Local | MongoDB 7 (Docker) |
| `5353/UDP` | Multicast LAN | Descoberta automática mDNS / Bonjour (`_http._tcp`) de controladores ESP32 |
| `1883/TCP` *(configurável)* | Entrada LAN | Broker MQTT v3.1.1 embarcado |
| Portas `UDP` dinâmicas (ex.: `60000+`) | Entrada LAN | Receptor de telemetria UDP e comunicação entre ESP32s |
| `502/TCP` | Saída LAN | Cliente SCADA Modbus/TCP (`FC 0x03`) |
| `102/TCP` | Saída LAN | Cliente S7 (Siemens) |

- **Firewall:**
  - **Windows:** na primeira vez em que o Node.js abrir sockets de rede (mDNS/UDP/MQTT), o Firewall do Windows Defender exibirá um aviso — marque **Redes Privadas** e clique em **Permitir acesso**.
  - **Linux (UFW, se ativo):** libere o tráfego na sua sub-rede local ou as portas `5353/udp`, `1883/tcp` e as portas UDP configuradas no SCADA.
- **Proteção Anti-SSRF:** por segurança (`assertSafeLanDeviceIp`), o backend só aceita se comunicar com controladores ESP32/Modbus em endereços IPv4 privados **RFC 1918** (`192.168.x.x`, `10.x.x.x`, `172.16.0.0`–`172.31.255.255`) ou na mesma sub-rede LAN do servidor.

---

## 7. Solução de Problemas Comuns

### Erro `EUNSUPPORTEDPROTOCOL: Unsupported URL Type "workspace:"`
- **Causa:** você executou `npm install` em vez de `pnpm install`, e `apps/api/package.json` usa `"workspace:*"`.
- **Solução:** instale o `pnpm` (`npm install -g pnpm`) e execute `pnpm install` na raiz.

### Erro `registerHooks is not a function` ou erro de sintaxe ao iniciar `@4diac/api`
- **Causa:** a versão do Node.js instalada é inferior a `22.18.0` (ex.: Node 18 ou Node 20).
- **Solução:** atualize para o **Node.js v24 LTS** (via instalador/winget no Windows ou `nvm install 24 && nvm alias default 24` no Linux), reabra o terminal e confira com `node -v`.

### PowerShell bloqueia o comando `pnpm` (`running scripts is disabled on this system`)
- **Causa:** política de execução padrão restrita no Windows.
- **Solução:** execute no PowerShell:
  ```powershell
  Set-ExecutionPolicy -Scope CurrentUser -ExecutionPolicy RemoteSigned
  ```

### Linux: `permission denied while trying to connect to the Docker daemon socket`
- **Causa:** seu usuário ainda não pertence ao grupo `docker` ou a sessão não foi recarregada.
- **Solução:**
  ```bash
  sudo usermod -aG docker $USER
  newgrp docker
  ```
  *(Se o erro persistir, faça logout e login novamente no sistema.)*

### Erro `EADDRINUSE` nas portas `3000` ou `3333`
- **Causa:** já existe outro processo usando a porta `3000` ou `3333`.
- **Solução:** encerre o processo antigo (no Windows: `netstat -ano | findstr :3333` e `taskkill /PID <PID> /F`; no Linux: `lsof -i :3333` e `kill <PID>`) ou defina outra porta via `API_PORT`.

### ESP32 não aparece na descoberta automática (mDNS)
- **Causa:** o PC e o ESP32 estão em sub-redes/VLANs diferentes, em rede Wi-Fi com isolamento de clientes (*AP Isolation*), ou o Firewall do sistema bloqueou a porta `5353/UDP`.
- **Solução:** conecte o PC e o ESP32 na mesma rede local privada (ex.: `192.168.x.x`), verifique o firewall para `5353/UDP` e permita o Node.js em redes privadas.
