const db = require("./db");

/* ------------------------------------------------------------------ */
/* Estado em memoria (usado quando DATABASE_URL nao esta configurada) */
/* ------------------------------------------------------------------ */

const SEED_PRODUCTS = [
  { name: "Notebook Dell Inspiron 15", sku: "NB-001", category: "Informatica", location: "Corredor A", quantity: 8, min_quantity: 10, price: 3500.0 },
  { name: "Mouse Logitech M170", sku: "MS-002", category: "Perifericos", location: "Corredor B", quantity: 2, min_quantity: 5, price: 120.0 },
  { name: "Monitor LG 24 polegadas", sku: "MN-003", category: "Monitores", location: "Corredor A", quantity: 12, min_quantity: 4, price: 900.0 },
  { name: "Teclado Mecanico Redragon", sku: "TC-004", category: "Perifericos", location: "Corredor B", quantity: 15, min_quantity: 6, price: 250.0 },
  { name: "Cabo HDMI 2 metros", sku: "CB-005", category: "Cabos", location: "Corredor C", quantity: 40, min_quantity: 20, price: 35.0 },
  { name: "Headset HyperX Cloud", sku: "HS-006", category: "Audio", location: "Corredor B", quantity: 3, min_quantity: 8, price: 420.0 },
  { name: "Webcam Logitech C920", sku: "WC-007", category: "Perifericos", location: "Corredor B", quantity: 9, min_quantity: 4, price: 480.0 },
  { name: "SSD Kingston 480GB", sku: "SD-008", category: "Armazenamento", location: "Corredor A", quantity: 5, min_quantity: 10, price: 280.0 }
];

const SEED_MOVEMENTS = [
  { sku: "CB-005", type: "entrada", quantity: 60, reason: "Compra do fornecedor", days: 28 },
  { sku: "NB-001", type: "entrada", quantity: 12, reason: "Compra de reposicao", days: 24 },
  { sku: "TC-004", type: "entrada", quantity: 25, reason: "Compra do fornecedor", days: 21 },
  { sku: "MS-002", type: "entrada", quantity: 20, reason: "Compra do fornecedor", days: 17 },
  { sku: "MN-003", type: "entrada", quantity: 16, reason: "Compra do fornecedor", days: 12 },
  { sku: "SD-008", type: "entrada", quantity: 15, reason: "Compra do fornecedor", days: 9 },
  { sku: "CB-005", type: "saida", quantity: 20, reason: "Venda para escritorio", days: 7 },
  { sku: "NB-001", type: "saida", quantity: 4, reason: "Venda", days: 5 },
  { sku: "MS-002", type: "saida", quantity: 18, reason: "Venda", days: 4 },
  { sku: "TC-004", type: "saida", quantity: 10, reason: "Venda", days: 2 },
  { sku: "MN-003", type: "saida", quantity: 4, reason: "Venda", days: 1 },
  { sku: "SD-008", type: "saida", quantity: 10, reason: "Venda", days: 1 }
];

function createMemoryState() {
  const products = SEED_PRODUCTS.map((product, index) => ({
    id: index + 1,
    ...product,
    price: product.price.toFixed(2),
    created_at: new Date(Date.now() - (SEED_PRODUCTS.length - index) * 86400000).toISOString()
  }));
  return {
    products,
    movements: seedMemoryMovements(products),
    nextProductId: products.length + 1,
    nextMovementId: SEED_MOVEMENTS.length + 1,
    alerts: []
  };
}

function seedMemoryMovements(products) {
  return SEED_MOVEMENTS.map((seed, index) => {
    const product = products.find((item) => item.sku === seed.sku);
    return {
      id: index + 1,
      product_id: product.id,
      product_name: product.name,
      sku: product.sku,
      type: seed.type,
      quantity: seed.quantity,
      reason: seed.reason,
      source: "sistema",
      created_at: new Date(Date.now() - seed.days * 86400000 + index * 3600000).toISOString()
    };
  });
}

