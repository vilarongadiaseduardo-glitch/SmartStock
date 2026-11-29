/* =================================================================
   SmartStock — Front-end (SPA em JavaScript puro)
   ================================================================= */

const state = {
  products: [],
  alerts: [],
  report: null,
  movements: [],
  agentStatus: null,
  filters: { search: "", status: "", category: "" },
  movementType: "entrada",
  lastUpdate: null
};

const $ = (selector, scope = document) => scope.querySelector(selector);
const $$ = (selector, scope = document) => [...scope.querySelectorAll(selector)];

/* ---------------------------------------------------------------- */
/* Utilitários                                                       */
/* ---------------------------------------------------------------- */
const brl = (value) =>
  Number(value || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const num = (value) => Number(value || 0).toLocaleString("pt-BR");
const escapeHtml = (value) => {
  const div = document.createElement("div");
  div.textContent = value ?? "";
  return div.innerHTML;
};
const initials = (name) =>
  String(name || "?")
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0].toUpperCase())
    .join("");
const formatDate = (value) => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "2-digit", hour: "2-digit", minute: "2-digit" });
};
const STATUS_LABEL = { disponivel: "Disponível", critico: "Abaixo do mínimo", sem_estoque: "Sem estoque" };
const DATABASE_LABEL = { postgresql: "PostgreSQL", memoria: "memória", postgresql_indisponivel: "PostgreSQL indisponível" };

async function api(path, options = {}) {
  const response = await fetch(path, {
    ...options,
    headers: { "Content-Type": "application/json", ...(options.headers || {}) }
  });
  const text = await response.text();
  let body = {};
  try {
    body = text ? JSON.parse(text) : {};
  } catch (_error) {
    body = { error: text };
  }
  if (!response.ok) throw new Error(body.error || body.message || `Erro ${response.status}`);
  return body;
}

// Contador: varias operacoes simultaneas nao devem "apagar" a barra umas das outras
let loadingCount = 0;
let loadingTimer;
function setLoading(active) {
  const bar = $("#loading-bar");
  loadingCount = Math.max(0, loadingCount + (active ? 1 : -1));
  clearTimeout(loadingTimer);
  if (loadingCount > 0) {
    bar.style.width = "35%";
    bar.classList.add("active");
  } else {
    bar.style.width = "100%";
    loadingTimer = setTimeout(() => {
      bar.classList.remove("active");
      bar.style.width = "0";
    }, 250);
  }
}

function toast(message, type = "info") {
  const stack = $("#toasts");
  const element = document.createElement("div");
  element.className = `toast ${type}`;
  element.innerHTML = `<i></i><span>${escapeHtml(message)}</span>`;
  stack.appendChild(element);
  setTimeout(() => {
    element.style.opacity = "0";
    element.style.transform = "translateY(6px)";
    element.style.transition = "all .25s ease";
    setTimeout(() => element.remove(), 260);
  }, 3800);
}

/* ---------------------------------------------------------------- */
/* Navegação                                                         */
/* ---------------------------------------------------------------- */
function navigate(view) {
  $$(".view").forEach((section) => section.classList.toggle("active", section.id === `view-${view}`));
  $$(".nav-item").forEach((item) => item.classList.toggle("active", item.dataset.view === view));
  $("#sidebar").classList.remove("open");
  if (location.hash !== `#${view}`) history.replaceState(null, "", `#${view}`);
  window.scrollTo({ top: 0, behavior: "smooth" });
}

document.addEventListener("click", (event) => {
  const target = event.target.closest("[data-view]");
  if (target) {
    event.preventDefault();
    navigate(target.dataset.view);
  }
});

$("#menu-toggle").addEventListener("click", () => $("#sidebar").classList.toggle("open"));

