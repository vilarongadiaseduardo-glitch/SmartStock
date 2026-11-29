# SmartStock

Plataforma completa de **gestão de estoque** com interface web, API REST, PostgreSQL, **agente de Inteligência Artificial** e **automação de processos com n8n**.

Projeto Integrador — Programa de Estágio de Férias (Desenvolvimento de Software).

![Dashboard](docs/capturas/dashboard.png)

---

## 1. Visão geral

O SmartStock permite cadastrar produtos, registrar entradas e saídas, acompanhar alertas de reposição e conversar com o estoque em **linguagem natural**. O agente interpreta o comando, consulta ou altera o banco de dados através da API REST e devolve a resposta ao usuário.

Fluxo completo da solução:

```text
Usuário → Front-end / Webhook n8n → Agente de IA → n8n → API REST → PostgreSQL → Resposta
```

## 2. Funcionalidades

### Gestão de estoque

- Cadastro, edição, consulta e exclusão de produtos (nome, SKU, categoria, localização, quantidade, estoque mínimo e preço).
- Registro de **entradas** e **saídas** com histórico completo (motivo, origem, data).
- Cálculo automático de status: `disponivel`, `critico` e `sem_estoque`.
- Alerta automático de reposição com quantidade sugerida.
- Relatório consolidado: totais, valor em estoque, resumo por categoria, produtos críticos e movimentações dos últimos 30 dias.
- Dashboard com KPIs, gráfico por categoria, fluxo de 30 dias, alertas e últimas movimentações.
- Exportação de relatório em CSV e impressão em PDF.

### Agente de Inteligência Artificial

Todas as funcionalidades obrigatórias estão implementadas:

| Funcionalidade | Ferramenta do agente | Endpoint usado |
|---|---|---|
| Consultar produtos cadastrados | `consultar_produtos` | `GET /api/products` |
| Pesquisar produto específico | `pesquisar_produto` | `GET /api/products/search?q=` |
| Consultar quantidade em estoque | `consultar_estoque` | `GET /api/products/search?q=` |
| Registrar entrada | `registrar_entrada` | `POST /api/movements` |
| Registrar saída | `registrar_saida` | `POST /api/movements` |
| Atualizar produto | `atualizar_produto` | `PUT /api/products/:id` |
| Gerar relatório básico | `gerar_relatorio` | `GET /api/report` |
| Produtos abaixo do mínimo | `consultar_alertas` | `GET /api/alerts` |
| Alertas de reposição | `consultar_alertas` | `GET /api/alerts` |
| Perguntas em linguagem natural | Agente completo | `POST /api/agent/chat` |

O agente funciona em **dois modos**:

1. **Modelo de IA (OpenAI)** — quando `OPENAI_API_KEY` está definida. Usa *function calling*: o modelo escolhe a ferramenta, a API executa e o resultado volta para a resposta final.
2. **Motor de regras local** — fallback automático quando não há chave de API (ou em caso de falha do provedor). Interpreta os mesmos comandos sem depender de serviço externo, garantindo que a demonstração nunca quebre.

Exemplos de comandos:

```text
listar produtos
pesquisar Notebook Dell
quantas unidades do Mouse Logitech tem em estoque?
registre entrada de 10 unidades do SSD Kingston
registre saída de 2 unidades do Cabo HDMI
atualize o preço do Teclado Mecânico para 299
defina o mínimo do cabo HDMI como 25
quais produtos estão abaixo do estoque mínimo?
gere um relatório do estoque
histórico de movimentações
```

## 3. Telas da plataforma

| Tela | Descrição |
|---|---|
| **Dashboard** | KPIs, estoque por categoria, fluxo de 30 dias, alertas e últimas movimentações. |
| **Produtos** | Tabela com busca, filtros por status e categoria, criação, edição e exclusão. |
| **Movimentações** | Formulário de entrada/saída com saldo em tempo real e histórico filtrável. |
| **Agente de IA** | Chat em linguagem natural, sugestões de comandos, fluxo do agente e ferramentas ativas. |
| **Alertas** | Cards de reposição com saldo, mínimo e quantidade sugerida + botão de reposição rápida. |
| **Relatórios** | Resumo consolidado, resumo por categoria, produtos críticos, exportação CSV e PDF. |
| **Configurações** | Status dos serviços (API, banco, IA, n8n), download do workflow e variáveis de ambiente. |

