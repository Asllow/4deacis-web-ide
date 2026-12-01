# Arquitetura do Sistema — 4diac Web IDE

Este documento descreve a arquitetura de software do **4diac Web IDE**, um ambiente integrado de engenharia para modelagem de malhas de controle distribuído baseadas na norma **IEC 61499**, execução de algoritmos embarcados em Lua (**ESP32 / FreeRTOS**) e supervisão industrial **IHM/SCADA** (norma **ANSI/ISA-101**).

---

## 1. Visão Geral e Princípios de Engenharia

O repositório adota uma organização em **Monorepo** dividida em aplicações (`apps/`) e pacotes compartilhados (`packages/`), guiada pelos seguintes pilares:

- **Single Source of Truth de Contratos (`@4diac/shared`):** Schemas de validação **Zod**, DTOs, constantes do catálogo IEC 61499 (`BLOCK_SCHEMA`) e instrumentos SCADA (`WIDGET_CATALOG`) são centralizados e compartilhados entre frontend, backend e especificação OpenAPI.
- **Clean Architecture & Modular Monolith (`@4diac/api`):** O backend Node.js é fatiado verticalmente por **Bounded Contexts** (`auth`, `projects`, `devices`, `telemetry`, `dashboards`). Cada módulo isola estritamente regras puras (`domain/`), orquestração de casos de uso (`application/`) e adaptadores técnicos (`infrastructure/`).
- **Feature-Sliced Design — FSD (`@4diac/web`):** O frontend Next.js 16 desacopla roteamento (`app/`) da lógica de domínio (`features/`), modelos visuais/stores (`entities/`) e fundação técnica (`shared/`), expondo apenas APIs públicas via `index.ts`.
- **Fronteiras Arquiteturais Automatizadas (`@4diac/config`):** Regras estritas de ESLint (`no-restricted-imports`) impedem violações de dependência entre camadas tanto no backend quanto no frontend.

---

## 2. Modelo C4 — Nível 2: Diagrama de Contêineres

```mermaid
flowchart TB
    Operador["Operador / Engenheiro de Controle\n(Navegador Web)"]

    subgraph Monorepo["4diac Web IDE (Host / Estação de Engenharia)"]
        WebApp["@4diac/web\n(Next.js 16 / React 19 — FSD)\nPorta 3000"]
        ApiServer["@4diac/api\n(Node.js Modular Monolith)\nPorta 3333"]
        SharedPkg["@4diac/shared\n(Schemas Zod, DTOs, Catálogos)"]
        Mongo[("MongoDB 7\n(Coleções + Time-Series)\nFallback: local_db.json")]
    end

    subgraph PlantaIndustrial["Planta Industrial / Rede Local (LAN)"]
        Esp32A["Controlador ESP32 #1\n(Runtime IEC 61499 + Lua VM)"]
        Esp32B["Controlador ESP32 #2\n(Runtime IEC 61499 + Modbus Server)"]
    end

    Operador -->|"HTTPS / UI Interativa"| WebApp
    WebApp -->|"REST JSON (/api/*)\nProxy Next.js Rewrites"| ApiServer
    WebApp -.->|"Importa Tipos e Schemas"| SharedPkg
    ApiServer -.->|"Valida Contratos e Gera OpenAPI 3.1"| SharedPkg
    ApiServer -->|"Driver Nativo TCP :27017\nou Fallback FS"| Mongo

    ApiServer <-->|"mDNS / Bonjour (_http._tcp)\nDescoberta de Hardware"| Esp32A
    ApiServer <-->|"mDNS / Bonjour (_http._tcp)"| Esp32B
    ApiServer -->|"HTTP POST /provision & /deploy\n(Topologia Particionada)"| Esp32A
    ApiServer -->|"HTTP POST /provision & /deploy"| Esp32B

    Esp32A -->|"Datagramas UDP / Publish MQTT"| ApiServer
    ApiServer <-->|"Modbus/TCP (FC 0x03)"| Esp32B
    Esp32A <-->|"Eventos/Dados Distribuídos\n(UDP Portas 60000+)"| Esp32B
```

