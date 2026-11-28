const productsTable = document.querySelector("#products");
const summary = document.querySelector("#summary");
const statusElement = document.querySelector("#status");
const productSelect = document.querySelector("#product-select");

async function api(path, options) {
  const response = await fetch(path, { ...options, headers: { "Content-Type": "application/json", ...(options?.headers || {}) } });
  const body = await response.json();
  if (!response.ok) throw new Error(body.error || "Erro na API");
  return body;
}

async function load() {
  try {
    const [health, products, report] = await Promise.all([api("/api/health"), api("/api/products"), api("/api/report")]);
    statusElement.textContent = `API ativa - ${health.database}`;
    summary.innerHTML = `
      <div class="card"><span>Produtos</span><strong>${report.total_products}</strong></div>
      <div class="card"><span>Itens em estoque</span><strong>${report.total_items}</strong></div>
      <div class="card"><span>Reposicao necessaria</span><strong class="${report.low_stock_count ? "low" : ""}">${report.low_stock_count}</strong></div>`;
    productsTable.innerHTML = products.map((product) => `
      <tr><td>${escapeHtml(product.name)}</td><td>${escapeHtml(product.sku)}</td>
      <td class="${Number(product.quantity) < Number(product.min_quantity) ? "low" : ""}">${product.quantity}</td>
      <td>${product.min_quantity}</td><td>R$ ${Number(product.price).toLocaleString("pt-BR", { minimumFractionDigits: 2 })}</td></tr>`).join("");
    productSelect.innerHTML = products.map((product) => `<option value="${product.id}">${escapeHtml(product.name)} (${product.quantity})</option>`).join("");
  } catch (_error) {
    statusElement.textContent = "API indisponivel";
    statusElement.style.color = "var(--danger)";
  }
}

function escapeHtml(value) {
  const element = document.createElement("span");
  element.textContent = value ?? "";
  return element.innerHTML;
}

document.querySelector("#refresh").addEventListener("click", load);
document.querySelector("#chat-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const input = document.querySelector("#chat-input");
  const message = input.value.trim();
  if (!message) return;
  const messages = document.querySelector("#messages");
  messages.insertAdjacentHTML("beforeend", `<div class="message user">${escapeHtml(message)}</div>`);
  input.value = "";
  try {
    const result = await api("/api/agent/chat", { method: "POST", body: JSON.stringify({ message }) });
    messages.insertAdjacentHTML("beforeend", `<div class="message bot">${escapeHtml(result.reply)}</div>`);
    await load();
  } catch (error) {
    messages.insertAdjacentHTML("beforeend", `<div class="message bot">${escapeHtml(error.message)}</div>`);
  }
  messages.scrollTop = messages.scrollHeight;
});
document.querySelector("#movement-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  try {
    await api("/api/movements", { method: "POST", body: JSON.stringify({
      product_id: Number(document.querySelector("#product-select").value),
      type: document.querySelector("#movement-type").value,
      quantity: Number(document.querySelector("#movement-quantity").value)
    }) });
    await load();
  } catch (error) { alert(error.message); }
});
load();