/* ---------------------------------------------------------------- */
/* Carregamento de dados                                             */
/* ---------------------------------------------------------------- */
// Evita requisicoes sobrepostas quando o refresh automatico coincide com uma acao.
// Se uma atualizacao for pedida durante outra, ela e repetida ao final.
let loading = false;
let reloadPending = false;
async function loadAll() {
  if (loading) {
    reloadPending = true;
    return;
  }
  loading = true;
  reloadPending = false;
  setLoading(true);
  try {
    const [dashboard, health, agentStatus, movements] = await Promise.all([
      api("/api/dashboard"),
      api("/api/health"),
      api("/api/agent/status"),
      api("/api/movements?limit=100")
    ]);
    state.report = dashboard.report;
    state.alerts = dashboard.alerts;
    state.products = dashboard.products;
    state.movements = movements;
    state.agentStatus = agentStatus;
    state.lastUpdate = new Date();
    state.health = health;

    renderStatus(health, agentStatus);
    renderAll();
  } catch (error) {
    $("#api-status").className = "status-pill error";
    $("#api-status").innerHTML = "<i></i> API indisponível";
    toast(`Falha ao carregar dados: ${error.message}`, "error");
  } finally {
    loading = false;
    setLoading(false);
    if (reloadPending) {
      reloadPending = false;
      loadAll();
    }
  }
}

function renderAll() {
  renderKpis();
  renderDashboard();
  renderProducts();
  renderMovements();
  renderAlerts();
  renderReport();
  renderAgentSidebar();
  fillProductSelects();
}

// Atualização parcial apenas de produtos/alertas (mais leve que recarregar tudo)
async function syncStock() {
  try {
    const products = await api("/api/products");
    state.products = products;
    state.alerts = products
      .filter((product) => product.needs_replenishment)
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
    if (state.report) {
      state.report.total_products = products.length;
      state.report.total_items = products.reduce((sum, product) => sum + product.quantity, 0);
      state.report.total_stock_value = Math.round(products.reduce((sum, product) => sum + product.stock_value, 0) * 100) / 100;
      state.report.low_stock_count = state.alerts.length;
      state.report.out_of_stock_count = products.filter((product) => product.quantity === 0).length;
    }
    renderKpis();
    renderDashboard();
    renderProducts();
    renderAlerts();
    fillProductSelects();
    // A tela de movimentações mostra o histórico: mantém sincronizado com o servidor
    const [movements, report] = await Promise.all([
      api("/api/movements?limit=100"),
      api("/api/report")
    ]);
    state.movements = movements;
    state.report = report;
    renderMovements();
    renderReport();
    renderKpis();
    renderDashboard();
  } catch (error) {
    toast(`Falha ao atualizar estoque: ${error.message}`, "error");
  }
}

function renderStatus(health, agentStatus) {
  const databaseOk = health.database !== "postgresql_indisponivel";
  $("#api-status").className = `status-pill ${databaseOk ? "ok" : "error"}`;
  $("#api-status").innerHTML = `<i></i> ${databaseOk ? "API online" : "API online · banco indisponível"} · ${DATABASE_LABEL[health.database] || health.database}`;

  const n8nOk = Boolean(agentStatus.n8n_webhook);
  $("#n8n-dot").className = n8nOk ? "ok" : "warn";
  $("#n8n-status").textContent = n8nOk ? "webhook configurado" : "não configurado";
  $("#svc-db").className = `dot ${health.database === "postgresql" ? "ok" : health.database === "memoria" ? "warn" : "error"}`;
  $("#svc-db").textContent = DATABASE_LABEL[health.database] || health.database;
  $("#svc-ia").className = `dot ${agentStatus.provider === "openai" ? "ok" : "warn"}`;
  $("#svc-ia").textContent = agentStatus.provider === "openai" ? agentStatus.model : "motor de regras";
  $("#svc-n8n").className = `dot ${n8nOk ? "ok" : "warn"}`;
  $("#svc-n8n").textContent = n8nOk ? "configurado" : "não configurado";

  $("#agent-provider").textContent = agentStatus.provider === "openai" ? "OpenAI" : "Motor de regras";
  $("#agent-model").textContent = agentStatus.model;
  $("#chat-subtitle").textContent = `online · ${agentStatus.n8n_webhook ? "n8n + API REST" : "API REST"}`;
}