const memory = createMemoryState();

/* ------------------------------------------------------------------ */
/* Validacao                                                           */
/* ------------------------------------------------------------------ */

function badRequest(message) {
  return Object.assign(new Error(message), { status: 400 });
}

function notFound(message = "Produto nao encontrado") {
  return Object.assign(new Error(message), { status: 404 });
}

function toProductNumber(value, field, { min = 0, required = false, integer = false } = {}) {
  if (value === undefined || value === null || value === "") {
    if (required) throw badRequest(`${field} e obrigatorio`);
    return undefined;
  }
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < min) throw badRequest(`${field} deve ser um numero maior ou igual a ${min}`);
  if (integer && !Number.isInteger(parsed)) throw badRequest(`${field} deve ser um numero inteiro`);
  return integer ? parsed : Math.round(parsed * 100) / 100;
}

function normalizeType(type) {
  const normalized = String(type || "").toLowerCase().trim();
  const aliases = {
    entrada: "entrada",
    e: "entrada",
    in: "entrada",
    compra: "entrada",
    saida: "saida",
    s: "saida",
    out: "saida",
    venda: "saida"
  };
  if (aliases[normalized]) return aliases[normalized];
  throw badRequest("Tipo de movimentacao deve ser 'entrada' ou 'saida'");
}

function enrichProduct(product) {
  const quantity = Number(product.quantity);
  const minQuantity = Number(product.min_quantity);
  return {
    ...product,
    quantity,
    min_quantity: minQuantity,
    price: Number(product.price),
    status: quantity === 0 ? "sem_estoque" : quantity < minQuantity ? "critico" : "disponivel",
    stock_value: Math.round(quantity * Number(product.price) * 100) / 100,
    needs_replenishment: quantity < minQuantity,
    suggested_replenishment: Math.max(minQuantity * 2 - quantity, 0)
  };
}

/* ------------------------------------------------------------------ */
/* Produtos                                                            */
/* ------------------------------------------------------------------ */

async function listProducts({ search, category, status } = {}) {
  let products;
  if (db.usingPostgres()) {
    const conditions = [];
    const values = [];
    if (search) {
      values.push(`%${search}%`);
      conditions.push(`(name ILIKE $${values.length} OR sku ILIKE $${values.length} OR category ILIKE $${values.length})`);
    }
    if (category) {
      values.push(category);
      conditions.push(`category = $${values.length}`);
    }
    const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
    const result = await db.query(`SELECT * FROM products ${where} ORDER BY id`, values);
    products = result.rows;
  } else {
    const term = (search || "").toLowerCase();
    products = memory.products.filter((product) =>
      (!term ||
        product.name.toLowerCase().includes(term) ||
        product.sku.toLowerCase().includes(term) ||
        String(product.category || "").toLowerCase().includes(term)) &&
      (!category || product.category === category)
    );
  }
  const enriched = products.map(enrichProduct);
  if (status) return enriched.filter((product) => product.status === status || (status === "baixo" && product.needs_replenishment));
  return enriched;
}

async function getProduct(id) {
  const numericId = Number(id);
  if (!Number.isInteger(numericId)) throw badRequest("ID invalido");
  if (db.usingPostgres()) {
    const result = await db.query("SELECT * FROM products WHERE id = $1", [numericId]);
    if (!result.rows.length) throw notFound();
    return enrichProduct(result.rows[0]);
  }
  const product = memory.products.find((item) => item.id === numericId);
  if (!product) throw notFound();
  return enrichProduct(product);
}