## 4. Arquitetura

```text
┌──────────────┐     ┌──────────────┐     ┌──────────────┐
│  Front-end   │     │     n8n      │     │  Agente IA   │
│  HTML/CSS/JS │────▶│  Webhook +   │────▶│ OpenAI /     │
│  (SPA)       │     │  AI Agent    │     │ regras locais│
└──────┬───────┘     └──────┬───────┘     └──────┬───────┘
       │                    │ HTTP Tools         │
       │                    ▼                    ▼
       │             ┌──────────────────────────────┐
       └────────────▶│      API REST (Express)      │
                     │  /api/products /movements    │
                     │  /api/alerts /report /agent  │
                     └──────────────┬───────────────┘
                                    ▼
                          ┌──────────────────┐
                          │   PostgreSQL     │
                          │ products         │
                          │ stock_movements  │
                          └──────────────────┘
```

Detalhes em [`docs/arquitetura.md`](docs/arquitetura.md).

### Estrutura do repositório

```text
SmartStock/
├── backend/
│   ├── server.js          # rotas Express, tratamento de erros, proxy n8n
│   ├── store.js           # regras de negócio + PostgreSQL/memória
│   ├── agent.js           # agente de IA (OpenAI + motor de regras)
│   ├── db.js              # pool PostgreSQL e tratamento de erros do banco
│   └── server.test.js     # 21 testes automatizados
├── frontend/
│   ├── index.html         # 7 telas (SPA)
│   ├── style.css          # design system
│   └── app.js             # consumo da API e interações
├── database/
│   ├── migrations/        # 001 tabelas, 002 metadados + view
│   └── seeds/             # dados iniciais
├── automacao/workflows/
│   └── smartstock-agent.json   # workflow n8n exportado
├── docs/                  # arquitetura, capturas, slides
├── docker-compose.yml
└── README.md
```

## 5. Tecnologias

- **Front-end:** HTML5, CSS3 e JavaScript puro (sem framework).
- **Back-end:** Node.js 20+ e Express.
- **Banco de dados:** PostgreSQL 16 (com modo memória para testes).
- **IA:** OpenAI Chat Completions + function calling (modelo configurável, padrão `gpt-4o-mini`).
- **Automação:** n8n (AI Agent, memória de conversa e ferramenta que consome a API REST).
- **Infraestrutura:** Docker Compose.
- **Testes:** `node:test` + `node:assert`.

## 6. Como executar

### 6.1 Pre-requisitos

Escolha uma das duas formas abaixo.

**Opção com Docker (recomendado):**

- Git
- Docker Desktop (Windows/macOS) ou Docker Engine + Docker Compose (Linux)

**Opção sem Docker:**

- Git
- Node.js 20 ou superior
- npm (instalado junto com o Node.js)
- PostgreSQL 16 opcional, caso não queira usar o armazenamento em memória

Para confirmar as instalações:

```bash
git --version
docker --version
docker compose version
node --version
npm --version
```

### 6.2 Clonar o projeto

```bash
git clone https://github.com/vilarongadiaseduardo-glitch/SmartStock.git
cd SmartStock
```

No GitHub, o endereço pode ser obtido pelo botão **Code → HTTPS**.

### 6.3 Configurar variáveis de ambiente

Esta configuração é opcional para executar o projeto básico.

**Windows PowerShell:**

```powershell
Copy-Item .env.example .env
```

**Linux/macOS:**

```bash
cp .env.example .env
```

Abra o arquivo `.env` e retire os `#` das opções que quiser usar:

- `DATABASE_URL`: conexão PostgreSQL ao executar fora do Docker
- `OPENAI_API_KEY`: habilita o modelo de IA
- `OPENAI_MODEL`: modelo usado; o padrão é `gpt-4o-mini`
- `OPENAI_BASE_URL`: URL de provedores compatíveis com a API OpenAI
- `N8N_WEBHOOK_URL`: endereço do webhook do n8n
- `PORT`: porta da aplicação

