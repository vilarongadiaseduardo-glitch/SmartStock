# Arquitetura do SmartStock

## 1. Visão geral

O SmartStock é uma aplicação em camadas que integra interface web, API REST, banco PostgreSQL, agente de Inteligência Artificial e automação com n8n. A API é o único ponto que acessa o banco — todos os demais componentes (front-end, agente, n8n) comunicam-se exclusivamente por HTTP.

```text
Usuário
  │  (comando em linguagem natural ou ação na interface)
  ▼
Front-end (HTML/CSS/JS)  ──────────────┐
  │                                     │
  ▼                                     │
n8n (Webhook + AI Agent + Tools)        │
  │                                     │
  ▼                                     ▼
API REST (Express) ───────────────▶ Regras de negócio (store.js)
  │                                     │
  ▼                                     ▼
Agente de IA (agent.js) ───────▶ PostgreSQL (products, stock_movements)
  │
  ▼
Resposta ao usuário
```

## 2. Componentes

| Componente | Responsabilidade | Arquivo |
|---|---|---|
| Front-end | 7 telas (SPA), consumo da API, feedback ao usuário | `frontend/index.html`, `style.css`, `app.js` |
| API REST | Rotas, validação de entrada, tratamento de erros | `backend/server.js` |
| Regras de negócio | Produtos, movimentações, alertas, relatórios | `backend/store.js` |
| Acesso ao banco | Pool PostgreSQL, tradução de erros SQL | `backend/db.js` |
| Agente de IA | Interpretação em linguagem natural + ferramentas | `backend/agent.js` |
| Automação | Webhook, AI Agent, memória e HTTP Tools | `automacao/workflows/smartstock-agent.json` |
| Banco | Tabelas, índices e view de status | `database/migrations/` |

## 3. Modelo de dados

```text
products
├── id            SERIAL PK
├── name          VARCHAR(120) NOT NULL
├── sku           VARCHAR(40) UNIQUE NOT NULL
├── category      VARCHAR(60)
├── location      VARCHAR(60)
├── quantity      INTEGER >= 0
├── min_quantity  INTEGER >= 0
├── price         NUMERIC(12,2)
└── created_at    TIMESTAMP

stock_movements
├── id          SERIAL PK
├── product_id  INTEGER FK → products(id)
├── type        VARCHAR(10) CHECK ('entrada','saida')
├── quantity    INTEGER > 0
├── reason      VARCHAR(180)
├── source      VARCHAR(20)   -- interface | agente | n8n | sistema
└── created_at  TIMESTAMP
```

A view `vw_stock_status` calcula `stock_value`, `balance_to_minimum` e `status` (`disponivel`, `critico`, `sem_estoque`) diretamente no banco, servindo de apoio para relatórios e consultas do agente.

## 4. Fluxo do agente de IA

1. O usuário envia uma mensagem no chat (ou via webhook do n8n).
2. O agente recebe o texto e decide entre:
   - **modo IA** (com `OPENAI_API_KEY`): o modelo recebe o contexto do estoque e as definições das ferramentas; escolhe quais chamar (function calling), a API executa e o resultado volta ao modelo para compor a resposta;
   - **modo regras** (fallback): regex + resolução de produto por similaridade de palavras executam as mesmas ferramentas.
3. Toda operação passa pela API REST, que valida as regras de negócio (saldo, quantidade, SKU, produto existente).
4. A resposta é devolvida em JSON com `reply`, `data`, `tool_calls` e `source`.

### Ferramentas expostas

| Ferramenta | Uso |
|---|---|
| `consultar_produtos` | listar inventário |
| `pesquisar_produto` | buscar por nome/SKU |
| `consultar_estoque` | saldo de um produto |
| `registrar_entrada` | entrada de estoque |
| `registrar_saida` | saída de estoque |
| `atualizar_produto` | preço, mínimo, nome, categoria, local |
| `consultar_alertas` | produtos abaixo do mínimo |
| `gerar_relatorio` | totais, valores, categorias, críticos |
| `historico_movimentacoes` | últimas movimentações |

## 5. Integração n8n

- **Trigger:** Webhook `POST /webhook/smartstock/chat` (`{ message, sessionId }`).
- **Validação:** nó Code valida o payload; nó IF separa sucesso de erro.
- **Agente:** AI Agent com memória por `sessionId` (10 interações) e uma ferramenta (`Ferramenta SmartStock`) que executa as operações na API REST.
- **Resposta:** nó Code padroniza `{ reply, source, timestamp }` e o Respond to Webhook devolve ao chamador.
- **Backend opcional:** `N8N_WEBHOOK_URL` habilita `/api/agent/webhook` (proxy) e `/api/agent/model` (usa n8n primeiro, local como fallback).

## 6. Regras de negócio protegidas

- Quantidade de movimentação deve ser inteira e positiva.
- Saídas não podem deixar estoque negativo (transação com `FOR UPDATE` no PostgreSQL).
- SKU é único (constraint + validação amigável).
- Nome e SKU obrigatórios; preços e mínimos não negativos.
- Produto com movimentações é excluído em transação (movimentações removidas antes).
- Erros são sempre respondidos em JSON com código HTTP adequado.

## 7. Tratamento de erros

| Situação | HTTP | Comportamento |
|---|---|---|
| JSON inválido | 400 | mensagem "JSON invalido no corpo da requisicao" |
| Campo obrigatório ausente | 400 | mensagem específica |
| SKU duplicado | 409 | "SKU ja cadastrado" |
| Produto inexistente | 404 | "Produto nao encontrado" |
| Saída maior que saldo | 400 | saldo atual na mensagem |
| Falha no banco | 500 | log no servidor + mensagem genérica |
| IA indisponível | 200 | fallback para motor de regras, com aviso |
| n8n indisponível/timeout | 502/504 | fallback local |

## 8. Escalabilidade e próximos passos

- Autenticação de usuários (JWT) e perfis (admin/operador).
- Alertas agendados por n8n (cron diário enviando e-mail/Slack).
- Histórico de auditoria detalhado e relatórios em PDF no servidor.
- Swagger UI interativo.
- Testes de integração com PostgreSQL real em CI.
