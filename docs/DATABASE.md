# Auditoria e Arquitetura de Banco de Dados (`4diac_web_ide`)

Este documento apresenta o mapeamento completo das coleções do **MongoDB 7** (e do adaptador espelhado de contingência `local_db.json`), o Diagrama Entidade-Relacionamento (ER), a matriz de índices, a análise de integridade referencial e as garantias contra **NoSQL Injection**.

---

## 1. Diagrama Entidade-Relacionamento (Mermaid ER)

```mermaid
erDiagram
    USERS ||--o{ PROJECTS : "possui (1:N via userId)"
    USERS ||--o{ DASHBOARDS : "possui (1:N via userId)"
    TELEMETRY_CHANNELS ||--o{ TELEMETRY_HISTORY : "registra serie temporal (1:N via address)"
    DEVICES ||--o{ PROJECTS : "executa nos alocados (1:N logico via deviceId/mac)"

    USERS {
        ObjectId _id PK "Identificador interno MongoDB"
        string username UK "Login unico do operador (^[a-zA-Z0-9_.-]{2,64}$)"
        string passwordHash "Hash PHC ($scrypt$n=16384,r=8,p=1$<salt>$<hash>)"
        string salt "Salt criptografico de 128 bits (hex)"
        string createdAt "Timestamp ISO-8601 de criacao"
    }

    PROJECTS {
        ObjectId _id PK "Identificador interno MongoDB"
        string id UK "UUID / Slug unico da malha IEC 61499"
        string userId FK "Referencia logica a USERS.username (BOLA enforced)"
        string name "Nome descritivo da malha de controle"
        object flowData "Grafo React Flow { nodes: [], edges: [] }"
        string updatedAt "Timestamp ISO-8601 da ultima gravacao"
    }

    DASHBOARDS {
        ObjectId _id PK "Identificador interno MongoDB"
        string id UK "UUID / Slug unico do painel SCADA"
        string userId FK "Referencia logica a USERS.username (BOLA enforced)"
        string name "Titulo do painel supervisorio"
        array widgets "Lista de instrumentos IHM (IDashboardWidget[])"
        string updatedAt "Timestamp ISO-8601 da ultima gravacao"
    }

    DEVICES {
        ObjectId _id PK "Identificador interno MongoDB"
        string mac UK "Endereco fisico MAC do ESP32 (XX:XX:XX:XX:XX:XX)"
        string name "Hostname sequencial provisionado (ex: ESP32S3-0001)"
        string board "Modelo de hardware reportado via TXT mDNS"
        string firstSeen "Timestamp ISO-8601 da primeira descoberta"
    }

    TELEMETRY_CHANNELS {
        ObjectId _id PK "Identificador interno MongoDB"
        string address UK "Topico MQTT, URI UDP, registrador Modbus ou tag interna"
        any lastValue "Ultimo valor amostrado (number, boolean, string, json)"
        string dataType "Tipo inferido (number | boolean | string | json)"
        string protocol "Protocolo de origem (udp | mqtt | http | modbus | internal)"
        string sourceIp "IP de origem do controlador industrial"
        boolean persistHistory "Flag que habilita gravacao em TELEMETRY_HISTORY"
        string updatedAt "Timestamp ISO-8601 da ultima amostra"
    }

    TELEMETRY_HISTORY {
        ObjectId _id PK "Identificador interno MongoDB"
        string address FK "Referencia a TELEMETRY_CHANNELS.address"
        any value "Valor amostrado no instante"
        string protocol "Protocolo de origem da amostra"
        string sourceIp "IP do controlador emissor"
        string timestamp "Timestamp ISO-8601 da amostra"
    }
```

---

## 2. Mapeamento de Coleções, Índices e Relacionamentos