Nunca envie arquivos `.env` ou chaves reais para o GitHub. O arquivo já está incluído em `.gitignore`.

### 6.4 Com Docker (recomendado)

```bash
docker compose up --build
```

Na primeira execução, aguarde a inicialização do PostgreSQL e das migrações. Depois, acesse:

| Serviço | URL |
|---|---|
| SmartStock | http://localhost:3000 |
| n8n | http://localhost:5678 |
| PostgreSQL | `localhost:5432` (banco `smartstock`) |

O banco é criado pelas migrações em `database/migrations/` e populado por `database/seeds/`.

Comandos úteis:

```bash
# iniciar em segundo plano
docker compose up -d --build

# acompanhar os logs
docker compose logs -f

# encerrar os serviços
docker compose down

# encerrar e apagar os dados persistidos do banco/n8n
docker compose down -v
```

### 6.5 Sem Docker

```bash
npm install
npm start
```

Acesse http://localhost:3000. Sem `DATABASE_URL`, a aplicação usa armazenamento em memória (com dados de demonstração), ideal para testar rapidamente.

Modo desenvolvimento com reinicialização automática:

```bash
npm run dev
```

Com PostgreSQL:

```bash
# Windows PowerShell
$env:DATABASE_URL="postgres://smartstock:smartstock@localhost:5432/smartstock"
npm start
```

```bash
# Linux/macOS
DATABASE_URL=postgres://smartstock:smartstock@localhost:5432/smartstock npm start
```

Para criar o banco local, inicie um PostgreSQL chamado `smartstock` com usuário e senha `smartstock`, execute os arquivos de `database/migrations/` na ordem e depois o arquivo `database/seeds/001_seed_products.sql`.

### 6.6 Variáveis de ambiente

| Variável | Padrão | Descrição |
|---|---|---|
| `PORT` | `3000` | Porta da API |
| `DATABASE_URL` | — | String de conexão PostgreSQL. Sem ela, usa memória |
| `OPENAI_API_KEY` | — | Chave do modelo de IA. Sem ela, usa o motor de regras |
| `OPENAI_MODEL` | `gpt-4o-mini` | Modelo utilizado pelo agente |
| `OPENAI_BASE_URL` | `https://api.openai.com/v1` | Permite usar provedores compatíveis |
| `N8N_WEBHOOK_URL` | — | URL do webhook do n8n (habilita `/api/agent/webhook`) |

Copie `.env.example` para `.env` e preencha o que for usar.

## 7. API REST

Documentação OpenAPI: `http://localhost:3000/api/swagger.json`

| Método | Rota | Finalidade |
|---|---|---|
| GET | `/api/health` | Estado da API, banco, IA e n8n |
| GET | `/api/products` | Lista produtos (`?search=`, `?status=`, `?category=`) |
| GET | `/api/products/search` | Pesquisa por nome/SKU (`?q=`) |
| GET | `/api/products/:id` | Consulta um produto |
| POST | `/api/products` | Cadastra produto |
| PUT | `/api/products/:id` | Atualiza produto |
| DELETE | `/api/products/:id` | Remove produto e movimentações |
| GET | `/api/movements` | Histórico (`?product_id=`, `?type=`, `?limit=`) |
| POST | `/api/movements` | Registra entrada/saída |
| GET | `/api/low-stock` | Produtos abaixo do mínimo |
| GET | `/api/alerts` | Alertas com reposição sugerida |
| GET | `/api/report` | Relatório consolidado |
| GET | `/api/dashboard` | Dados agregados do dashboard |
| POST | `/api/agent/chat` | Comando em linguagem natural |
| GET | `/api/agent/status` | Provedor de IA, ferramentas e último trace |
| POST | `/api/agent/webhook` | Proxy para o webhook do n8n |
| POST | `/api/agent/model` | Executa o agente via n8n (`via: "n8n"`) ou local |

Exemplo de movimentação:

