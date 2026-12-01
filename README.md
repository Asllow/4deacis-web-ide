# 4diac Web IDE — Engenharia IEC 61499 & Supervisório SCADA

Ambiente Web Integrado (IDE) para modelagem de malhas de controle distribuído baseadas na norma **IEC 61499**, programação de algoritmos de controle em **Lua** embarcados em microcontroladores **ESP32**, descoberta automática de hardware via **mDNS (Bonjour)** e supervisão **IHM/SCADA** multiprotocolo (**HTTP, UDP, MQTT v3.1.1 e Modbus/TCP**).

---

## 1. Arquitetura do Monorepo

O repositório segue padrões de engenharia de larga escala (**Clean Architecture**, **Modular Monolith**, **Feature-Sliced Design** e **Docs-as-Code**):

```text
4diac-web-ide/
├── apps/
│   ├── api/                 # @4diac/api — Backend Node.js (Clean Architecture / Modular Monolith)
│   └── web/                 # @4diac/web — Frontend Next.js 16 + React 19 (Feature-Sliced Design)
├── packages/
│   ├── shared/              # @4diac/shared — Schemas Zod, DTOs, Catálogos IEC 61499 e SCADA
│   └── config/              # @4diac/config — Presets de TSConfig, Prettier e ESLint Boundaries
├── docs/
│   ├── ARCHITECTURE.md      # Diagramas C4 e de Sequência em Mermaid.js
│   └── adr/                 # Architecture Decision Records (ADRs)
├── scripts/
│   ├── ensure-docker.mjs    # Inicialização automática resiliente do container MongoDB
│   └── dev-monorepo.mjs     # Orquestrador simultâneo de @4diac/api e @4diac/web
└── docker-compose.yml       # Serviço MongoDB 7 local
```

Para detalhes profundos sobre os fluxos internos e diagramas C4, consulte:
- [Documentação de Arquitetura e Diagramas C4 (`docs/ARCHITECTURE.md`)](./docs/ARCHITECTURE.md)
- [ADR 0001 — Estrutura Monorepo e Arquitetura (`docs/adr/0001-estrutura-monorepo-arquitetura.md`)](./docs/adr/0001-estrutura-monorepo-arquitetura.md)

---

## 2. Visão Geral dos Módulos

### Backend (`apps/api` — `@4diac/api`)
Agrupado por contexto de negócio em `src/modules/<dominio>/`, separando estritamente `domain/`, `application/` e `infrastructure/`:
- **`auth`**: Registro e autenticação de operadores industriais com derivação criptográfica `scrypt`.
- **`projects`**: Persistência e versionamento de malhas de controle IEC 61499 (grafos de blocos e conexões).
- **`devices`**: Varredura mDNS (`_http._tcp`), atribuição sequencial de identificadores (`ESP32S3-0001`), detecção de conflitos de NVS, provisionamento e deploy distribuído.
- **`telemetry`**: Broker Dinâmico de Telemetria agnóstico a protocolo, acompanhado de daemon receptor UDP (`dgram`), broker TCP MQTT v3.1.1 embarcado (`net`) e cliente ativo Modbus/TCP (`FC 0x03`).
- **`dashboards`**: Persistência de painéis supervisórios SCADA e layouts de instrumentos.

### Frontend (`apps/web` — `@4diac/web`)
Organizado em camadas FSD (`app/`, `features/`, `entities/`, `shared/`):
- **`features/workspace-hub`**: Central do operador para gestão de malhas de controle e painéis supervisórios.
- **`features/mesh-editor`**: Canvas visual React Flow, catálogo de blocos IEC 61499, editor Monaco para scripts Lua com análise sintática em tempo real (`luaparse`) e compilador de topologia distribuída (`generateDistributedMesh`).
- **`features/device-discovery`**: Monitoramento contínuo mDNS e reconciliação de controladores ESP32 na rede local.
- **`features/scada-dashboard`**: Grade supervisória de 24 colunas (padrão ISA-101) com 5 instrumentos (`value_card`, `line_chart`, `gauge`, `status_led`, `history_table`), exportação CSV e console de controle dos adaptadores UDP/MQTT/Modbus.
- **`features/auth`**: Fluxo de login e credenciamento de operadores.

---

## 3. Pré-requisitos e Setup

- **Node.js** `>= 20.x` (com suporte nativo a TypeScript strip-types e Web Fetch API)
- **Docker Desktop** *(opcional — caso o Docker esteja fechado ou indisponível, o backend aciona automaticamente o motor de persistência local em arquivo `local_db.json` sem perda de funcionalidade)*

### Instalação

Na raiz do monorepo, instale as dependências de todos os workspaces:

```bash
npm install
```

---

## 4. Scripts do Monorepo

| Script | Descrição |
| :--- | :--- |
| `npm run dev` | Verifica/inicia o container MongoDB (`ensure-docker.mjs`) e sobe simultaneamente `@4diac/api` (porta `3333`) e `@4diac/web` (porta `3000`). |
| `npm run dev:web` | Inicia apenas o servidor de desenvolvimento Next.js (`@4diac/web`) na porta `3000`. |
| `npm run dev:api` | Inicia apenas o servidor Node.js (`@4diac/api`) em modo watch na porta `3333`. |
| `npm run build` | Executa o build de produção da aplicação `@4diac/web`. |
| `npm run typecheck` | Valida estritamente a tipagem TypeScript (`tsc --noEmit`) em `@4diac/shared`, `@4diac/api` e `@4diac/web`. |
| `npm run lint` | Executa o ESLint validando padrões de código e regras de fronteira arquitetural entre módulos. |
| `npm run db:up` | Inicia o container `4diac-mongodb` em background via Docker Compose. |
| `npm run db:stop` | Para o container `4diac-mongodb`. |

---

## 5. Endereços e Contratos de API Vivos (OpenAPI 3.1)

Com o ambiente em execução (`npm run dev`):

- **Aplicação Web (IDE & Supervisório SCADA):** `http://localhost:3000`
- **Documentação Interativa da API (Scalar UI):** `http://localhost:3000/api/docs` (ou `http://localhost:3333/api/docs`)
- **Especificação OpenAPI 3.1.0 (JSON Vivo):** `http://localhost:3000/api/openapi.json` (ou `http://localhost:3333/api/openapi.json`)