/* ---------------------------------------------------------------- */
/* Dashboard                                                         */
/* ---------------------------------------------------------------- */
function renderKpis() {
  const report = state.report;
  if (!report) return;
  $("#kpi-products").textContent = num(report.total_products);
  $("#kpi-products-sub").textContent = `${report.categories.length} categorias`;
  $("#kpi-items").textContent = num(report.total_items);
  $("#kpi-items-sub").textContent = "unidades disponíveis";
  $("#kpi-value").textContent = brl(report.total_stock_value);
  $("#kpi-value-sub").textContent = "custo total em estoque";
  $("#kpi-alerts").textContent = num(report.low_stock_count);
  const sub = $("#kpi-alerts-sub");
  sub.textContent = report.low_stock_count ? "reposição recomendada" : "tudo em ordem";
  sub.className = report.low_stock_count ? "danger" : "";
  $("#nav-products-count").textContent = report.total_products;
  $("#nav-alerts-count").textContent = state.alerts.length;
  $("#last-update").textContent = `Atualizado ${new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}`;
}

function renderDashboard() {
  const report = state.report;
  if (!report) return;
  const max = Math.max(...report.categories.map((category) => category.items), 1);
  $("#category-chart").innerHTML = report.categories.length
    ? report.categories
      .map(
        (category) => `
        <div class="bar-row">
          <span class="bar-label" title="${escapeHtml(category.category)}">${escapeHtml(category.category)}</span>
          <div class="bar-track"><div class="bar-fill" style="width:${(category.items / max) * 100}%"></div></div>
          <span class="bar-value">${num(category.items)} un.</span>
        </div>`
      )
      .join("")
    : '<p class="empty-state">Nenhum produto cadastrado.</p>';

  $("#flow-in").textContent = `${num(report.entries_30d)} un.`;
  $("#flow-out").textContent = `${num(report.exits_30d)} un.`;
  $("#flow-count").textContent = num(report.movements_30d);
  $("#flow-zero").textContent = num(report.out_of_stock_count);

  const alerts = state.alerts || [];
  $("#dashboard-alerts").innerHTML = alerts.length
    ? alerts
      .slice(0, 5)
      .map(
        (alert) => `
        <li>
          <span class="alert-sev ${alert.severity}">${alert.quantity}</span>
          <div class="info"><strong>${escapeHtml(alert.product)}</strong>
            <small>${escapeHtml(alert.sku)} · mínimo ${alert.min_quantity} · repor ${alert.suggested_replenishment}</small></div>
          <button class="btn btn-sm btn-ghost" data-replenish="${alert.product_id}" data-name="${escapeHtml(alert.product)}" data-qty="${alert.suggested_replenishment}">Repor</button>
        </li>`
      )
      .join("")
    : '<li class="empty-state">Nenhum alerta. Todo o estoque está acima do mínimo.</li>';

  const flow = (state.report.latest_movements || []).slice(0, 8);
  $("#dashboard-movements").innerHTML = flow.length
    ? flow
      .map(
        (movement) => `
        <li>
          <span class="t-dot ${movement.type}">${movement.type === "entrada" ? "↑" : "↓"}</span>
          <div class="info"><strong>${escapeHtml(movement.product_name)}</strong>
            <small>${formatDate(movement.created_at)} · ${movement.type === "entrada" ? "Entrada" : "Saída"}${movement.reason ? ` · ${escapeHtml(movement.reason)}` : ""}</small></div>
          <span class="qty ${movement.type}">${movement.type === "entrada" ? "+" : "−"}${movement.quantity}</span>
        </li>`
      )
      .join("")
    : '<li class="empty-state">Nenhuma movimentação registrada.</li>';
}

