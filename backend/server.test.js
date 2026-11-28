const test = require("node:test");
const assert = require("node:assert/strict");
const { app } = require("./server");
const http = require("node:http");

async function request(server, method, path, body) {
  const address = server.address();
  return new Promise((resolve, reject) => {
    const req = http.request({
      host: "127.0.0.1",
      port: address.port,
      path,
      method,
      headers: body ? { "Content-Type": "application/json" } : {}
    }, (res) => {
      let data = "";
      res.on("data", (chunk) => { data += chunk; });
      res.on("end", () => resolve({ status: res.statusCode, body: JSON.parse(data) }));
    });
    req.on("error", reject);
    if (body) req.write(JSON.stringify(body));
    req.end();
  });
}

test("API lista produtos e gera alerta de reposicao", async () => {
  const server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  try {
    const products = await request(server, "GET", "/api/products");
    assert.equal(products.status, 200);
    assert.ok(products.body.length >= 3);

    const lowStock = await request(server, "GET", "/api/low-stock");
    assert.equal(lowStock.status, 200);
    assert.ok(lowStock.body.some((product) => product.sku === "MS-002"));
  } finally {
    server.close();
  }
});

test("Agente responde a consulta e movimentacao", async () => {
  const server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  try {
    const stock = await request(server, "POST", "/api/agent/chat", { message: "quantos itens tem o Mouse Logitech?" });
    assert.equal(stock.status, 200);
    assert.match(stock.body.reply, /unidades em estoque/);

    const movement = await request(server, "POST", "/api/movements", { product_id: 1, type: "entrada", quantity: 1 });
    assert.equal(movement.status, 201);
  } finally {
    server.close();
  }
});