---

## 3. Modelo C4 — Nível 3: Diagrama de Componentes

### 3.1. Backend `@4diac/api` (Clean Architecture / Modular Monolith)

```mermaid
flowchart LR
    subgraph Entry["Camada de Entrada HTTP"]
        Main["main.ts / app.ts"]
        OpenApi["OpenAPI 3.1 Registry\n(/api/openapi.json & /api/docs)"]
    end

    subgraph Modules["Módulos de Domínio (Bounded Contexts)"]
        direction TB
        subgraph AuthMod["Módulo: auth"]
            AuthInfra["AuthController + MongoUserRepository + ScryptHasher"]
            AuthApp["AuthenticateOrRegisterOperatorUseCase"]
            AuthDom["IUserEntity / IUserRepository / IPasswordHasher"]
            AuthInfra --> AuthApp --> AuthDom
        end

        subgraph ProjMod["Módulo: projects"]
            ProjInfra["ProjectController + MongoProjectRepository"]
            ProjApp["Get / Save / DeleteProjectUseCase"]
            ProjDom["IProjectRepositoryPort"]
            ProjInfra --> ProjApp --> ProjDom
        end

        subgraph DevMod["Módulo: devices"]
            DevInfra["DeviceController + BonjourAdapter + Esp32Gateway"]
            DevApp["Discover / Provision / DeployMeshUseCase"]
            DevDom["IDeviceRegistryRepositoryPort / IEsp32GatewayPort"]
            DevInfra --> DevApp --> DevDom
        end

        subgraph TelMod["Módulo: telemetry"]
            TelInfra["TelemetryController + UDP/MQTT/Modbus Daemons"]
            TelApp["Ingest / Query / ManageAdaptersUseCase"]
            TelDom["ITelemetryRepositoryPort / Decoders Puros"]
            TelInfra --> TelApp --> TelDom
        end

        subgraph DashMod["Módulo: dashboards"]
            DashInfra["DashboardController + MongoDashboardRepository"]
            DashApp["Get / Save / DeleteDashboardUseCase"]
            DashDom["IDashboardRepositoryPort"]
            DashInfra --> DashApp --> DashDom
        end
    end

    Main --> OpenApi
    Main --> AuthInfra
    Main --> ProjInfra
    Main --> DevInfra
    Main --> TelInfra
    Main --> DashInfra
```

### 3.2. Frontend `@4diac/web` (Feature-Sliced Design — FSD)

```mermaid
flowchart TD
    subgraph AppLayer["1. app/ (Roteamento, Layouts e Error Boundaries)"]
        Pages["page.tsx | login/page.tsx | mesh/[id]/page.tsx | dashboard/[id]/page.tsx"]
    end

    subgraph FeaturesLayer["2. features/ (Domínios Isolados com API Pública index.ts)"]
        FeatHub["workspace-hub"]
        FeatAuth["auth"]
        FeatMesh["mesh-editor"]
        FeatDev["device-discovery"]
        FeatScada["scada-dashboard"]
    end

    subgraph EntitiesLayer["3. entities/ (Modelos Visuais e Stores Globais)"]
        EntSession["session (useAuthStore)"]
        EntNotif["notification (useNotificationStore + NotificationOverlay)"]
        EntFB["function-block (FunctionBlockNode)"]
    end

    subgraph SharedLayer["4. shared/ (UI Pura e Cliente HTTP)"]
        SharedHttp["httpClient"]
        SharedTheme["ThemeProvider + ThemeToggle"]
    end

    Pages --> FeatHub
    Pages --> FeatAuth
    Pages --> FeatMesh
    Pages --> FeatDev
    Pages --> FeatScada

    FeatHub --> FeatMesh
    FeatHub --> FeatScada
    FeatMesh --> EntFB
    FeatMesh --> EntSession
    FeatMesh --> EntNotif
    FeatScada --> EntSession
    FeatScada --> EntNotif
    FeatAuth --> EntSession

    FeatAuth --> SharedHttp
    FeatMesh --> SharedHttp
    FeatDev --> SharedHttp
    FeatScada --> SharedHttp
```