/* ---------------------------------------------------------------- */
/* Produtos                                                          */
/* ---------------------------------------------------------------- */
function renderProducts() {
  const { search, status, category } = state.filters;
  const term = search.trim().toLowerCase();
  const filtered = state.products.filter(
    (product) =>
      (!term ||
        product.name.toLowerCase().includes(term) ||
        product.sku.toLowerCase().includes(term) ||
        String(product.category || "").toLowerCase().includes(term)) &&
      (!status || product.status === status) &&
      (!category || product.category === category)
  );

  $("#products-tbody").innerHTML = filtered.length
    ? filtered
      .map(
        (product) => `
      <tr>
        <td>
          <div class="product-cell">
            <span class="product-avatar">${escapeHtml(initials(product.name))}</span>
            <div><strong>${escapeHtml(product.name)}</strong><small>${escapeHtml(product.location || "sem localização")}</small></div>
          </div>
        </td>
        <td><code>${escapeHtml(product.sku)}</code></td>
        <td>${escapeHtml(product.category || "Geral")}</td>
        <td class="num"><strong>${num(product.quantity)}</strong></td>
        <td class="num">${num(product.min_quantity)}</td>
        <td class="num">${brl(product.price)}</td>
        <td class="num">${brl(product.stock_value)}</td>
        <td><span class="status ${product.status}">${STATUS_LABEL[product.status]}</span></td>
        <td>
          <div class="row-actions">
            <button title="Movimentar" data-move="${product.id}">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M7 17V7m0 0L3 11m4-4l4 4"/><path d="M17 7v10m0 0l4-4m-4 4l-4-4"/></svg></button>
            <button title="Editar" data-edit="${product.id}">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 013 3L7 19l-4 1 1-4 12.5-12.5z"/></svg></button>
            <button title="Excluir" data-delete="${product.id}">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14"/></svg></button>
          </div>
        </td>
      </tr>`
      )
      .join("")
    : '<tr><td colspan="9"><p class="empty-state">Nenhum produto encontrado com os filtros atuais.</p></td></tr>';

  $("#products-count").textContent = `${filtered.length} de ${state.products.length} produtos`;

  const categories = [...new Set(state.products.map((product) => product.category || "Geral"))].sort();
  const currentCategory = $("#filter-category").value;
  $("#filter-category").innerHTML =
    '<option value="">Todas as categorias</option>' +
    categories.map((item) => `<option value="${escapeHtml(item)}">${escapeHtml(item)}</option>`).join("");
  $("#filter-category").value = currentCategory;
  $("#category-options").innerHTML = categories.map((item) => `<option value="${escapeHtml(item)}">`).join("");
}

/* ---------------------------------------------------------------- */
/* Movimentações                                                     */
/* ---------------------------------------------------------------- */
const TYPE_LABEL = { entrada: "Entrada", saida: "Saída" };

function renderMovements() {
  const filter = $("#movement-filter-type")?.value || "";
  const list = state.movements.filter((movement) => !filter || movement.type === filter);
  $("#movements-tbody").innerHTML = list.length
    ? list
      .slice(0, 60)
      .map(
        (movement) => `
      <tr>
        <td>${formatDate(movement.created_at)}</td>
        <td><strong>${escapeHtml(movement.product_name)}</strong><br><code>${escapeHtml(movement.sku || "")}</code></td>
        <td><span class="status ${movement.type}">${TYPE_LABEL[movement.type]}</span></td>
        <td class="num"><strong>${movement.type === "entrada" ? "+" : "−"}${num(movement.quantity)}</strong></td>
        <td><span class="badge">${escapeHtml(movement.source || "interface")}</span></td>
        <td>${escapeHtml(movement.reason || "—")}</td>
      </tr>`
      )
      .join("")
    : '<tr><td colspan="6"><p class="empty-state">Nenhuma movimentação registrada.</p></td></tr>';
}

function fillProductSelects() {
  const select = $("#movement-product");
  if (!select) return;
  // Não recria as opções enquanto o usuário usa o seletor (o refresh de 60s fecharia a lista)
  if (select.dataset.busy === "1") {
    updateMovementHint();
    return;
  }
  const current = select.value;
  const html = state.products
    .map(
      (product) =>
        `<option value="${product.id}">${escapeHtml(product.name)} — ${num(product.quantity)} un. em estoque</option>`
    )
    .join("");
  if (select.innerHTML === html) {
    updateMovementHint();
    return;
  }
  select.innerHTML = html;
  if (current && state.products.some((product) => String(product.id) === current)) select.value = current;
  updateMovementHint();
}

