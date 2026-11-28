const express = require("express");
const path = require("path");
const { Pool } = require("pg");

const app = express();
const port = process.env.PORT || 3000;

app.use(express.json());
app.use(express.static(path.join(__dirname, "..", "frontend")));

const pool = process.env.DATABASE_URL
  ? new Pool({ connectionString: process.env.DATABASE_URL })
  : null;

let memoryProducts = [
  { id: 1, name: "Notebook Dell", sku: "NB-001", quantity: 8, min_quantity: 3, price: "3500.00" },
  { id: 2, name: "Mouse Logitech", sku: "MS-002", quantity: 2, min_quantity: 5, price: "120.00" },
  { id: 3, name: "Monitor LG 24", sku: "MN-003", quantity: 12, min_quantity: 4, price: "900.00" }
];
let memoryMovements = [];
let nextProductId = 4;
let nextMovementId = 1;

async function initDatabase() {
  if (!pool) return;
  await pool.query(`
    CREATE TABLE IF NOT EXISTS products (
      id SERIAL PRIMARY KEY,
      name VARCHAR(120) NOT NULL,
      sku VARCHAR(40) UNIQUE NOT NULL,
      quantity INTEGER NOT NULL DEFAULT 0,
      min_quantity INTEGER NOT NULL DEFAULT 0,
      price NUMERIC(12,2) NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS stock_movements (
      id SERIAL PRIMARY KEY,
      product_id INTEGER NOT NULL REFERENCES products(id),
      type VARCHAR(10) NOT NULL CHECK (type IN ('entrada', 'saida')),
      quantity INTEGER NOT NULL CHECK (quantity > 0),
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );
  `);
  const result = await pool.query("SELECT COUNT(*)::int AS count FROM products");
  if (result.rows[0].count === 0) {
    await pool.query(
      "INSERT INTO products (name, sku, quantity, min_quantity, price) VALUES ($1,$2,$3,$4,$5), ($6,$7,$8,$9,$10), ($11,$12,$13,$14,$15)",
      ["Notebook Dell", "NB-001", 8, 3, "3500.00", "Mouse Logitech", "MS-002", 2, 5, "120.00", "Monitor LG 24", "MN-003", 12, 4, "900.00"]
    );
  }
}

async function listProducts() {
  if (pool) {
    const result = await pool.query("SELECT * FROM products ORDER BY id");
    return result.rows;
  }
  return [...memoryProducts];
}

async function findProduct(search) {
  const products = await listProducts();
  const normalized = search.toLowerCase();
  return products.find((product) =>
    product.name.toLowerCase().includes(normalized) ||
    product.sku.toLowerCase() === normalized
  );
}

async function createProduct(body) {
  const { name, sku, quantity = 0, min_quantity = 0, price = 0 } = body;
  if (!name || !sku) throw Object.assign(new Error("Nome e SKU sao obrigatorios"), { status: 400 });
  if (pool) {
    const result = await pool.query(
      "INSERT INTO products (name, sku, quantity, min_quantity, price) VALUES ($1,$2,$3,$4,$5) RETURNING *",
      [name, sku, quantity, min_quantity, price]
    );
    return result.rows[0];
  }
  const product = { id: nextProductId++, name, sku, quantity: Number(quantity), min_quantity: Number(min_quantity), price: String(price) };
  memoryProducts.push(product);
  return product;
}

async function updateProduct(id, body) {
  if (pool) {
    const fields = [];
    const values = [];
    for (const [key, value] of Object.entries(body)) {
      if (["name", "sku", "quantity", "min_quantity", "price"].includes(key)) {
        values.push(value);
        fields.push(`${key} = $${values.length}`);
      }
    }
    if (!fields.length) return findProduct(String(id));
    values.push(id);
    const result = await pool.query(
      `UPDATE products SET ${fields.join(", ")} WHERE id = $${values.length} RETURNING *`,
      values
    );
    if (!result.rows.length) throw Object.assign(new Error("Produto nao encontrado"), { status: 404 });
    return result.rows[0];
  }
  const product = memoryProducts.find((item) => item.id === Number(id));
  if (!product) throw Object.assign(new Error("Produto nao encontrado"), { status: 404 });
  Object.assign(product, body);
  return product;
}