async function findProduct(term) {
  const search = String(term || "").trim();
  if (!search) return null;
  if (db.usingPostgres()) {
    const result = await db.query(
      "SELECT * FROM products WHERE sku ILIKE $1 OR name ILIKE $2 ORDER BY (sku ILIKE $1) DESC, length(name) LIMIT 1",
      [search, `%${search}%`]
    );
    return result.rows.length ? enrichProduct(result.rows[0]) : null;
  }
  const normalized = search.toLowerCase();
  const found =
    memory.products.find((product) => product.sku.toLowerCase() === normalized) ||
    memory.products.find((product) => product.name.toLowerCase() === normalized) ||
    memory.products.find((product) => product.name.toLowerCase().includes(normalized)) ||
    memory.products.find((product) => normalized.includes(product.name.toLowerCase()));
  return found ? enrichProduct(found) : null;
}

function extractProductFields(body) {
  const quantity = toProductNumber(body.quantity, "Quantidade", { min: 0, integer: true });
  const minQuantity = toProductNumber(body.min_quantity ?? body.minQuantity, "Estoque minimo", { min: 0, integer: true });
  const price = toProductNumber(body.price ?? body.preco, "Preco", { min: 0 });
  const fields = {};
  if (body.name !== undefined) fields.name = String(body.name).trim();
  if (body.sku !== undefined) fields.sku = String(body.sku).trim().toUpperCase();
  if (body.category !== undefined) fields.category = String(body.category || "Geral").trim();
  if (body.location !== undefined) fields.location = String(body.location || "").trim();
  if (quantity !== undefined) fields.quantity = quantity;
  if (minQuantity !== undefined) fields.min_quantity = minQuantity;
  if (price !== undefined) fields.price = price;
  return fields;
}