function updateMovementHint() {
  const product = state.products.find((item) => String(item.id) === $("#movement-product").value);
  const hint = $("#movement-hint");
  if (!product) {
    hint.textContent = "Selecione um produto.";
    return;
  }
  const deficit = product.quantity - product.min_quantity;
  hint.textContent = `${product.name}: saldo atual ${num(product.quantity)} un. (mínimo ${product.min_quantity}). ${deficit < 0 ? `Faltam ${Math.abs(deficit)} un. para o mínimo.` : "Estoque acima do mínimo."
    }`;
}

/* ---------------------------------------------------------------- */
/* Alertas                                                           */
/* ---------------------------------------------------------------- */
function renderAlerts() {
  $("#alerts-total").textContent = `${state.alerts.length} alerta${state.alerts.length === 1 ? "" : "s"}`;
  $("#alerts-grid").innerHTML = state.alerts.length
    ? state.alerts
      .map(
        (alert) => `
      <article class="card alert-card">
        <div class="alert-card-top">
          <span class="alert-sev ${alert.severity}">${alert.severity === "sem_estoque" ? "!" : "↓"}</span>
          <div><h3>${escapeHtml(alert.product)}</h3><small>${escapeHtml(alert.sku)} · gerado em ${formatDate(alert.created_at)}</small></div>
        </div>
        <div class="alert-stats">
          <div><small>Saldo</small><strong class="danger">${num(alert.quantity)}</strong></div>
          <div><small>Mínimo</small><strong>${num(alert.min_quantity)}</strong></div>
          <div><small>Repor</small><strong>${num(alert.suggested_replenishment)}</strong></div>
        </div>
        <p class="alert-message">${escapeHtml(alert.message)}</p>
        <button class="btn btn-primary btn-sm" data-replenish="${alert.product_id}" data-name="${escapeHtml(alert.product)}" data-qty="${alert.suggested_replenishment}">Registrar reposição</button>
      </article>`
      )
      .join("")
    : '<article class="card"><p class="empty-state">Nenhum produto abaixo do estoque mínimo. 🎉</p></article>';
}

/* ---------------------------------------------------------------- */
/* Relatórios                                                        */
/* ---------------------------------------------------------------- */
function renderReport() {
  const report = state.report;
  if (!report) return;
  $("#report-summary").innerHTML = `
    <div class="kpi"><span>Produtos</span><strong>${num(report.total_products)}</strong></div>
    <div class="kpi"><span>Unidades</span><strong>${num(report.total_items)}</strong></div>
    <div class="kpi"><span>Valor total</span><strong>${brl(report.total_stock_value)}</strong></div>
    <div class="kpi"><span>Abaixo do mínimo</span><strong>${num(report.low_stock_count)}</strong></div>
    <div class="kpi"><span>Sem estoque</span><strong>${num(report.out_of_stock_count)}</strong></div>`;

  $("#report-categories").innerHTML = report.categories.length
    ? report.categories
      .map(
        (category) => `
      <tr><td>${escapeHtml(category.category)}</td><td class="num">${num(category.products)}</td>
      <td class="num">${num(category.items)}</td><td class="num">${brl(category.value)}</td></tr>`
      )
      .join("")
    : '<tr><td colspan="4"><p class="empty-state">Sem dados.</p></td></tr>';

  $("#report-low-stock").innerHTML = report.low_stock.length
    ? report.low_stock
      .map(
        (product) => `
      <tr><td><strong>${escapeHtml(product.name)}</strong><br><code>${escapeHtml(product.sku)}</code></td>
      <td class="num">${num(product.quantity)}</td><td class="num">${num(product.min_quantity)}</td>
      <td class="num"><strong>${num(product.suggested_replenishment)}</strong></td></tr>`
      )
      .join("")
    : '<tr><td colspan="4"><p class="empty-state">Nenhum produto crítico.</p></td></tr>';

  $("#report-movements").innerHTML = (report.latest_movements || []).length
    ? report.latest_movements
      .slice(0, 10)
      .map(
        (movement) => `
      <tr><td>${formatDate(movement.created_at)}</td><td>${escapeHtml(movement.product_name)}</td>
      <td><span class="status ${movement.type}">${TYPE_LABEL[movement.type]}</span></td>
      <td class="num">${num(movement.quantity)}</td><td><span class="badge">${escapeHtml(movement.source || "interface")}</span></td></tr>`
      )
      .join("")
    : '<tr><td colspan="5"><p class="empty-state">Sem movimentações.</p></td></tr>';
}

