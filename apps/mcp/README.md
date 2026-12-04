# `@4diac/mcp` — Servidor MCP para Malhas IEC 61499

Servidor **Model Context Protocol (MCP)** via transporte `stdio` que permite que agentes de IA (Antigravity, Claude Desktop, Cursor, VS Code, Claude Code) projetem, validem e editem malhas de controle distribuído **IEC 61499** no **4diac Web IDE**, com **atualização ao vivo (SSE)** no editor visual do navegador.

---

## 1. Pré-requisitos

1. Instale as dependências na raiz do monorepo:
   ```bash
   npm install
   ```
2. Mantenha o ambiente da IDE em execução (`npm run dev` na raiz do monorepo, ou ao menos `@4diac/api` na porta `3333`).
3. Tenha um usuário operador cadastrado na IDE (criado na tela `/login` ou via `POST /api/auth`).

---

## 2. Variáveis de Ambiente

| Variável | Obrigatória | Padrão | Descrição |
| :--- | :--- | :--- | :--- |
| `FOURDIAC_API_URL` | Não | `http://127.0.0.1:3333` | URL base do `@4diac/api`. |
| `FOURDIAC_WEB_URL` | Não | `http://localhost:3000` | URL base do `@4diac/web` (para gerar links do editor). |
| `FOURDIAC_USERNAME` | Opcional* | — | Usuário operador para login automático na sessão MCP. |
| `FOURDIAC_PASSWORD` | Opcional* | — | Senha do operador para login automático na sessão MCP. |

> \* Caso `FOURDIAC_USERNAME` / `FOURDIAC_PASSWORD` não sejam informadas na configuração, você pode autenticar durante o chat chamando a tool `authenticate`.

---

## 3. Configuração em Clientes MCP

Substitua `<CAMINHO_ABSOLUTO_DO_REPO>` pelo caminho real da pasta `4diac-web-ide` na sua máquina (ex.: `C:/caminho/para/4diac-web-ide` no Windows).

### Antigravity (`mcp_config.json`)

```json
{
  "mcpServers": {
    "4diac-web-ide": {
      "command": "node",
      "args": [
        "<CAMINHO_ABSOLUTO_DO_REPO>/apps/mcp/bin/4diac-mcp.mjs"
      ],
      "env": {
        "FOURDIAC_API_URL": "http://127.0.0.1:3333",
        "FOURDIAC_WEB_URL": "http://localhost:3000",
        "FOURDIAC_USERNAME": "seu_usuario",
        "FOURDIAC_PASSWORD": "sua_senha"
      }
    }
  }
}
```

### Claude Desktop (`claude_desktop_config.json`)

```json
{
  "mcpServers": {
    "4diac-web-ide": {
      "command": "node",
      "args": [
        "<CAMINHO_ABSOLUTO_DO_REPO>/apps/mcp/bin/4diac-mcp.mjs"
      ],
      "env": {
        "FOURDIAC_API_URL": "http://127.0.0.1:3333",
        "FOURDIAC_WEB_URL": "http://localhost:3000",
        "FOURDIAC_USERNAME": "seu_usuario",
        "FOURDIAC_PASSWORD": "sua_senha"
      }
    }
  }
}
```

### Cursor (`.cursor/mcp.json`)

```json
{
  "mcpServers": {
    "4diac-web-ide": {
      "command": "node",
      "args": [
        "<CAMINHO_ABSOLUTO_DO_REPO>/apps/mcp/bin/4diac-mcp.mjs"
      ],
      "env": {
        "FOURDIAC_API_URL": "http://127.0.0.1:3333",
        "FOURDIAC_WEB_URL": "http://localhost:3000",
        "FOURDIAC_USERNAME": "seu_usuario",
        "FOURDIAC_PASSWORD": "sua_senha"
      }
    }
  }
}
```

### VS Code (`.vscode/mcp.json`)

```json
{
  "servers": {
    "4diac-web-ide": {
      "type": "stdio",
      "command": "node",
      "args": [
        "${workspaceFolder}/apps/mcp/bin/4diac-mcp.mjs"
      ],
      "env": {
        "FOURDIAC_API_URL": "http://127.0.0.1:3333",
        "FOURDIAC_WEB_URL": "http://localhost:3000",
        "FOURDIAC_USERNAME": "seu_usuario",
        "FOURDIAC_PASSWORD": "sua_senha"
      }
    }
  }
}
```

### Claude Code (CLI)

```bash
claude mcp add 4diac-web-ide \
  -e FOURDIAC_API_URL=http://127.0.0.1:3333 \
  -e FOURDIAC_WEB_URL=http://localhost:3000 \
  -e FOURDIAC_USERNAME=seu_usuario \
  -e FOURDIAC_PASSWORD=sua_senha \
  -- node "<CAMINHO_ABSOLUTO_DO_REPO>/apps/mcp/bin/4diac-mcp.mjs"
```

---

## 4. Como Usar com Atualização ao Vivo

1. Inicie a IDE com `npm run dev`.
2. Abra qualquer malha no navegador (`http://localhost:3000/mesh/<projectId>`) e confirme no cabeçalho o indicador verde **`Live`**.
3. No chat do seu cliente MCP, peça para a IA criar ou alterar a malha (ex.: *"Crie uma malha com ECycle de 500 ms lendo AnalogInput e controlando um PwmOutput no pino 18 via Sandbox Lua com ganho proporcional"*).
4. Assim que a IA chamar `build_mesh`, `add_block`, `connect_blocks` ou `auto_layout_project`, o canvas React Flow será atualizado automaticamente em tempo real via SSE (`/api/projects/events`).

---

## 5. Capacidades Expostas

- **Tools (17):** `authenticate`, `list_block_catalog`, `list_devices`, `list_projects`, `get_project`, `create_project`, `build_mesh`, `add_block`, `update_block`, `remove_node`, `connect_blocks`, `disconnect_blocks`, `add_note`, `upsert_variable_table`, `auto_layout_project`, `validate_project`, `delete_project`.
- **Resources (2):** `4diac://catalog/blocks`, `4diac://guide/iec61499-modeling`.
- **Prompt (1):** `design_iec61499_mesh`.