async function createProduct(body = {}) {
  const fields = extractProductFields(body);
  if (!fields.name) throw badRequest("Nome e obrigatorio");
  if (!fields.sku) throw badRequest("SKU e obrigatorio");

  if (db.usingPostgres()) {
    const result = await db.query(
      `INSERT INTO products (name, sku, category, location, quantity, min_quantity, price)
       VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
      [
        fields.name,
        fields.sku,
        fields.category || "Geral",
        fields.location || "",
        fields.quantity ?? 0,
        fields.min_quantity ?? 0,
        fields.price ?? 0
      ]
    );
    const product = enrichProduct(result.rows[0]);
    if (fields.quantity) {
      await db.query(
        "INSERT INTO stock_movements (product_id, type, quantity, reason, source) VALUES ($1,'entrada',$2,$3,$4)",
        [product.id, fields.quantity, "Carga inicial do cadastro", "sistema"]
      );
    }
    return product;
  }

  if (memory.products.some((product) => product.sku === fields.sku)) {
    throw Object.assign(new Error("SKU ja cadastrado"), { status: 409 });
  }
  const product = {
    id: memory.nextProductId++,
    name: fields.name,
    sku: fields.sku,
    category: fields.category || "Geral",
    location: fields.location || "",
    quantity: fields.quantity ?? 0,
    min_quantity: fields.min_quantity ?? 0,
    price: (fields.price ?? 0).toFixed(2),
    created_at: new Date().toISOString()
  };
  memory.products.push(product);
  if (product.quantity) addMemoryMovement(product, "entrada", product.quantity, "Carga inicial do cadastro", "sistema");
  return enrichProduct(product);
}

async function updateProduct(id, body = {}) {
  const fields = extractProductFields(body);
  if (!Object.keys(fields).length) return getProduct(id);

  if (db.usingPostgres()) {
    const keys = Object.keys(fields);
    const values = keys.map((key) => fields[key]);
    values.push(Number(id));
    const assignments = keys.map((key, index) => `${key} = $${index + 1}`).join(", ");
    const result = await db.query(`UPDATE products SET ${assignments} WHERE id = $${values.length} RETURNING *`, values);
    if (!result.rows.length) throw notFound();
    return enrichProduct(result.rows[0]);
  }

  const product = memory.products.find((item) => item.id === Number(id));
  if (!product) throw notFound();
  if (fields.sku && memory.products.some((item) => item.id !== product.id && item.sku === fields.sku)) {
    throw Object.assign(new Error("SKU ja cadastrado"), { status: 409 });
  }
  Object.assign(product, fields, fields.price !== undefined ? { price: fields.price.toFixed(2) } : {});
  return enrichProduct(product);
}

async function deleteProduct(id) {
  if (db.usingPostgres()) {
    const client = await db.connect();
    try {
      await client.query("BEGIN");
      await client.query("DELETE FROM stock_movements WHERE product_id = $1", [Number(id)]);
      const result = await client.query("DELETE FROM products WHERE id = $1 RETURNING *", [Number(id)]);
      if (!result.rows.length) throw notFound();
      await client.query("COMMIT");
      return { deleted: true, product: enrichProduct(result.rows[0]) };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }
  const index = memory.products.findIndex((item) => item.id === Number(id));
  if (index === -1) throw notFound();
  const [product] = memory.products.splice(index, 1);
  memory.movements = memory.movements.filter((movement) => movement.product_id !== product.id);
  return { deleted: true, product: enrichProduct(product) };
}

/* ------------------------------------------------------------------ */
/* Movimentacoes                                                       */
/* ------------------------------------------------------------------ */

function addMemoryMovement(product, type, quantity, reason, source) {
  const movement = {
    id: memory.nextMovementId++,
    product_id: product.id,
    product_name: product.name,
    sku: product.sku,
    type,
    quantity,
    reason: reason || "",
    source: source || "interface",
    created_at: new Date().toISOString()
  };
  memory.movements.push(movement);
  return movement;
}

async function registerMovement({ product_id, product, type, quantity, reason, source = "interface" }) {
  const movementType = normalizeType(type);
  const raw = Number(quantity);
  if (!Number.isFinite(raw) || raw <= 0) throw badRequest("Quantidade deve ser um numero maior que zero");
  const qty = Math.floor(raw);
  if (qty <= 0) throw badRequest("Quantidade deve ser um numero inteiro maior que zero");

  let targetId = product_id ? Number(product_id) : null;
  if (!targetId && product) {
    const found = await findProduct(product);
    if (!found) throw notFound(`Produto '${product}' nao encontrado`);
    targetId = found.id;
  }
  if (!targetId) throw badRequest("Informe o produto (id ou nome/SKU)");

  if (db.usingPostgres()) {
    const client = await db.connect();
    try {
      await client.query("BEGIN");
      const productResult = await client.query("SELECT * FROM products WHERE id = $1 FOR UPDATE", [targetId]);
      if (!productResult.rows.length) throw notFound();
      const current = productResult.rows[0];
      const nextQuantity = movementType === "entrada" ? current.quantity + qty : current.quantity - qty;
      if (nextQuantity < 0) throw badRequest(`Estoque insuficiente. ${current.name} possui apenas ${current.quantity} unidades`);
      await client.query("UPDATE products SET quantity = $1 WHERE id = $2", [nextQuantity, targetId]);
      const movementResult = await client.query(
        "INSERT INTO stock_movements (product_id, type, quantity, reason, source) VALUES ($1,$2,$3,$4,$5) RETURNING *",
        [targetId, movementType, qty, reason || "", source]
      );
      await client.query("COMMIT");
      const updated = enrichProduct({ ...current, quantity: nextQuantity });
      return { product: updated, movement: { ...movementResult.rows[0], product_name: current.name } };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  const current = memory.products.find((item) => item.id === targetId);
  if (!current) throw notFound();
  // ATENCAO: este trecho precisa continuar sincrono (sem await entre leitura e escrita)
  // para nao permitir que duas requisicoes simultaneas corrompam o saldo.
  const nextQuantity = movementType === "entrada" ? current.quantity + qty : current.quantity - qty;
  if (nextQuantity < 0) throw badRequest(`Estoque insuficiente. ${current.name} possui apenas ${current.quantity} unidades`);
  current.quantity = nextQuantity;
  const movement = addMemoryMovement(current, movementType, qty, reason, source);
  return { product: enrichProduct(current), movement };
}

async function listMovements({ product_id, type, limit = 50 } = {}) {
  const max = Math.min(Math.max(Number(limit) || 50, 1), 500);
  if (db.usingPostgres()) {
    const conditions = [];
    const values = [];
    if (product_id) {
      values.push(Number(product_id));
      conditions.push(`m.product_id = $${values.length}`);
    }
    if (type) {
      values.push(normalizeType(type));
      conditions.push(`m.type = $${values.length}`);
    }
    values.push(max);
    const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
    const result = await db.query(
      `SELECT m.*, p.name AS product_name, p.sku
         FROM stock_movements m
         JOIN products p ON p.id = m.product_id
         ${where}
         ORDER BY m.id DESC
         LIMIT $${values.length}`,
      values
    );
    return result.rows;
  }
  const memoryType = type ? normalizeType(type) : null;
  return memory.movements
    .filter((movement) => (!product_id || movement.product_id === Number(product_id)) && (!memoryType || movement.type === memoryType))
    .slice()
    .reverse()
    .slice(0, max);
}

/* ------------------------------------------------------------------ */
/* Alertas e relatorios                                                */
/* ------------------------------------------------------------------ */

function buildAlerts(products) {
  const lowStock = products.filter((product) => product.needs_replenishment);
  return lowStock
    .slice()
    .sort((a, b) => a.quantity / Math.max(a.min_quantity, 1) - b.quantity / Math.max(b.min_quantity, 1))
    .map((product) => ({
      id: `alerta-${product.id}`,
      product_id: product.id,
      product: product.name,
      sku: product.sku,
      quantity: product.quantity,
      min_quantity: product.min_quantity,
      suggested_replenishment: product.suggested_replenishment,
      severity: product.quantity === 0 ? "sem_estoque" : "reposicao",
      message:
        product.quantity === 0
          ? `${product.name} esta sem estoque. Repor ${product.suggested_replenishment} unidades.`
          : `${product.name} esta abaixo do minimo (${product.quantity}/${product.min_quantity}). Repor ${product.suggested_replenishment} unidades.`,
      created_at: new Date().toISOString()
    }));
}

async function listAlerts() {
  return buildAlerts(await listProducts());
}

async function getReport() {
  const products = await listProducts();
  const movements = await listMovements({ limit: 500 });
  const now = Date.now();
  const since30 = movements.filter((movement) => now - new Date(movement.created_at).getTime() <= 30 * 86400000);
  const byCategory = {};
  for (const product of products) {
    const key = product.category || "Geral";
    byCategory[key] = byCategory[key] || { category: key, products: 0, items: 0, value: 0 };
    byCategory[key].products += 1;
    byCategory[key].items += product.quantity;
    byCategory[key].value = Math.round((byCategory[key].value + product.stock_value) * 100) / 100;
  }
  const lowStock = products.filter((product) => product.needs_replenishment);
  const entries = since30.filter((movement) => movement.type === "entrada");
  const exits = since30.filter((movement) => movement.type === "saida");

  return {
    generated_at: new Date().toISOString(),
    total_products: products.length,
    total_items: products.reduce((sum, product) => sum + product.quantity, 0),
    total_stock_value: Math.round(products.reduce((sum, product) => sum + product.stock_value, 0) * 100) / 100,
    low_stock_count: lowStock.length,
    out_of_stock_count: products.filter((product) => product.quantity === 0).length,
    categories: Object.values(byCategory).sort((a, b) => b.items - a.items),
    period_days: 30,
    entries_30d: entries.reduce((sum, movement) => sum + movement.quantity, 0),
    exits_30d: exits.reduce((sum, movement) => sum + movement.quantity, 0),
    movements_30d: since30.length,
    top_moved: movements
      .reduce((acc, movement) => {
        const key = movement.product_name || movement.sku;
        acc[key] = acc[key] || { product: key, quantity: 0, movements: 0 };
        acc[key].quantity += movement.quantity;
        acc[key].movements += 1;
        return acc;
      }, {}),
    latest_movements: movements.slice(0, 10),
    low_stock: lowStock.map((product) => ({
      id: product.id,
      name: product.name,
      sku: product.sku,
      quantity: product.quantity,
      min_quantity: product.min_quantity,
      suggested_replenishment: product.suggested_replenishment
    }))
  };
}

/* ------------------------------------------------------------------ */
/* Inicializacao do PostgreSQL                                         */
/* ------------------------------------------------------------------ */

async function initDatabase() {
  if (!db.usingPostgres()) return { database: "memoria" };
  await db.query(`
    CREATE TABLE IF NOT EXISTS products (
      id SERIAL PRIMARY KEY,
      name VARCHAR(120) NOT NULL,
      sku VARCHAR(40) UNIQUE NOT NULL,
      category VARCHAR(60) DEFAULT 'Geral',
      location VARCHAR(60) DEFAULT '',
      quantity INTEGER NOT NULL DEFAULT 0 CHECK (quantity >= 0),
      min_quantity INTEGER NOT NULL DEFAULT 0 CHECK (min_quantity >= 0),
      price NUMERIC(12,2) NOT NULL DEFAULT 0,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )
  `);
  await db.query(`ALTER TABLE products ADD COLUMN IF NOT EXISTS category VARCHAR(60) DEFAULT 'Geral'`);
  await db.query(`ALTER TABLE products ADD COLUMN IF NOT EXISTS location VARCHAR(60) DEFAULT ''`);
  await db.query(`ALTER TABLE products ADD COLUMN IF NOT EXISTS created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP`);
  await db.query(`
    CREATE TABLE IF NOT EXISTS stock_movements (
      id SERIAL PRIMARY KEY,
      product_id INTEGER NOT NULL REFERENCES products(id),
      type VARCHAR(10) NOT NULL CHECK (type IN ('entrada', 'saida')),
      quantity INTEGER NOT NULL CHECK (quantity > 0),
      reason VARCHAR(180) DEFAULT '',
      source VARCHAR(20) DEFAULT 'interface',
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )
  `);
  await db.query(`ALTER TABLE stock_movements ADD COLUMN IF NOT EXISTS reason VARCHAR(180) DEFAULT ''`);
  await db.query(`ALTER TABLE stock_movements ADD COLUMN IF NOT EXISTS source VARCHAR(20) DEFAULT 'interface'`);
  const count = await db.query("SELECT COUNT(*)::int AS count FROM products");
  if (count.rows[0].count === 0) {
    for (const product of SEED_PRODUCTS) {
      const inserted = await db.query(
        "INSERT INTO products (name, sku, category, location, quantity, min_quantity, price) VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (sku) DO NOTHING RETURNING id",
        [product.name, product.sku, product.category, product.location, product.quantity, product.min_quantity, product.price]
      );
      if (inserted.rows.length) {
        await db.query(
          "INSERT INTO stock_movements (product_id, type, quantity, reason, source) VALUES ($1,'entrada',$2,'Carga inicial do seed','sistema')",
          [inserted.rows[0].id, product.quantity]
        );
      }
    }
    for (const seed of SEED_MOVEMENTS) {
      await db.query(
        `INSERT INTO stock_movements (product_id, type, quantity, reason, source, created_at)
         SELECT id, $2, $3, $4, 'sistema', NOW() - ($5 || ' days')::interval FROM products WHERE sku = $1`,
        [seed.sku, seed.type, seed.quantity, seed.reason, seed.days]
      );
    }
  }
  return { database: "postgresql" };
}

module.exports = {
  listProducts,
  getProduct,
  findProduct,
  createProduct,
  updateProduct,
  deleteProduct,
  registerMovement,
  listMovements,
  listAlerts,
  getReport,
  initDatabase,
  buildAlerts,
  normalizeType,
  enrichProduct,
  resetMemory: () => Object.assign(memory, createMemoryState())
};