/* ---------------------------------------------------------------- */
/* Agente — painel lateral                                           */
/* ---------------------------------------------------------------- */
function renderAgentSidebar() {
  const tools = state.agentStatus?.tools || [];
  $("#tool-list").innerHTML = tools.length
    ? tools.map((tool) => `<li>${escapeHtml(tool.replace(/_/g, " "))}</li>`).join("")
    : '<li>Nenhuma ferramenta registrada</li>';
}

/* ---------------------------------------------------------------- */
/* Chat do agente                                                    */
/* ---------------------------------------------------------------- */
const chatMessages = $("#chat-messages");

function appendMessage(role, text, meta) {
  const element = document.createElement("div");
  element.className = `msg ${role}`;
  element.innerHTML = `<p>${escapeHtml(text)}</p>${meta ? `<div class="msg-meta">${meta.map((item) => `<span>${escapeHtml(item)}</span>`).join("")}</div>` : ""
    }`;
  chatMessages.appendChild(element);
  chatMessages.scrollTop = chatMessages.scrollHeight;
  return element;
}

function appendTyping() {
  const element = document.createElement("div");
  element.className = "msg bot";
  element.innerHTML = '<span class="msg-typing"><i></i><i></i><i></i></span>';
  chatMessages.appendChild(element);
  chatMessages.scrollTop = chatMessages.scrollHeight;
  return element;
}

async function sendChat(message) {
  const text = message.trim();
  if (!text) return;
  appendMessage("user", text);
  const typing = appendTyping();
  $("#chat-input").disabled = true;
  try {
    const result = await api("/api/agent/chat", { method: "POST", body: JSON.stringify({ message: text }) });
    typing.remove();
    const meta = [result.source === "openai" ? "IA" : "regras"];
    if (result.tool_calls?.length) meta.push(...result.tool_calls.map((call) => `tool: ${call.name}`));
    appendMessage("bot", result.reply, meta);
    if (result.tool_calls?.length || /registrad|atualizad|excluid/.test(result.reply)) syncStock();
  } catch (error) {
    typing.remove();
    appendMessage("bot", `⚠️ ${error.message}`);
  } finally {
    $("#chat-input").disabled = false;
    $("#chat-input").focus();
  }
}

$("#chat-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const input = $("#chat-input");
  const value = input.value;
  input.value = "";
  sendChat(value);
});

$("#chat-suggestions").addEventListener("click", (event) => {
  const button = event.target.closest("[data-prompt]");
  if (button) sendChat(button.dataset.prompt);
});

/* ---------------------------------------------------------------- */
/* Modal de produto                                                  */
/* ---------------------------------------------------------------- */
const productModal = $("#product-modal");

function openProductModal(product) {
  $("#product-error").textContent = "";
  $("#modal-title").textContent = product ? "Editar produto" : "Novo produto";
  $("#product-id").value = product?.id || "";
  $("#product-name").value = product?.name || "";
  $("#product-sku").value = product?.sku || "";
  $("#product-category").value = product?.category || "";
  $("#product-location").value = product?.location || "";
  $("#product-quantity").value = product?.quantity ?? 0;
  $("#product-quantity").disabled = Boolean(product);
  $("#product-min").value = product?.min_quantity ?? 0;
  $("#product-price").value = product?.price ?? 0;
  productModal.classList.add("open");
  setTimeout(() => $("#product-name").focus(), 60);
}

function closeModals() {
  $$(".modal-backdrop").forEach((modal) => modal.classList.remove("open"));
}

$("#product-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const id = $("#product-id").value;
  const payload = {
    name: $("#product-name").value.trim(),
    sku: $("#product-sku").value.trim(),
    category: $("#product-category").value.trim() || "Geral",
    location: $("#product-location").value.trim(),
    min_quantity: Number($("#product-min").value || 0),
    price: Number($("#product-price").value || 0)
  };
  if (!id) payload.quantity = Number($("#product-quantity").value || 0);
  try {
    setLoading(true);
    if (id) {
      await api(`/api/products/${id}`, { method: "PUT", body: JSON.stringify(payload) });
      toast("Produto atualizado com sucesso.", "success");
    } else {
      await api("/api/products", { method: "POST", body: JSON.stringify(payload) });
      toast("Produto cadastrado com sucesso.", "success");
    }
    closeModals();
    await loadAll();
  } catch (error) {
    $("#product-error").textContent = error.message;
  } finally {
    setLoading(false);
  }
});

