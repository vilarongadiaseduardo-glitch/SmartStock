require("dotenv").config();

const express = require("express");
const path = require("path");
const store = require("./store");
const agent = require("./agent");
const { usingPostgres, isDatabaseUnavailable, isDatabaseHealthy } = require("./db");

const app = express();
const port = process.env.PORT || 3000;

app.use(express.json({ limit: "1mb" }));
app.use(express.urlencoded({ extended: false }));
app.use(express.static(path.join(__dirname, "..", "frontend")));
app.use("/automacao", express.static(path.join(__dirname, "..", "automacao")));

const N8N_WEBHOOK_URL = (process.env.N8N_WEBHOOK_URL || "").trim();
const N8N_TIMEOUT_MS = Number(process.env.N8N_TIMEOUT_MS || 20000);

/* ------------------------------------------------------------------ */
/* OpenAPI                                                             */
/* ------------------------------------------------------------------ */

app.get("/api/swagger.json", (_request, response) => {
  response.json({
    openapi: "3.0.0",
    info: { title: "SmartStock API", version: "2.0.0", description: "API de gestao de estoque integrada a agentes de IA e n8n." },
    servers: [{ url: "/api" }],
    paths: {
      "/health": { get: { summary: "Estado da API, banco e IA" } },
      "/products": {
        get: { summary: "Listar produtos", parameters: [{ name: "search", in: "query" }, { name: "status", in: "query" }] },
        post: { summary: "Cadastrar produto" }
      },
      "/products/search": { get: { summary: "Pesquisar produto por nome ou SKU" } },
      "/products/{id}": { get: { summary: "Consultar produto" }, put: { summary: "Atualizar produto" }, delete: { summary: "Remover produto" } },
      "/movements": { get: { summary: "Historico de movimentacoes" }, post: { summary: "Registrar entrada ou saida" } },
      "/low-stock": { get: { summary: "Produtos abaixo do minimo" } },
      "/alerts": { get: { summary: "Alertas automaticos de reposicao" } },
      "/report": { get: { summary: "Relatorio basico de estoque" } },
      "/agent/chat": { post: { summary: "Comando em linguagem natural (agente de IA)" } },
      "/agent/webhook": { post: { summary: "Proxy para o webhook do n8n" } }
    }
  });
});

/* ------------------------------------------------------------------ */
/* Sistema                                                             */
/* ------------------------------------------------------------------ */

app.get("/api/health", (_request, response) => {
  response.json({
    status: "ok",
    database: usingPostgres() ? (isDatabaseHealthy() ? "postgresql" : "postgresql_indisponivel") : "memoria",
    ia: agent.aiConfig().enabled ? agent.aiConfig().model : "motor de regras",
    n8n: N8N_WEBHOOK_URL ? "configurado" : "nao configurado",
    timestamp: new Date().toISOString()
  });
});

/* ------------------------------------------------------------------ */
/* Produtos                                                            */
/* ------------------------------------------------------------------ */

app.get("/api/products", async (request, response, next) => {
  try {
    const products = await store.listProducts({
      search: request.query.search,
      category: request.query.category,
      status: request.query.status
    });
    response.json(products);
  } catch (error) {
    next(error);
  }
});

app.get("/api/products/search", async (request, response, next) => {
  try {
    const term = request.query.q || request.query.name || request.query.sku;
    if (!term) throw Object.assign(new Error("Informe o parametro q"), { status: 400 });
    const product = await store.findProduct(String(term));
    if (!product) return response.status(404).json({ error: `Produto '${term}' nao encontrado` });
    response.json(product);
  } catch (error) {
    next(error);
  }
});

app.get("/api/products/:id", async (request, response, next) => {
  try {
    response.json(await store.getProduct(request.params.id));
  } catch (error) {
    next(error);
  }
});

app.post("/api/products", async (request, response, next) => {
  try {
    response.status(201).json(await store.createProduct(request.body));
  } catch (error) {
    next(error);
  }
});

app.put("/api/products/:id", async (request, response, next) => {
  try {
    response.json(await store.updateProduct(request.params.id, request.body));
  } catch (error) {
    next(error);
  }
});

app.delete("/api/products/:id", async (request, response, next) => {
  try {
    response.json(await store.deleteProduct(request.params.id));
  } catch (error) {
    next(error);
  }
});

/* ------------------------------------------------------------------ */
/* Movimentacoes                                                       */
/* ------------------------------------------------------------------ */

app.get("/api/movements", async (request, response, next) => {
  try {
    const movements = await store.listMovements({
      product_id: request.query.product_id,
      type: request.query.type,
      limit: request.query.limit
    });
    response.json(movements);
  } catch (error) {
    next(error);
  }
});

app.post("/api/movements", async (request, response, next) => {
  try {
    const { product_id, product, type, quantity, reason, source } = request.body || {};
    const result = await store.registerMovement({
      product_id,
      product,
      type,
      quantity,
      reason,
      source: source || "interface"
    });
    response.status(201).json(result);
  } catch (error) {
    next(error);
  }
});

/* ------------------------------------------------------------------ */
/* Alertas e relatorios                                                */
/* ------------------------------------------------------------------ */

app.get("/api/low-stock", async (_request, response, next) => {
  try {
    response.json(await store.listAlerts());
  } catch (error) {
    next(error);
  }
});