---

## 4. Diagramas de Sequência dos Fluxos Principais

### 4.1. Compilação e Deploy de Malha Distribuída IEC 61499

Quando dois Function Blocks alocados em controladores ESP32 distintos são conectados no canvas, o compilador (`generateDistributedMesh`) particiona a malha por endereço IP e injeta pares de blocos de comunicação UDP (`EventPublisher`/`EventSubscriber` ou `DataPublisher`/`DataSubscriber`) de forma transparente:

```mermaid
sequenceDiagram
    autonumber
    actor Op as Operador
    participant UI as DeployHeader (@4diac/web)
    participant Comp as meshCompiler.ts
    participant API as DeviceController (@4diac/api)
    participant UC as DeployMeshUseCase
    participant GW as Esp32HttpGateway
    participant ESP1 as ESP32 #1 (192.168.1.101)
    participant ESP2 as ESP32 #2 (192.168.1.102)

    Op->>UI: Clica em "Transmitir Malha"
    UI->>Comp: generateDistributedMesh(nodes, edges)
    Note over Comp: Particiona blocos por targetIp e injeta<br/>PUB/SUB UDP para arestas inter-controladores
    Comp-->>UI: IDeployPayload[] (partições por IP)

    par Envio Paralelo para Controladores
        UI->>API: POST /api/deploy { ip: "192.168.1.101", payload }
        API->>UC: execute({ ip, payload })
        UC->>GW: deploy("192.168.1.101", payload)
        GW->>ESP1: POST http://192.168.1.101/deploy
        ESP1-->>GW: 200 OK { status: "ok" }
        GW-->>UI: 200 OK
    and
        UI->>API: POST /api/deploy { ip: "192.168.1.102", payload }
        API->>UC: execute({ ip, payload })
        UC->>GW: deploy("192.168.1.102", payload)
        GW->>ESP2: POST http://192.168.1.102/deploy
        ESP2-->>GW: 200 OK { status: "ok" }
        GW-->>UI: 200 OK
    end

    UI->>Op: Notificação ISA-101: "Malha Transmitida"
```

### 4.2. Ingestão Multi-Protocolo no Broker Dinâmico de Telemetria e Supervisão SCADA

```mermaid
sequenceDiagram
    autonumber
    participant ESP as Controlador ESP32
    participant Daemon as Adaptadores (UDP / MQTT / Modbus)
    participant UC as IngestTelemetryUseCase
    participant Repo as MongoTelemetryRepository
    participant DB as MongoDB / local_db.json
    participant SCADA as DashboardCanvas (@4diac/web)

    ESP->>Daemon: Pacote bruto (UDP Float32 / MQTT PUBLISH / Holding Reg)
    Note over Daemon: Decodifica protocolo e normaliza<br/>para IIngestTelemetryInput
    Daemon->>UC: execute({ address, value, protocol, sourceIp })
    UC->>Repo: findChannelByAddress(address)
    Repo->>DB: Consulta flag persistHistory
    DB-->>UC: Config atual do canal
    UC->>Repo: upsertChannel(updatedChannel)
    Repo->>DB: Atualiza telemetry_channels

    opt Se persistHistory === true ou forcePersist === true
        UC->>Repo: insertHistoryPoint(point)
        Repo->>DB: Insere amostra em telemetry_history
    end

    loop Polling de Tempo Real (1.5s)
        SCADA->>Repo: GET /api/telemetry
        Repo-->>SCADA: Estado consolidado dos canais (channels)
        SCADA->>SCADA: Atualiza Gauges, Cards, LEDs e Curvas
    end
```
