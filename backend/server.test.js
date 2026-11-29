const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const { app } = require("./server");
const store = require("./store");

async function request(server, method, path, body) {
  const address = server.address();
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: "127.0.0.1",
        port: address.port,
        path,
        method,
        headers: body ? { "Content-Type": "application/json" } : {}
      },
      (res) => {
        let data = "";
        res.on("data", (chunk) => {
          data += chunk;
        });
        res.on("end", () => {
          let parsed = null;
          try {
            parsed = data ? JSON.parse(data) : null;
          } catch (_error) {
            parsed = data;
          }
          resolve({ status: res.statusCode, body: parsed });
        });
      }
    );
    req.on("error", reject);
    if (body) req.write(JSON.stringify(body));
    req.end();
  });
}

async function withServer(run) {
  store.resetMemory();
  const server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  try {
    await run(server);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

/* ---------------------------------------------------------------- */
/* API base                                                          */
/* ---------------------------------------------------------------- */

test("GET /api/health informa estado da API, banco e IA", async () => {
  await withServer(async (server) => {
    const health = await request(server, "GET", "/api/health");
    assert.equal(health.status, 200);
    assert.equal(health.body.status, "ok");
    assert.ok(["memoria", "postgresql"].includes(health.body.database));
    assert.ok(health.body.ia);
  });
});

test("GET /api/products lista os produtos cadastrados com status calculado", async () => {
  await withServer(async (server) => {
    const products = await request(server, "GET", "/api/products");
    assert.equal(products.status, 200);
    assert.ok(products.body.length >= 8);

    const mouse = products.body.find((product) => product.sku === "MS-002");
    assert.equal(mouse.status, "critico");
    assert.equal(mouse.needs_replenishment, true);
    assert.equal(mouse.suggested_replenishment, 8);
    assert.equal(typeof mouse.stock_value, "number");
  });
});

test("GET /api/products aceita filtro por busca e por status", async () => {
  await withServer(async (server) => {
    const search = await request(server, "GET", "/api/products?search=notebook");
    assert.equal(search.status, 200);
    assert.equal(search.body.length, 1);
    assert.equal(search.body[0].sku, "NB-001");

    const critical = await request(server, "GET", "/api/products?status=critico");
    assert.equal(critical.status, 200);
    assert.ok(critical.body.every((product) => product.quantity < product.min_quantity));
  });
});

test("GET /api/products/search encontra por nome e por SKU", async () => {
  await withServer(async (server) => {
    const byName = await request(server, "GET", "/api/products/search?q=monitor");
    assert.equal(byName.status, 200);
    assert.equal(byName.body.sku, "MN-003");

    const bySku = await request(server, "GET", "/api/products/search?q=SD-008");
    assert.equal(bySku.status, 200);
    assert.equal(bySku.body.name, "SSD Kingston 480GB");

    const missing = await request(server, "GET", "/api/products/search?q=inexistente-xyz");
    assert.equal(missing.status, 404);

    const noQuery = await request(server, "GET", "/api/products/search");
    assert.equal(noQuery.status, 400);
  });
});

/* ---------------------------------------------------------------- */
/* CRUD                                                              */
/* ---------------------------------------------------------------- */

test("POST/PUT/DELETE /api/products cria, atualiza e remove produto", async () => {
  await withServer(async (server) => {
    const created = await request(server, "POST", "/api/products", {
      name: "Impressora HP Laser",
      sku: "im-100",
      category: "Impressoras",
      quantity: 4,
      min_quantity: 2,
      price: 1299.9
    });
    assert.equal(created.status, 201);
    assert.equal(created.body.sku, "IM-100");
    assert.equal(created.body.quantity, 4);
    assert.equal(created.body.status, "disponivel");

    const updated = await request(server, "PUT", `/api/products/${created.body.id}`, {
      price: 1199.9,
      min_quantity: 6
    });
    assert.equal(updated.status, 200);
    assert.equal(updated.body.price, 1199.9);
    assert.equal(updated.body.status, "critico");

    const removed = await request(server, "DELETE", `/api/products/${created.body.id}`);
    assert.equal(removed.status, 200);
    assert.equal(removed.body.deleted, true);

    const after = await request(server, "GET", `/api/products/${created.body.id}`);
    assert.equal(after.status, 404);
  });
});

test("cadastro valida campos obrigatorios e SKU duplicado", async () => {
  await withServer(async (server) => {
    const missingName = await request(server, "POST", "/api/products", { sku: "XP-001" });
    assert.equal(missingName.status, 400);

    const duplicate = await request(server, "POST", "/api/products", { name: "Copia", sku: "NB-001" });
    assert.equal(duplicate.status, 409);

    const invalidPrice = await request(server, "POST", "/api/products", { name: "Teste", sku: "XP-002", price: -5 });
    assert.equal(invalidPrice.status, 400);
  });
});

/* ---------------------------------------------------------------- */
/* Movimentacoes                                                     */
/* ---------------------------------------------------------------- */

test("POST /api/movements registra entrada e saida e atualiza o saldo", async () => {
  await withServer(async (server) => {
    const entry = await request(server, "POST", "/api/movements", {
      product_id: 8,
      type: "entrada",
      quantity: 10,
      reason: "Compra"
    });
    assert.equal(entry.status, 201);
    assert.equal(entry.body.product.quantity, 15);
    assert.equal(entry.body.movement.type, "entrada");

    const exit = await request(server, "POST", "/api/movements", {
      product_id: 8,
      type: "saida",
      quantity: 3,
      reason: "Venda"
    });
    assert.equal(exit.status, 201);
    assert.equal(exit.body.product.quantity, 12);

    const history = await request(server, "GET", "/api/movements?limit=5");
    assert.equal(history.status, 200);
    assert.equal(history.body[0].type, "saida");
    assert.ok(history.body[0].product_name);
  });
});

test("movimentacao recusa saida maior que o saldo e quantidade invalida", async () => {
  await withServer(async (server) => {
    const tooMuch = await request(server, "POST", "/api/movements", {
      product_id: 2,
      type: "saida",
      quantity: 999
    });
    assert.equal(tooMuch.status, 400);
    assert.match(tooMuch.body.error, /insuficiente/i);

    const zero = await request(server, "POST", "/api/movements", { product_id: 1, type: "entrada", quantity: 0 });
    assert.equal(zero.status, 400);

    const badType = await request(server, "POST", "/api/movements", { product_id: 1, type: "transferencia", quantity: 1 });
    assert.equal(badType.status, 400);

    const unknown = await request(server, "POST", "/api/movements", { product_id: 999, type: "entrada", quantity: 1 });
    assert.equal(unknown.status, 404);
  });
});

test("movimentacao aceita produto por nome (usado pelo agente)", async () => {
  await withServer(async (server) => {
    const result = await request(server, "POST", "/api/movements", {
      product: "Cabo HDMI",
      type: "entrada",
      quantity: 5,
      source: "agente"
    });
    assert.equal(result.status, 201);
    assert.equal(result.body.product.sku, "CB-005");
    assert.equal(result.body.movement.source, "agente");
  });
});

test("historico aceita filtro de tipo em maiusculas e quantidade nao inteira fracionada", async () => {
  await withServer(async (server) => {
    const history = await request(server, "GET", "/api/movements?type=ENTRADA");
    assert.equal(history.status, 200);
    assert.ok(history.body.length > 0);
    assert.ok(history.body.every((movement) => movement.type === "entrada"));

    const fractionalMovement = await request(server, "POST", "/api/movements", {
      product_id: 1,
      type: "entrada",
      quantity: 2.7
    });
    assert.equal(fractionalMovement.status, 201);
    assert.equal(fractionalMovement.body.movement.quantity, 2);

    const fractionalStock = await request(server, "POST", "/api/products", {
      name: "Produto fracionado",
      sku: "FR-001",
      quantity: 1.5
    });
    assert.equal(fractionalStock.status, 400);
    assert.match(fractionalStock.body.error, /inteiro/);
  });
});

/* ---------------------------------------------------------------- */
/* Alertas e relatorios                                              */
/* ---------------------------------------------------------------- */

test("GET /api/alerts e /api/low-stock retornam produtos abaixo do minimo", async () => {
  await withServer(async (server) => {
    const alerts = await request(server, "GET", "/api/alerts");
    assert.equal(alerts.status, 200);
    assert.equal(alerts.body.length, 4);
    assert.ok(alerts.body.some((alert) => alert.sku === "MS-002"));
    assert.ok(alerts.body.every((alert) => alert.suggested_replenishment > 0));
    assert.ok(alerts.body.every((alert) => ["reposicao", "sem_estoque"].includes(alert.severity)));

    const low = await request(server, "GET", "/api/low-stock");
    assert.equal(low.status, 200);
    assert.equal(low.body.length, 4);
  });
});

test("GET /api/report consolida totais, categorias e movimentacoes", async () => {
  await withServer(async (server) => {
    const report = await request(server, "GET", "/api/report");
    assert.equal(report.status, 200);
    assert.equal(report.body.total_products, 8);
    assert.equal(report.body.total_items, 94);
    assert.ok(report.body.total_stock_value > 0);
    assert.equal(report.body.low_stock_count, 4);
    assert.ok(report.body.categories.length >= 5);
    assert.ok(report.body.entries_30d > 0);
    assert.ok(report.body.exits_30d > 0);
    assert.equal(report.body.latest_movements.length, 10);
  });
});

test("GET /api/dashboard entrega dados agregados para a tela inicial", async () => {
  await withServer(async (server) => {
    const dashboard = await request(server, "GET", "/api/dashboard");
    assert.equal(dashboard.status, 200);
    assert.ok(dashboard.body.report);
    assert.ok(Array.isArray(dashboard.body.alerts));
    assert.ok(Array.isArray(dashboard.body.products));
    assert.ok(Array.isArray(dashboard.body.movement_flow));
  });
});

/* ---------------------------------------------------------------- */
/* Agente de IA                                                      */
/* ---------------------------------------------------------------- */

test("agente lista produtos e consulta quantidade em linguagem natural", async () => {
  await withServer(async (server) => {
    const list = await request(server, "POST", "/api/agent/chat", { message: "listar produtos" });
    assert.equal(list.status, 200);
    assert.match(list.body.reply, /Produtos cadastrados/);
    assert.equal(list.body.data.length, 8);

    const stock = await request(server, "POST", "/api/agent/chat", {
      message: "quantas unidades do Mouse Logitech tem em estoque?"
    });
    assert.equal(stock.status, 200);
    assert.match(stock.body.reply, /2 unidades em estoque/);
    assert.equal(stock.body.data.sku, "MS-002");
  });
});

test("agente pesquisa produto especifico e trata produto inexistente", async () => {
  await withServer(async (server) => {
    const found = await request(server, "POST", "/api/agent/chat", { message: "pesquisar Notebook Dell" });
    assert.equal(found.status, 200);
    assert.match(found.body.reply, /NB-001/);

    const missing = await request(server, "POST", "/api/agent/chat", { message: "quantas unidades do foguete espacial tem?" });
    assert.equal(missing.status, 200);
    assert.match(missing.body.reply, /Qual produto/i);
  });
});

test("agente registra entrada e saida com comandos naturais", async () => {
  await withServer(async (server) => {
    const entry = await request(server, "POST", "/api/agent/chat", {
      message: "registre entrada de 10 unidades do SSD Kingston"
    });
    assert.equal(entry.status, 200);
    assert.match(entry.body.reply, /Entrada de 10 unidades registrada/);
    assert.equal(entry.body.data.quantity, 15);

    const exit = await request(server, "POST", "/api/agent/chat", {
      message: "registre saida de 2 unidades do Cabo HDMI"
    });
    assert.equal(exit.status, 200);
    assert.match(exit.body.reply, /Saida de 2 unidades registrada/);
    assert.equal(exit.body.data.quantity, 38);

    const invalid = await request(server, "POST", "/api/agent/chat", {
      message: "saida de 999 unidades do Mouse Logitech"
    });
    assert.equal(invalid.status, 200);
    assert.match(invalid.body.reply, /insuficiente/i);
  });
});

test("agente atualiza produto, gera relatorio e lista alertas", async () => {
  await withServer(async (server) => {
    const update = await request(server, "POST", "/api/agent/chat", {
      message: "atualize o preco do Teclado Mecanico para 299"
    });
    assert.equal(update.status, 200);
    assert.match(update.body.reply, /atualizado/);
    assert.equal(update.body.data.price, 299);

    const min = await request(server, "POST", "/api/agent/chat", {
      message: "defina o minimo do cabos como 25"
    });
    assert.equal(min.status, 200);
    assert.equal(min.body.data.min_quantity, 25);

    const alerts = await request(server, "POST", "/api/agent/chat", {
      message: "quais produtos estao abaixo do estoque minimo?"
    });
    assert.equal(alerts.status, 200);
    assert.match(alerts.body.reply, /abaixo do minimo/);
    assert.ok(alerts.body.data.length >= 4);

    const report = await request(server, "POST", "/api/agent/chat", { message: "gere um relatorio do estoque" });
    assert.equal(report.status, 200);
    assert.match(report.body.reply, /produtos cadastrados/);
    assert.equal(report.body.data.total_products, 8);
  });
});

test("agente valida mensagem vazia e devolve status das ferramentas", async () => {
  await withServer(async (server) => {
    const empty = await request(server, "POST", "/api/agent/chat", { message: "   " });
    assert.equal(empty.status, 400);

    const status = await request(server, "GET", "/api/agent/status");
    assert.equal(status.status, 200);
    assert.ok(status.body.tools.includes("consultar_produtos"));
    assert.ok(status.body.tools.includes("registrar_entrada"));
    assert.ok(status.body.tools.includes("gerar_relatorio"));
  });
});

test("agente responde saudacao com lista de comandos", async () => {
  await withServer(async (server) => {
    const greeting = await request(server, "POST", "/api/agent/chat", { message: "oi" });
    assert.equal(greeting.status, 200);
    assert.match(greeting.body.reply, /Agente SmartStock/);
  });
});

/* ---------------------------------------------------------------- */
/* Integracao / erros                                                */
/* ---------------------------------------------------------------- */

test("POST /api/agent/webhook responde 503 sem N8N_WEBHOOK_URL configurada", async () => {
  await withServer(async (server) => {
    const result = await request(server, "POST", "/api/agent/webhook", { message: "listar produtos" });
    assert.equal(result.status, 503);
    assert.match(result.body.error, /N8N_WEBHOOK_URL/);
  });
});

test("rota inexistente e JSON invalido retornam erro controlado", async () => {
  await withServer(async (server) => {
    const missing = await request(server, "GET", "/api/nao-existe");
    assert.equal(missing.status, 404);
    assert.equal(missing.body.error, "Rota nao encontrada");

    const badJson = await new Promise((resolve, reject) => {
      const address = server.address();
      const req = http.request(
        { host: "127.0.0.1", port: address.port, path: "/api/products", method: "POST", headers: { "Content-Type": "application/json" } },
        (res) => {
          let data = "";
          res.on("data", (chunk) => {
            data += chunk;
          });
          res.on("end", () => resolve({ status: res.statusCode, body: JSON.parse(data) }));
        }
      );
      req.on("error", reject);
      req.write("{invalido");
      req.end();
    });
    assert.equal(badJson.status, 400);
    assert.match(badJson.body.error, /JSON invalido/);
  });
});

test("GET /api/swagger.json documenta todos os endpoints principais", async () => {
  await withServer(async (server) => {
    const swagger = await request(server, "GET", "/api/swagger.json");
    assert.equal(swagger.status, 200);
    for (const path of ["/products", "/movements", "/alerts", "/report", "/agent/chat", "/agent/webhook"]) {
      assert.ok(swagger.body.paths[path], `endpoint ${path} ausente na documentacao`);
    }
  });
});

test("corpo muito grande retorna 413 com mensagem controlada", async () => {
  await withServer(async (server) => {
    const bigBody = JSON.stringify({ name: "x".repeat(2 * 1024 * 1024), sku: "BIG-1" });
    const result = await new Promise((resolve, reject) => {
      const address = server.address();
      const req = http.request(
        {
          host: "127.0.0.1",
          port: address.port,
          path: "/api/products",
          method: "POST",
          headers: { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(bigBody) }
        },
        (res) => {
          let data = "";
          res.on("data", (chunk) => {
            data += chunk;
          });
          res.on("end", () => resolve({ status: res.statusCode, body: JSON.parse(data) }));
        }
      );
      req.on("error", reject);
      req.write(bigBody);
      req.end();
    });
    assert.equal(result.status, 413);
    assert.match(result.body.error, /muito grande/);
  });
});