async function registerMovement(productId, type, quantity) {
  if (!["entrada", "saida"].includes(type) || quantity <= 0) {
    throw Object.assign(new Error("Movimentacao invalida"), { status: 400 });
  }
  if (pool) {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const productResult = await client.query("SELECT * FROM products WHERE id = $1 FOR UPDATE", [productId]);
      if (!productResult.rows.length) throw Object.assign(new Error("Produto nao encontrado"), { status: 404 });
      const product = productResult.rows[0];
      const nextQuantity = type === "entrada" ? product.quantity + quantity : product.quantity - quantity;
      if (nextQuantity < 0) throw Object.assign(new Error("Estoque insuficiente"), { status: 400 });
      await client.query("UPDATE products SET quantity = $1 WHERE id = $2", [nextQuantity, productId]);
      await client.query(
        "INSERT INTO stock_movements (product_id, type, quantity) VALUES ($1,$2,$3)",
        [productId, type, quantity]
      );
      await client.query("COMMIT");
      return { ...product, quantity: nextQuantity };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }
  const product = memoryProducts.find((item) => item.id === Number(productId));
  if (!product) throw Object.assign(new Error("Produto nao encontrado"), { status: 404 });
  const nextQuantity = type === "entrada" ? product.quantity + quantity : product.quantity - quantity;
  if (nextQuantity < 0) throw Object.assign(new Error("Estoque insuficiente"), { status: 400 });
  product.quantity = nextQuantity;
  memoryMovements.push({ id: nextMovementId++, product_id: Number(productId), type, quantity });
  return product;
}

app.get("/api/health", (_request, response) => response.json({
  status: "ok",
  database: pool ? "postgresql" : "memoria"
}));

app.get("/api/products", async (_request, response, next) => {
  try { response.json(await listProducts()); } catch (error) { next(error); }
});

app.get("/api/products/:id", async (request, response, next) => {
  try {
    const products = await listProducts();
    const product = products.find((item) => item.id === Number(request.params.id));
    if (!product) return response.status(404).json({ error: "Produto nao encontrado" });
    response.json(product);
  } catch (error) { next(error); }
});

app.post("/api/products", async (request, response, next) => {
  try { response.status(201).json(await createProduct(request.body)); } catch (error) { next(error); }
});

app.put("/api/products/:id", async (request, response, next) => {
  try { response.json(await updateProduct(request.params.id, request.body)); } catch (error) { next(error); }
});

app.post("/api/movements", async (request, response, next) => {
  try {
    const { product_id, type, quantity } = request.body;
    response.status(201).json(await registerMovement(Number(product_id), type, Number(quantity)));
  } catch (error) { next(error); }
});

app.get("/api/low-stock", async (_request, response, next) => {
  try {
    const products = await listProducts();
    response.json(products.filter((product) => Number(product.quantity) < Number(product.min_quantity)));
  } catch (error) { next(error); }
});

app.get("/api/report", async (_request, response, next) => {
  try {
    const products = await listProducts();
    const lowStock = products.filter((product) => Number(product.quantity) < Number(product.min_quantity));
    response.json({
      total_products: products.length,
      total_items: products.reduce((sum, product) => sum + Number(product.quantity), 0),
      low_stock_count: lowStock.length,
      low_stock: lowStock
    });
  } catch (error) { next(error); }
});

app.get("/api/swagger.json", (_request, response) => {
  response.json({
    openapi: "3.0.0",
    info: { title: "SmartStock API", version: "1.0.0" },
    servers: [{ url: "/api" }],
    paths: {
      "/products": { get: { summary: "Listar produtos" }, post: { summary: "Cadastrar produto" } },
      "/products/{id}": { get: { summary: "Consultar produto" }, put: { summary: "Atualizar produto" } },
      "/movements": { post: { summary: "Registrar entrada ou saida" } },
      "/low-stock": { get: { summary: "Produtos abaixo do minimo" } },
      "/report": { get: { summary: "Relatorio basico" } },
      "/agent/chat": { post: { summary: "Comandos em linguagem natural" } }
    }
  });
});

