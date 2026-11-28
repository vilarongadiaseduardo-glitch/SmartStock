# Arquitetura do SmartStock

## Componentes

1. Front-end estático em HTML, CSS e JavaScript.
2. API REST em Node.js/Express.
3. PostgreSQL como banco principal.
4. n8n como camada de automação e webhook.
5. Modelo de IA configurado no n8n para interpretação da solicitação do usuário.
6. Docker Compose para executar os componentes.

## Fluxo

```text
Usuário → Interface/n8n → Agente de IA → API REST → PostgreSQL → API → Usuário
```

## Operações protegidas

- Quantidade de movimentação deve ser positiva.
- Saídas não podem deixar estoque negativo.
- SKU deve ser único.
- Nomes e SKUs são obrigatórios.
- Erros são enviados em JSON com código HTTP adequado.

## Próxima evolução

- Autenticação de usuários.
- Modelo de IA com ferramentas dedicadas para chamadas REST.
- Histórico completo de movimentações.
- Alertas agendados por n8n.
- Swagger interativo.