/* ---------------------------------------------------------------- */
/* Modal de reposição rápida                                         */
/* ---------------------------------------------------------------- */
const quickModal = $("#quick-movement-modal");

function openQuickMovement(productId, name, quantity) {
  $("#quick-product-id").value = productId;
  $("#quick-product-label").textContent = `Entrada de estoque para ${name}.`;
  $("#quick-quantity").value = quantity || 1;
  quickModal.classList.add("open");
  setTimeout(() => $("#quick-quantity").select(), 60);
}

$("#quick-movement-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  try {
    setLoading(true);
    await api("/api/movements", {
      method: "POST",
      body: JSON.stringify({
        product_id: Number($("#quick-product-id").value),
        type: "entrada",
        quantity: Number($("#quick-quantity").value),
        reason: $("#quick-reason").value || "Reposição"
      })
    });
    closeModals();
    toast("Entrada registrada.", "success");
    await loadAll();
  } catch (error) {
    toast(error.message, "error");
  } finally {
    setLoading(false);
  }
});

/* ---------------------------------------------------------------- */
/* Delegação de eventos (tabela, alertas, modais)                    */
/* ---------------------------------------------------------------- */
document.addEventListener("click", async (event) => {
  const edit = event.target.closest("[data-edit]");
  if (edit) {
    openProductModal(state.products.find((product) => String(product.id) === edit.dataset.edit));
    return;
  }

  const move = event.target.closest("[data-move]");
  if (move) {
    navigate("movements");
    $("#movement-product").value = move.dataset.move;
    updateMovementHint();
    return;
  }

  const del = event.target.closest("[data-delete]");
  if (del) {
    const product = state.products.find((item) => String(item.id) === del.dataset.delete);
    if (product && confirm(`Excluir "${product.name}"? As movimentações do produto também serão removidas.`)) {
      try {
        setLoading(true);
        await api(`/api/products/${product.id}`, { method: "DELETE" });
        toast("Produto excluído.", "success");
        await loadAll();
      } catch (error) {
        toast(error.message, "error");
      } finally {
        setLoading(false);
      }
    }
    return;
  }

  const replenish = event.target.closest("[data-replenish]");
  if (replenish) {
    openQuickMovement(replenish.dataset.replenish, replenish.dataset.name, Number(replenish.dataset.qty));
    return;
  }

  if (event.target.closest("[data-close-modal]") || event.target.classList.contains("modal-backdrop")) {
    closeModals();
  }
});

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") closeModals();
});

/* ---------------------------------------------------------------- */
/* Formulário de movimentação                                        */
/* ---------------------------------------------------------------- */
$("#movement-type-toggle").addEventListener("click", (event) => {
  const button = event.target.closest("[data-type]");
  if (!button) return;
  state.movementType = button.dataset.type;
  $$("#movement-type-toggle button").forEach((item) => item.classList.toggle("active", item === button));
});

$("#movement-product").addEventListener("change", updateMovementHint);
// Enquanto a lista do seletor estiver aberta, o refresh automático não recria as opções
$("#movement-product").addEventListener("focus", (event) => {
  event.target.dataset.busy = "1";
});
$("#movement-product").addEventListener("blur", (event) => {
  delete event.target.dataset.busy;
});

$("#movement-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const payload = {
    product_id: Number($("#movement-product").value),
    type: state.movementType,
    quantity: Number($("#movement-quantity").value),
    reason: $("#movement-reason").value.trim() || (state.movementType === "entrada" ? "Entrada manual" : "Saída manual")
  };
  try {
    setLoading(true);
    const result = await api("/api/movements", { method: "POST", body: JSON.stringify(payload) });
    toast(
      `${TYPE_LABEL[payload.type]} de ${payload.quantity} un. registrada. ${result.product.name} agora tem ${result.product.quantity} un.`,
      "success"
    );
    $("#movement-quantity").value = 1;
    $("#movement-reason").value = "";
    await loadAll();
  } catch (error) {
    toast(error.message, "error");
  } finally {
    setLoading(false);
  }
});