app.get("/api/alerts", async (_request, response, next) => {
  try {
    response.json(await store.listAlerts());
  } catch (error) {
    next(error);
  }
});

app.get("/api/report", async (_request, response, next) => {
  try {
    response.json(await store.getReport());
  } catch (error) {
    next(error);
  }
});

app.get("/api/dashboard", async (_request, response, next) => {
  try {
    const [products, report, alerts, movements] = await Promise.all([
      store.listProducts(),
      store.getReport(),
      store.listAlerts(),
      store.listMovements({ limit: 8 })
    ]);
    response.json({ report, alerts, products, movement_flow: movements });
  } catch (error) {
    next(error);
  }
});

/* ------------------------------------------------------------------ */
/* Agente de IA                                                        */
/* ------------------------------------------------------------------ */

let lastToolTrace = [];

app.post("/api/agent/chat", async (request, response, next) => {
  try {
    const result = await agent.chat(request.body?.message);
    lastToolTrace = result.tool_calls || [];
    response.json(result);
  } catch (error) {
    next(error);
  }
});

app.get("/api/agent/status", (_request, response) => {
  const config = agent.aiConfig();
  response.json({
    provider: config.enabled ? "openai" : "regras",
    model: config.enabled ? config.model : "smartstock-rules",
    n8n_webhook: N8N_WEBHOOK_URL || null,
    tools: Object.keys(agent.tools),
    last_tool_calls: lastToolTrace
  });
});

app.post("/api/agent/webhook", async (request, response, next) => {
  try {
    if (!N8N_WEBHOOK_URL) {
      return response.status(503).json({
        error: "N8N_WEBHOOK_URL nao configurada",
        hint: "Defina N8N_WEBHOOK_URL=http://localhost:5678/webhook/smartstock/chat e ative o workflow."
      });
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), N8N_TIMEOUT_MS);
    try {
      const n8nResponse = await fetch(N8N_WEBHOOK_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: request.body?.message, sessionId: request.body?.sessionId || null }),
        signal: controller.signal
      });
      const payload = await n8nResponse.json().catch(() => ({}));
      if (!n8nResponse.ok) {
        return response.status(502).json({ error: "Falha no workflow do n8n", status: n8nResponse.status, detail: payload });
      }
      response.json({ ...payload, via: "n8n" });
    } finally {
      clearTimeout(timer);
    }
  } catch (error) {
    if (error.name === "AbortError") {
      return response.status(504).json({ error: "Timeout ao chamar o n8n" });
    }
    next(error);
  }
});

async function runAgent(message, useN8n) {
  if (useN8n && N8N_WEBHOOK_URL) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), N8N_TIMEOUT_MS);
      try {
        const n8nResponse = await fetch(N8N_WEBHOOK_URL, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ message }),
          signal: controller.signal
        });
        const payload = await n8nResponse.json().catch(() => ({}));
        const reply = payload.reply || payload.output || payload.text || payload.message;
        if (n8nResponse.ok && (reply || payload.data)) {
          return { ...payload, reply: reply || payload.reply, data: payload.data ?? null, via: "n8n" };
        }
        console.error("[n8n] resposta invalida", n8nResponse.status);
      } finally {
        clearTimeout(timer);
      }
    } catch (error) {
      console.error("[n8n] falha, usando fallback local:", error.message);
    }
  }
  const result = await agent.chat(message);
  return { ...result, via: useN8n ? "local" : result.source };
}

app.post("/api/agent/model", async (request, response, next) => {
  try {
    response.json(await runAgent(request.body?.message, request.body?.via === "n8n"));
  } catch (error) {
    next(error);
  }
});

/* ------------------------------------------------------------------ */
/* fallback e tratamento de erros                                      */
/* ------------------------------------------------------------------ */

app.use("/api", (_request, response) => response.status(404).json({ error: "Rota nao encontrada" }));

app.use((error, _request, response, _next) => {
  if (error.type === "entity.parse.failed") {
    return response.status(400).json({ error: "JSON invalido no corpo da requisicao" });
  }
  if (error.type === "entity.too.large") {
    return response.status(413).json({ error: "Corpo da requisicao muito grande" });
  }
  // Banco fora do ar: 503 (servico indisponivel) em vez de 500
  if (isDatabaseUnavailable(error)) {
    console.error("Banco indisponivel:", error.message);
    return response.status(503).json({ error: "Banco de dados indisponivel. Verifique a conexao com o PostgreSQL." });
  }
  const status = error.status || 500;
  if (status >= 500) console.error(error);
  response.status(status).json({ error: error.message || "Erro interno" });
});

if (require.main === module) {
  store
    .initDatabase()
    .then((info) => {
      app.listen(port, () =>
        console.log(`SmartStock rodando em http://localhost:${port} (banco: ${info.database})`)
      );
    })
    .catch((error) => {
      console.error("Falha ao inicializar banco:", error.message);
      const status = error.status || 500;
      if (isDatabaseUnavailable(error) || status === 400) {
        return app.listen(port, () =>
          console.log(
            `SmartStock rodando em http://localhost:${port} (banco INDISPONIVEL - API respondera 503)`
          )
        );
      }
      process.exit(1);
    });
}

module.exports = { app };
