# ADR 0001: Migração para Monorepo, Clean Architecture no Backend e Feature-Sliced Design no Frontend

- **Status:** Aceito e Implementado
- **Data:** 2026-11-13
- **Decisores:** Arquitetura de Software

---

## 1. Contexto e Problema

O projeto **4diac Web IDE** nasceu como uma aplicação monolítica Next.js onde componentes de interface React, Route Handlers de API (`src/app/api/*`), acesso direto ao banco de dados MongoDB e servidores/sockets de rede stateful (listeners UDP nativos com `dgram`, broker TCP MQTT v3.1.1 embarcado com `net`, cliente Modbus/TCP e scanner mDNS Bonjour) compartilhavam o mesmo pacote e diretórios técnicos genéricos (`src/components`, `src/core/services`, `src/core/repositories`).

Essa organização apresentava três limitações arquiteturais para evolução em larga escala:

1. **Acoplamento entre UI e Daemons de Rede Industrial:** O ciclo de vida de sockets TCP/UDP de longa duração ficava atrelado ao empacotamento das rotas do Next.js.
2. **Ausência de Fronteiras de Domínio (Bounded Contexts):** Regras puras de negócio (como inferência de tipos de telemetria, decodificação de datagramas binários do ESP32 e nomenclatura sequencial de controladores) estavam misturadas com chamadas de I/O (`mongodb`, `fs`, `fetch`) e componentes React.
3. **Duplicação e Fragilidade de Contratos:** Não havia uma camada única de schemas de validação em tempo de execução nem geração automatizada de especificações OpenAPI.

---

## 2. Decisão

Decidimos reestruturar o repositório em um **Monorepo** baseado em Workspaces (`npm`/`pnpm` + `Turborepo`), dividido em quatro unidades fundamentais:

1. **`packages/config` (`@4diac/config`):**
   Centraliza os presets de TypeScript (`tsconfig.base.json`, `tsconfig.nextjs.json`, `tsconfig.node.json`), Prettier e regras de ESLint com verificação estrita de fronteiras arquiteturais (`no-restricted-imports`).
2. **`packages/shared` (`@4diac/shared`):**
   Centraliza todos os schemas de validação **Zod**, tipos inferidos, DTOs, constantes do catálogo IEC 61499 (`BLOCK_SCHEMA`) e catálogo SCADA (`WIDGET_CATALOG`).
3. **`apps/api` (`@4diac/api`):**
   Backend Node.js estruturado como um **Modular Monolith em Clean Architecture**. O código é agrupado exclusivamente por domínio de negócio (`auth`, `projects`, `devices`, `telemetry`, `dashboards`), subdividido estritamente em:
   - `domain/`: Entidades puras, regras de negócio livres de I/O e interfaces de portas (Repositories e Gateways).
   - `application/`: Casos de uso (Use Cases) orientados aos princípios SOLID e Inversão de Dependência.
   - `infrastructure/`: Repositórios MongoDB (com fallback transparente em `local_db.json`), daemons UDP/MQTT/Modbus/mDNS, controladores HTTP e rotas.
   - **OpenAPI Vivo:** Geração automática da especificação OpenAPI 3.1 (`/api/openapi.json`) e interface interativa Scalar (`/api/docs`) a partir dos schemas Zod de `@4diac/shared`.
4. **`apps/web` (`@4diac/web`):**
   Frontend Next.js 16 organizado segundo **Feature-Sliced Design (FSD)**:
   - `src/app/`: Exclusivamente roteamento, layouts, loading e error boundaries.
   - `src/features/`: Módulos de negócio isolados (`auth`, `mesh-editor`, `device-discovery`, `scada-dashboard`, `workspace-hub`), expondo apenas uma API pública via `index.ts`.
   - `src/entities/`: Modelos visuais de domínio (`FunctionBlockNode`) e stores globais (`session`, `notification`).
   - `src/shared/`: Cliente HTTP base (`httpClient`) e componentes puros de infraestrutura de UI (`ThemeProvider`, `ThemeToggle`).

---

## 3. Consequências

### Positivas
- **Isolamento de Domínio e Testabilidade:** Os casos de uso em `apps/api/src/modules/*/application/` e as regras em `domain/` podem ser testados unitariamente em memória sem necessidade de instanciar o MongoDB, abrir portas UDP/TCP ou depender de hardware ESP32 físico.
- **Contratos Sincronizados (Docs-as-Code):** Qualquer evolução nos schemas Zod de `@4diac/shared` reflete instantaneamente na checagem estática do frontend, na validação em runtime do backend e na documentação viva OpenAPI 3.1 (`/api/docs`).
- **Prevenção de Regressões Arquiteturais:** As regras de lint em `@4diac/config` bloqueiam automaticamente importações proibidas entre camadas do FSD e da Clean Architecture.
- **Compatibilidade Transparente de Rotas:** O uso de `rewrites` em `apps/web/next.config.ts` preserva todas as chamadas relativas `/api/*` do frontend apontando para `@4diac/api`.

### Negativas / Trade-offs
- **Aumento no Número de Arquivos:** A separação explícita em `domain`, `application`, `infrastructure` e `index.ts` (Barrel Files) aumenta a quantidade de arquivos para operações CRUD simples, um custo intencional em prol da escalabilidade e manutenibilidade.