$("#movement-filter-type").addEventListener("change", renderMovements);

/* ---------------------------------------------------------------- */
/* Filtros e busca                                                   */
/* ---------------------------------------------------------------- */
function attachProductFilters() {
  $("#product-search").addEventListener("input", (event) => {
    state.filters.search = event.target.value;
    renderProducts();
  });
  $("#filter-status").addEventListener("change", (event) => {
    state.filters.status = event.target.value;
    renderProducts();
  });
  $("#filter-category").addEventListener("change", (event) => {
    state.filters.category = event.target.value;
    renderProducts();
  });
  $("#clear-filters").addEventListener("click", () => {
    state.filters = { search: "", status: "", category: "" };
    $("#product-search").value = "";
    $("#filter-status").value = "";
    $("#filter-category").value = "";
    renderProducts();
  });
  $("#global-search").addEventListener("keydown", (event) => {
    if (event.key !== "Enter") return;
    state.filters.search = event.target.value;
    $("#product-search").value = event.target.value;
    navigate("products");
    renderProducts();
  });
}

/* ---------------------------------------------------------------- */
/* Exportação e impressão                                            */
/* ---------------------------------------------------------------- */
$("#export-csv").addEventListener("click", () => {
  const header = ["Nome", "SKU", "Categoria", "Localização", "Quantidade", "Mínimo", "Preço", "Valor", "Status"];
  const rows = state.products.map((product) => [
    product.name, product.sku, product.category, product.location, product.quantity,
    product.min_quantity, product.price, product.stock_value, STATUS_LABEL[product.status]
  ]);
  const csv = [header, ...rows]
    .map((line) => line.map((cell) => `"${String(cell ?? "").replace(/"/g, '""')}"`).join(";"))
    .join("\r\n");
  const blob = new Blob([`\ufeff${csv}`], { type: "text/csv;charset=utf-8" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = `smartstock-relatorio-${new Date().toISOString().slice(0, 10)}.csv`;
  link.click();
  URL.revokeObjectURL(link.href);
  toast("Relatório CSV exportado.", "success");
});

$("#print-report").addEventListener("click", () => window.print());

/* ---------------------------------------------------------------- */
/* Integração n8n — teste                                            */
/* ---------------------------------------------------------------- */
$("#test-n8n").addEventListener("click", async () => {
  setLoading(true);
  try {
    const result = await api("/api/agent/webhook", {
      method: "POST",
      body: JSON.stringify({ message: "teste de integração" })
    });
    toast(result.reply ? "n8n respondeu com sucesso." : "n8n respondeu, mas sem mensagem.", "success");
  } catch (error) {
    toast(`n8n: ${error.message}`, "error");
  } finally {
    setLoading(false);
  }
});

/* ---------------------------------------------------------------- */
/* Botões globais                                                    */
/* ---------------------------------------------------------------- */
$("#refresh-all").addEventListener("click", async () => {
  await loadAll();
});
$("#new-product-btn").addEventListener("click", () => openProductModal());
$("#new-product-btn-2").addEventListener("click", () => openProductModal());

/* ---------------------------------------------------------------- */
/* Inicialização                                                     */
/* ---------------------------------------------------------------- */
const VIEWS = ["dashboard", "products", "movements", "agent", "alerts", "reports", "settings"];

function viewFromHash() {
  const view = location.hash.replace("#", "");
  return VIEWS.includes(view) ? view : "dashboard";
}

// Mantém a navegação em sincronia com o botão voltar/avançar do navegador
window.addEventListener("hashchange", () => navigate(viewFromHash()));

attachProductFilters();
navigate(viewFromHash());
loadAll();
// Atualização automática pausada quando a aba está oculta (economia de recursos)
setInterval(() => {
  if (!document.hidden) loadAll();
}, 60000);
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) loadAll();
});
