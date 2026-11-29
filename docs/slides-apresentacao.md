# Roteiro de apresentação — SmartStock

> Programa de Estágio de Férias · Desenvolvimento de Software
> Duração sugerida: **8 a 10 minutos**

## Slide 1 — O problema
Controle de estoque em planilhas gera erros de saldo, falta de visão consolidada e atraso na reposição. As decisões dependem de consultas manuais repetitivas.

## Slide 2 — A solução: SmartStock
Plataforma web completa de gestão de estoque com **agente de IA em linguagem natural** e **automação de processos no n8n**, conectada ao banco PostgreSQL da aplicação.

## Slide 3 — Arquitetura
```text
Usuário → Agente de IA → n8n → API REST → PostgreSQL → Resposta
```
- Front-end: HTML, CSS e JavaScript.
- Back-end: Node.js + Express.
- Banco: PostgreSQL.
- IA: OpenAI (function calling) com fallback local.
- Automação: n8n (webhook, AI Agent, memória, HTTP Tools).

## Slide 4 — Telas
- Dashboard com KPIs e gráfico por categoria.
- Produtos com busca, filtros e CRUD.
- Movimentações com saldo em tempo real.
- Agente de IA (chat).
- Alertas de reposição.
- Relatórios com exportação CSV/PDF.
- Configurações e status das integrações.

## Slide 5 — Funcionalidades obrigatórias do agente
Consultar produtos · pesquisar produto · consultar quantidade · registrar entrada · registrar saída · atualizar produto · gerar relatório · identificar produtos abaixo do mínimo · emitir alertas · responder perguntas em linguagem natural.

## Slide 6 — Fluxo do agente (ao vivo)
1. Usuário: "quais produtos estão abaixo do mínimo?" → agente chama `consultar_alertas` → lista com sugestão de reposição.
2. Usuário: "registre entrada de 10 unidades do SSD Kingston" → agente localiza o produto, chama `registrar_entrada` → saldo atualizado.
3. Usuário: "gere um relatório" → agente chama `gerar_relatorio` → totais e críticos.

## Slide 7 — Engenharia de prompt
O prompt do agente define papel, regras de uso das ferramentas, proibição de inventar dados, formato de moeda e tratamento amigável de erros. Cada ferramenta tem descrição clara (`toolDescription`), o que melhora a escolha do modelo.

## Slide 8 — n8n
Workflow `SmartStock - Agente Inteligente de Estoque`:
Webhook → Validação → IF → AI Agent (+ OpenAI + Memória + Ferramenta SmartStock) → Formatar resposta → Responder. Caminho de erro responde HTTP 400.

## Slide 9 — Qualidade e testes
- 21 testes automatizados (`npm run test`): CRUD, validações, movimentações, alertas, relatório, dashboard, 10 comandos do agente, webhook e erros.
- Tratamento de erros padronizado em JSON.
- Fallback de IA e de n8n para garantir disponibilidade.

## Slide 10 — Demonstração (vídeo)
1. Dashboard com dados reais.
2. Cadastro de um produto.
3. Movimentação de saída e entrada.
4. Alerta de reposição e reposição rápida.
5. Conversa com o agente (3 comandos).
6. Execução do workflow no n8n.
7. Relatório e exportação.

## Slide 11 — Resultados e aprendizados
Integração de sistemas, APIs REST, modelagem de banco, automação de processos, agentes inteligentes, engenharia de prompt, testes e documentação técnica.

## Slide 12 — Próximos passos
Autenticação, alertas agendados por e-mail, relatórios em PDF no servidor e pipeline CI/CD.

---

## Checklist do vídeo demonstrativo

- [ ] `docker compose up --build` e serviços de pé.
- [ ] Dashboard carregando os dados.
- [ ] Cadastro de produto pelo modal.
- [ ] Movimentação de entrada e saída com atualização do saldo.
- [ ] Tela de alertas e reposição rápida.
- [ ] Chat com três comandos diferentes.
- [ ] n8n: workflow ativo + execução no painel de execuções.
- [ ] Relatórios + exportação CSV.
- [ ] `npm run test` com todos os testes passando.