```bash
curl -X POST http://localhost:3000/api/movements \
  -H "Content-Type: application/json" \
  -d "{\"product_id\":1,\"type\":\"entrada\",\"quantity\":10,\"reason\":\"Compra\"}"
```

## 8. Integração com n8n

O workflow exportado está em [`automacao/workflows/smartstock-agent.json`](automacao/workflows/smartstock-agent.json) e também pode ser baixado pela tela **Configurações**.

### Passo a passo

1. Suba os serviços: `docker compose up --build`.
2. Acesse http://localhost:5678 e crie a conta local.
3. **Workflows → Import from File** e selecione `smartstock-agent.json`.
4. No nó **OpenAI Chat Model**, crie a credencial com sua chave da OpenAI.
5. Confira a variável `SMARTSTOCK_API_URL` (no Docker já aponta para `http://backend:3000`).
6. **Ative** o workflow (toggle no topo).
7. Teste o webhook:

```bash
curl -X POST http://localhost:5678/webhook/smartstock/chat \
  -H "Content-Type: application/json" \
  -d "{\"message\":\"quais produtos estão abaixo do mínimo?\",\"sessionId\":\"demo\"}"
```

8. Opcional: defina `N8N_WEBHOOK_URL=http://localhost:5678/webhook/smartstock/chat` no backend e use o botão **Testar integração** em Configurações.

### Estrutura do workflow

```text
Webhook do SmartStock
   └── Validar Entrada (Code)
         └── Mensagem Valida? (IF)
               ├── true  → Agente de IA SmartStock
               │             ├── OpenAI Chat Model (ai_languageModel)
               │             ├── Memoria da Conversa (ai_memory), por sessionId
               │             └── Ferramenta SmartStock (ai_tool, Code)
               │                    consultar_produtos · pesquisar_produto · consultar_estoque
               │                    registrar_entrada · registrar_saida · atualizar_produto
               │                    consultar_alertas · gerar_relatorio
               │             └── Formatar Resposta (Code) → Responder ao Usuario
               └── false → Resposta de Erro (Set) → Responder Erro (400)
```

A ferramenta é um único nó Code que chama a API REST com `fetch` (`GET /api/products`, `GET /api/products/search`, `POST /api/movements`, `PUT /api/products/:id`, `GET /api/alerts`, `GET /api/report`). Assim a regra de negócio (validação de saldo, SKU, produto) continua apenas na API, e o `POST` sempre envia o corpo com `product`, `quantity` e `source: "n8n"`.

O prompt do agente (engenharia de prompt) está no nó **Agente de IA SmartStock**: define o papel, as regras de uso das ferramentas, o formato de valores em reais e o tratamento de erros.

## 9. Tratamento de erros

- JSON inválido → `400` com mensagem clara.
- Campos obrigatórios ausentes → `400`.
- SKU duplicado → `409`.
- Produto inexistente → `404`.
- Saída maior que o saldo → `400` com o saldo disponível na mensagem.
- Erros de banco mapeados por código SQL (`23505`, `23503`, `23514`).
- Falha da IA → fallback automático para o motor de regras.
- Falha/timeout do n8n → `502`/`504` e fallback local.
- Workflow n8n valida payload vazio e responde `400`.

## 10. Testes

```bash
npm run test
```

Cobertura: health, listagem/filtros, busca, CRUD completo, validações, movimentações (entrada, saída, saldo insuficiente, produto por nome), alertas, relatório, dashboard, agente (10 comandos diferentes), webhook n8n, rotas inexistentes, JSON inválido e OpenAPI.

## 11. Entregáveis

- [x] Repositório GitHub com a versão final.
- [x] Workflow n8n exportado (`automacao/workflows/smartstock-agent.json`).
- [x] README atualizado.
- [x] Capturas de tela das telas e do fluxo (`docs/capturas/`).
- [x] Documentação da arquitetura (`docs/arquitetura.md`).
- [x] Roteiro de apresentação e vídeo (`docs/slides-apresentacao.md`).
- [x] Testes automatizados.

## 12. Publicação no GitHub

```bash
git add .
git commit -m "feat: agente de IA, automacao n8n e interface completa do SmartStock"
git push origin main
```