| Coleção | Chave Natural (`UK`) | Chave Estrangeira Lógica (`FK`) | Índices Provisionados (`ensureIndexes`) | Papel no Domínio |
| :--- | :--- | :--- | :--- | :--- |
| `users` | `username` | — | `uk_users_username`: `{ username: 1 }` (**UNIQUE**) | Credenciais de operadores com derivação KDF (`$scrypt$n=16384,r=8,p=1$`). |
| `projects` | `id` | `userId` $\rightarrow$ `users.username` | `uk_projects_id`: `{ id: 1 }` (**UNIQUE**)<br>`idx_projects_user_updated`: `{ userId: 1, updatedAt: -1 }` | Topologias de blocos funcionais IEC 61499 e códigos Lua embarcados. |
| `dashboards` | `id` | `userId` $\rightarrow$ `users.username` | `uk_dashboards_id`: `{ id: 1 }` (**UNIQUE**)<br>`idx_dashboards_user_updated`: `{ userId: 1, updatedAt: -1 }` | Painéis supervisórios SCADA e configuração de widgets IHM. |
| `devices` | `mac` | — | `uk_devices_mac`: `{ mac: 1 }` (**UNIQUE**) | Registro de identidade de controladores descobertos via mDNS. |
| `telemetry_channels` | `address` | — | `uk_telemetry_channels_address`: `{ address: 1 }` (**UNIQUE**) | Estado atual (*Last Known Value*) de cada canal do Broker Dinâmico. |
| `telemetry_history` | `_id` | `address` $\rightarrow$ `telemetry_channels.address` | `idx_telemetry_history_addr_ts`: `{ address: 1, timestamp: -1 }` | Série temporal histórica dos canais com `persistHistory = true`. |

---

## 3. Diagnóstico de Integridade, Índices e Migrations

### 3.1. Falhas Identificadas na Auditoria e Correções Aplicadas
1. **Unicidade no Modo de Contingência (`local_db.json`):**
   - **Diagnóstico:** Enquanto o MongoDB aplicava índices `unique: true` via `ensureIndexes()`, o adaptador local `fallbackDb` (`local_db.json`) permitia `insertOne` sem verificar duplicidade da chave natural (`username`, `id`, `mac`, `address`).
   - **Correção:** Implementado o mapa `COLLECTION_UNIQUE_KEYS` em [`mongodb.ts`](../apps/api/src/shared/database/mongodb.ts), garantindo que inserções duplicadas lancem `ConflictError (HTTP 409)` tanto no MongoDB quanto no `local_db.json`.
2. **Integridade Referencial e Isolamento Multi-Tenant (`userId`):**
   - **Diagnóstico:** Como o MongoDB não impõe *Foreign Keys* relacionais nativas, as operações de leitura (`findById`), atualização (`save`) e exclusão (`deleteById`) em `projects` e `dashboards` podiam ser executadas sem validar se o `userId` proprietário correspondia ao operador autenticado na sessão (vulnerabilidade de **BOLA / IDOR**).
   - **Correção:** Todas as operações em [`project.use-cases.ts`](../apps/api/src/modules/projects/application/project.use-cases.ts) e [`dashboard.use-cases.ts`](../apps/api/src/modules/dashboards/application/dashboard.use-cases.ts) agora cruzam obrigatoriamente o `userId` do documento com o `authenticatedUser` extraído do Cookie `HttpOnly` assinado (`assertResourceOwnership`).
3. **Provisionamento Idempotente de Índices (Bootstrap Migration):**
   - A função `ensureIndexes(db)` em [`mongodb.ts`](../apps/api/src/shared/database/mongodb.ts) atua como migration declarativa idempotente na inicialização da conexão com o container `4diac-mongodb`.

---

## 4. Prevenção contra NoSQL Injection e Parametrização

Todas as consultas ao banco de dados seguem três camadas de defesa em profundidade:
1. **Validação Estrita de Schema (Zod v4):** Todos os payloads de entrada (`AuthRequestSchema`, `SaveProjectRequestSchema`, `SaveDashboardRequestSchema`, `IngestTelemetryInputSchema`) são validados antes de atingir os casos de uso.
2. **Asserção Escalar Primitiva (`assertSafeScalarString`):** Antes de montar filtros `{ username }`, `{ id }`, `{ userId }` ou `{ address }`, o helper em [`security.ts`](../apps/api/src/shared/security/security.ts) garante que o valor seja estritamente uma `string` primitiva não-vazia, sem caracteres nulos (`\0`) e sem prefixo `$` (impedindo payloads como `{"username": {"$ne": null}}`).
3. **Sanitização Estrutural de Filtros (`sanitizeMongoFilter`):** Remove qualquer chave iniciada por `$` ou propriedades de *Prototype Pollution* (`__proto__`, `constructor`, `prototype`) antes da execução de queries.