app.post("/api/agent/chat", async (request, response, next) => {
  try {
    const message = String(request.body.message || "").trim();
    if (!message) return response.status(400).json({ error: "Informe uma mensagem" });
    const lower = message.toLowerCase();
    let reply;
    let data;

    if (/estoque baixo|abaixo do minimo|reposic/.test(lower)) {
      data = (await listProducts()).filter((product) => Number(product.quantity) < Number(product.min_quantity));
      reply = data.length
        ? `Produtos abaixo do minimo: ${data.map((product) => `${product.name} (${product.quantity})`).join(", ")}.`
        : "Nenhum produto esta abaixo do minimo.";
    } else if (/relatorio|resumo|dashboard/.test(lower)) {
      const products = await listProducts();
      reply = `Ha ${products.length} produtos cadastrados e ${products.reduce((sum, product) => sum + Number(product.quantity), 0)} unidades em estoque.`;
    } else if (/entrada|entrada de|compr/.test(lower)) {
      const quantityMatch = lower.match(/(\d+)/);
      const product = await findProduct((lower.match(/(?:entrada(?: de)?|comprou?)\s+(?:\d+\s+(?:de\s+)?)?(.+)/)?.[1] || "").trim());
      if (product && quantityMatch) {
        data = await registerMovement(product.id, "entrada", Number(quantityMatch[1]));
        reply = `Entrada registrada. ${product.name} agora possui ${data.quantity} unidades.`;
      } else {
        reply = "Use o formato: entrada de 10 unidades do Notebook Dell.";
      }
    } else if (/saida|saída|vendeu|retirad/.test(lower)) {
      const quantityMatch = lower.match(/(\d+)/);
      const searchText = lower.replace(/saida|saída|vendeu|retirad|de\s+\d+\s+unidades?|unidades?/g, "").trim();
      const product = await findProduct(searchText);
      if (product && quantityMatch) {
        data = await registerMovement(product.id, "saida", Number(quantityMatch[1]));
        reply = `Saida registrada. ${product.name} agora possui ${data.quantity} unidades.`;
      } else {
        reply = "Use o formato: saida de 2 unidades do Mouse Logitech.";
      }
    } else if (/quantidade|quanto.*estoque|quantos/.test(lower)) {
      const products = await listProducts();
      const product = products.find((item) =>
        lower.includes(item.name.toLowerCase()) ||
        lower.includes(item.sku.toLowerCase())
      );
      reply = product
        ? `${product.name} possui ${product.quantity} unidades em estoque.`
        : "Informe o nome ou SKU do produto.";
      data = product;
    } else if (/listar|todos|produtos cadastrados/.test(lower)) {
      data = await listProducts();
      reply = data.length
        ? `Produtos cadastrados: ${data.map((product) => `${product.name} (${product.quantity})`).join(", ")}.`
        : "Nao ha produtos cadastrados.";
    } else {
      const product = await findProduct(lower.replace(/buscar|pesquisar|produto|o\b/g, "").trim());
      if (product) {
        data = product;
        reply = `${product.name} | SKU: ${product.sku} | Quantidade: ${product.quantity} | Estoque minimo: ${product.min_quantity}.`;
      } else {
        reply = "Nao entendi. Tente: listar produtos, pesquisar Notebook Dell, quantidade do Mouse Logitech, entrada de 10 do Notebook Dell ou gerar relatorio.";
      }
    }
    response.json({ reply, data });
  } catch (error) { next(error); }
});

app.use((error, _request, response, _next) => {
  console.error(error);
  response.status(error.status || 500).json({ error: error.message || "Erro interno" });
});

if (require.main === module) {
  initDatabase()
    .then(() => app.listen(port, () => console.log(`SmartStock rodando em http://localhost:${port}`)))
    .catch((error) => {
      console.error("Falha ao inicializar banco:", error.message);
      process.exit(1);
    });
}

module.exports = { app, initDatabase };
