# SmartStock

SmartStock é um protótipo funcional de gestão de estoque com API REST, interface web, PostgreSQL, assistente de linguagem natural e integração preparada para n8n.

## Funcionalidades

- Cadastro e consulta de produtos.
- Entrada e saída de estoque.
- Quantidade disponível e estoque mínimo.
- Produtos que precisam de reposição.
- Relatório básico de estoque.
- Chat de comandos em linguagem natural.
- API REST documentada no formato Swagger/OpenAPI.
- Workflow n8n exportado.

## Arquitetura

```text
Usuário / Front-end
        |
        v
n8n Webhook + Agente de IA
        |
        v
API REST SmartStock
        |
        v
PostgreSQL
```

O front-end pode conversar diretamente com a API. O n8n recebe mensagens no webhook, envia a solicitação ao agente de IA e usa a API para consultar ou alterar os dados.

## Tecnologias

- HTML, CSS e JavaScript.
- Node.js e Express.
- PostgreSQL.
- n8n.
- Docker Compose.

## Executar sem Docker

```bash
npm install
npm start
```

A aplicação abre em `http://localhost:3000`. Sem `DATABASE_URL`, usa armazenamento em memória para permitir testes rápidos. Com PostgreSQL:

```bash
DATABASE_URL=postgres://usuario:senha@localhost:5432/smartstock npm start
```

## Executar com Docker

```bash
docker compose up --build
```

- SmartStock: `http://localhost:3000`
- n8n: `http://localhost:5678`
- PostgreSQL: porta `5432`

O banco é criado pelas migrações em `database/migrations/`; os dados iniciais estão em `database/seeds/`.

## API

Swagger: `http://localhost:3000/api/swagger.json`

Principais endpoints:

| Método | Rota | Finalidade |
|---|---|---|
| GET | `/api/health` | Estado da API e banco |
| GET | `/api/products` | Lista produtos |
| GET | `/api/products/:id` | Consulta produto |
| POST | `/api/products` | Cadastra produto |
| PUT | `/api/products/:id` | Atualiza produto |
| POST | `/api/movements` | Entrada ou saída |
| GET | `/api/low-stock` | Produtos abaixo do mínimo |
| GET | `/api/report` | Relatório básico |
| POST | `/api/agent/chat` | Comando em linguagem natural |

Exemplos de comandos:

- `listar produtos`
- `pesquisar Notebook Dell`
- `quantidade do Mouse Logitech`
- `entrada de 5 unidades do Notebook Dell`
- `saida de 2 unidades do Mouse Logitech`
- `estoque baixo`
- `gerar relatório`

## n8n

1. Inicie os serviços com Docker.
2. Acesse `http://localhost:5678`.
3. Importe `automacao/workflows/smartstock-agent.json`.
4. Configure a credencial do modelo de IA no nó OpenAI.
5. Ative o workflow.

Webhook: `POST http://localhost:5678/webhook/smartstock/chat`

Corpo:

```json
{"message":"qual produto está abaixo do mínimo?"}
```

## Testes

```bash
npm test
```

## Estrutura

```text
SmartStock/
├── backend/
├── frontend/
├── database/
│   ├── migrations/
│   └── seeds/
├── automacao/workflows/
├── docs/
├── docker-compose.yml
└── README.md
```
