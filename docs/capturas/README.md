# Capturas de tela — SmartStock

Capturas geradas a partir da aplicação real (`npm start`), viewport 1280×820, sem erros de console e sem requisições falhas.

| Arquivo | Tela |
|---|---|
| `dashboard.png` | Dashboard: KPIs, estoque por categoria, fluxo de 30 dias, alertas e últimas movimentações |
| `produtos.png` | Lista de produtos com busca, filtros, status e ações (editar, movimentar, excluir) |
| `produtos-cadastro.png` | Modal de cadastro/edição de produto |
| `movimentacoes.png` | Registro de entrada/saída com saldo em tempo real + histórico |
| `agente.png` | Tela do agente de IA: chat, sugestões, fluxo e ferramentas |
| `agente-conversa.png` | Conversa real: alerta de reposição, entrada por comando natural e relatório |
| `alertas.png` | Alertas de reposição com saldo, mínimo e quantidade sugerida |
| `relatorios.png` | Relatório consolidado, resumo por categoria, críticos e movimentações |
| `configuracoes.png` | Status dos serviços, workflow n8n, variáveis de ambiente e endpoints |
| `mobile.png` | Layout responsivo (414 px) |

## Fluxo do agente demonstrado

```text
Usuário: "quais produtos estão abaixo do estoque mínimo?"
Agente:  consultar_alertas → API /api/alerts → PostgreSQL
Resposta: lista de produtos com quantidade sugerida de reposição

Usuário: "registre entrada de 6 unidades do SSD Kingston"
Agente:  registrar_entrada → API /api/movements → PostgreSQL
Resposta: "Entrada de 6 unidades registrada. SSD Kingston 480GB agora possui 11 unidades."

Usuário: "gere um relatório do estoque"
Agente:  gerar_relatorio → API /api/report
Resposta: totais, valor em estoque e produtos que precisam de reposição
```
