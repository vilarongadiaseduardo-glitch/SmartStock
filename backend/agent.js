const store = require("./store");
const { usingPostgres } = require("./db");

/* ------------------------------------------------------------------ */
/* Configuracao                                                        */
/* ------------------------------------------------------------------ */

function aiConfig() {
  return {
    enabled: Boolean(process.env.OPENAI_API_KEY),
    apiKey: process.env.OPENAI_API_KEY || "",
    model: process.env.OPENAI_MODEL || "gpt-4o-mini",
    baseUrl: (process.env.OPENAI_BASE_URL || "https://api.openai.com/v1").replace(/\/$/, "")
  };
}

const SYSTEM_PROMPT = `Voce e o Agente SmartStock, assistente de gestao de estoque.
Responda sempre em portugues do Brasil, de forma curta e objetiva.
Voce recebe os dados reais do estoque no contexto abaixo; use apenas esses dados.
Formate valores em reais e quantidades sempre acompanhadas de "unidades".
Se o usuario pedir algo que voce nao tem dados, diga o que ele pode perguntar.
DADOS DO ESTOQUE:
{{CONTEXT}}`;

/* ------------------------------------------------------------------ */
/* Utilitarios de texto                                                */
/* ------------------------------------------------------------------ */

function normalize(text) {
  return String(text || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

function money(value) {
  return `R$ ${Number(value || 0).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function formatList(products) {
  if (!products.length) return "Nenhum produto encontrado.";
  return products
    .map((product) => `• ${product.name} (${product.sku}) — ${product.quantity} un. | minimo ${product.min_quantity} | ${money(product.price)}`)
    .join("\n");
}

function stripPunctuation(text) {
  return text.replace(/[?!.,;:]+$/g, "").trim();
}

const STOP_WORDS = [
  "por favor", "pra mim", "para mim", "gerar", "gerenre", "gere", "faca", "faz", "mostre", "mostrar", "mostra",
  "me", "o", "a", "os", "as", "um", "uma", "de", "do", "da", "dos", "das", "para", "por", "no", "na",
  "quais", "qual", "que", "tem", "tenho", "possui", "esta", "estao", "e", "eh", "sao", "ser",
  "anos", "meses", "dia", "dias", "unidade", "unidades", "item", "itens", "peca", "pecas", "caixa", "caixas",
  "atualize", "atualizar", "altere", "alterar", "defina", "definir", "mude", "mudar", "corrija", "comprar",
  "entrada", "saida", "recebi", "recebemos", "vendi", "vendeu", "chegou", "chegaram", "preco", "valor",
  "minimo", "cada", "como", "quanto", "quanta", "hoje", "agora"
];

function meaningfulWords(text) {
  return normalize(text)
    .replace(/\b\d+([.,]\d+)?\b/g, " ")
    .split(/\s+/)
    .map((word) => word.replace(/[^a-z0-9]/g, ""))
    .filter((word) => word.length > 2 && !STOP_WORDS.includes(word));
}

function candidateNames(text) {
  const cleaned = stripPunctuation(normalize(text));
  const withoutNumbers = cleaned.replace(/\b\d+([.,]\d+)?\b/g, " ");
  const parts = withoutNumbers.split(/\s+/).filter(Boolean);
  const filtered = parts
    .filter((word) => !STOP_WORDS.includes(word) && word.length > 2)
    .join(" ")
    .trim();
  const variants = [stripPunctuation(normalize(text)), withoutNumbers.trim(), filtered].filter(Boolean);
  return [...new Set(variants.filter((value) => /[a-z0-9]/.test(value)))];
}

async function resolveProduct(text) {
  for (const candidate of candidateNames(text)) {
    const product = await store.findProduct(candidate);
    if (product) return product;
  }
  const products = await store.listProducts();
  const words = meaningfulWords(text);
  let best = null;
  let bestScore = 0;
  for (const product of products) {
    const nameWords = normalize(product.name).split(/\s+/);
    const score = words.reduce((total, word) => {
      if (nameWords.includes(word)) return total + 3;
      const stem = word.slice(0, Math.max(4, word.length - 1));
      if (stem.length >= 4 && nameWords.some((nameWord) => nameWord.startsWith(stem))) return total + 2;
      return total + (normalize(product.name).includes(word) ? 1 : 0);
    }, 0);
    if (score > bestScore) {
      bestScore = score;
      best = product;
    }
  }
  return bestScore >= 2 ? best : null;
}

function cleanProductReference(text, verbs) {
  return stripPunctuation(
    normalize(text)
      .replace(verbs, " ")
      .replace(/\b\d+([.,]\d+)?\b/g, " ")
      .replace(/\b(unidades?|itens?|pecas?|caixas?|un|reais)\b/g, " ")
      .replace(/\b(agora|hoje|no sistema|por favor|ai)\b/g, " ")
      .replace(/\s+/g, " ")
      .trim()
  );
}

function extractQuantity(text) {
  const match = normalize(text).match(/\b(\d+)\b/);
  return match ? Number(match[1]) : null;
}

/* ------------------------------------------------------------------ */
/* Ferramentas (equivalentes aos HTTP Request Tools do n8n)            */
/* ------------------------------------------------------------------ */

const tools = {
  consultar_produtos: async () => {
    const products = await store.listProducts();
    return { summary: `${products.length} produtos cadastrados.`, products };
  },
  pesquisar_produto: async ({ produto }) => {
    const product = await resolveProduct(produto);
    return product ? { product } : { error: `Produto '${produto}' nao encontrado` };
  },
  consultar_estoque: async ({ produto }) => {
    const product = await resolveProduct(produto);
    return product
      ? {
        product,
        summary:
          product.quantity === 0
            ? `${product.name} esta sem estoque.`
            : `${product.name} possui ${product.quantity} unidades em estoque (minimo ${product.min_quantity}).`
      }
      : { error: `Produto '${produto}' nao encontrado` };
  },
  registrar_entrada: async ({ produto, quantidade, motivo, source = "agente" }) => {
    const result = await store.registerMovement({ product: produto, type: "entrada", quantity: quantidade, reason: motivo, source });
    return { result, summary: `Entrada de ${quantidade} unidades registrada. ${result.product.name} agora possui ${result.product.quantity} unidades.` };
  },
  registrar_saida: async ({ product_id, produto, quantidade, motivo, source = "agente" }) => {
    const result = await store.registerMovement({ product_id, product: produto, type: "saida", quantity: quantidade, reason: motivo, source });
    return { result, summary: `Saida de ${quantidade} unidades registrada. ${result.product.name} agora possui ${result.product.quantity} unidades.` };
  },
  atualizar_produto: async ({ produto, ...changes }) => {
    const product = await resolveProduct(produto);
    if (!product) return { error: `Produto '${produto}' nao encontrado` };
    const updated = await store.updateProduct(product.id, changes);
    return { product: updated, summary: `Produto ${updated.name} atualizado.` };
  },
  listar_alertas: async () => {
    const alerts = await store.listAlerts();
    return { alerts, summary: alerts.length ? alerts.map((alert) => alert.message).join(" ") : "Nenhum produto abaixo do minimo." };
  },
  gerar_relatorio: async () => {
    const report = await store.getReport();
    return {
      report,
      summary: `Relatorio: ${report.total_products} produtos, ${report.total_items} itens em estoque, ${money(report.total_stock_value)} em valor, ${report.low_stock_count} produtos abaixo do minimo.`
    };
  },
  historico_movimentacoes: async ({ limit = 10 } = {}) => {
    const movements = await store.listMovements({ limit });
    return { movements };
  }
};

/* ------------------------------------------------------------------ */
/* Contexto para o modelo de IA                                        */
/* ------------------------------------------------------------------ */

async function buildContext() {
  const [products, alerts] = await Promise.all([store.listProducts(), store.listAlerts()]);
  const lines = products.map(
    (product) =>
      `- id ${product.id}: ${product.name} | SKU ${product.sku} | categoria ${product.category} | local ${product.location || "-"} | ${product.quantity} un | minimo ${product.min_quantity} | ${money(product.price)} | status ${product.status}`
  );
  return [
    `Banco de dados: ${usingPostgres() ? "PostgreSQL" : "memoria"}`,
    `Total de produtos: ${products.length}`,
    `Total de itens: ${products.reduce((sum, product) => sum + product.quantity, 0)}`,
    `Produtos para reposicao: ${alerts.length}`,
    "Produtos:",
    ...lines
  ].join("\n");
}

/* ------------------------------------------------------------------ */
/* Provedor OpenAI (com function calling)                              */
/* ------------------------------------------------------------------ */

const OPENAI_TOOLS = [
  {
    type: "function",
    function: {
      name: "consultar_produtos",
      description: "Lista todos os produtos cadastrados no estoque",
      parameters: { type: "object", properties: {} }
    }
  },
  {
    type: "function",
    function: {
      name: "consultar_estoque",
      description: "Consulta a quantidade disponivel de um produto pelo nome ou SKU",
      parameters: { type: "object", properties: { produto: { type: "string" } }, required: ["produto"] }
    }
  },
  {
    type: "function",
    function: {
      name: "registrar_entrada",
      description: "Registra entrada de produtos no estoque",
      parameters: {
        type: "object",
        properties: {
          produto: { type: "string" },
          quantidade: { type: "integer" },
          motivo: { type: "string" }
        },
        required: ["produto", "quantidade"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "registrar_saida",
      description: "Registra saida de produtos do estoque",
      parameters: {
        type: "object",
        properties: {
          produto: { type: "string" },
          product_id: { type: "integer" },
          quantidade: { type: "integer" },
          motivo: { type: "string" }
        },
        required: ["produto", "quantidade"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "atualizar_produto",
      description: "Atualiza dados de um produto (preco, estoque minimo, nome, localizacao, categoria)",
      parameters: {
        type: "object",
        properties: {
          produto: { type: "string" },
          price: { type: "number" },
          min_quantity: { type: "integer" },
          name: { type: "string" },
          location: { type: "string" },
          category: { type: "string" }
        },
        required: ["produto"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "listar_alertas",
      description: "Lista produtos abaixo do estoque minimo e sugestao de reposicao",
      parameters: { type: "object", properties: {} }
    }
  },
  {
    type: "function",
    function: {
      name: "gerar_relatorio",
      description: "Gera relatorio basico de estoque com totais, valores e produtos criticos",
      parameters: { type: "object", properties: {} }
    }
  }
];

async function callOpenAI(messages) {
  const config = aiConfig();
  const response = await fetch(`${config.baseUrl}/chat/completions`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${config.apiKey}` },
    body: JSON.stringify({ model: config.model, messages, tools: OPENAI_TOOLS, tool_choice: "auto", temperature: 0.2 })
  });
  if (!response.ok) {
    const body = await response.text();
    throw new Error(`OpenAI ${response.status}: ${body.slice(0, 200)}`);
  }
  return response.json();
}

async function runWithOpenAI(message) {
  const messages = [
    { role: "system", content: SYSTEM_PROMPT.replace("{{CONTEXT}}", await buildContext()) },
    { role: "user", content: message }
  ];
  const toolTrace = [];
  let usedData;

  for (let step = 0; step < 4; step += 1) {
    const completion = await callOpenAI(messages);
    const choice = completion.choices?.[0]?.message;
    if (!choice) throw new Error("Resposta invalida do modelo");
    messages.push(choice);

    if (choice.tool_calls?.length) {
      for (const call of choice.tool_calls) {
        const name = call.function.name;
        let args = {};
        try {
          args = JSON.parse(call.function.arguments || "{}");
        } catch (_error) {
          args = {};
        }
        let output;
        try {
          if (!tools[name]) throw new Error(`Ferramenta ${name} indisponivel`);
          output = await tools[name](args);
        } catch (error) {
          output = { error: error.message };
        }
        toolTrace.push({ name, args, ok: !output.error });
        if (!usedData) {
          usedData = output.result?.product || output.product || output.products || output.alerts || output.report || output.movements;
        }
        messages.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify(output) });
      }
      continue;
    }

    return { reply: String(choice.content || "").trim() || "Nao consegui gerar uma resposta.", data: usedData, tool_calls: toolTrace };
  }
  throw new Error("Limite de passos do agente atingido");
}

/* ------------------------------------------------------------------ */
/* Motor local (fallback quando a IA nao esta configurada)             */
/* ------------------------------------------------------------------ */

async function runLocal(message) {
  const text = normalize(stripPunctuation(message));

  if (/^(oi|ola|e ai|bom dia|boa tarde|boa noite|ajuda|help)\b/.test(text) || /o que voce (faz|pode)/.test(text)) {
    return {
      reply:
        "Ola! Sou o Agente SmartStock. Posso listar produtos, consultar estoque, registrar entradas e saidas, atualizar produtos, mostrar alertas de reposicao e gerar relatorios. Ex.: \"quantas unidades do Notebook Dell tem?\", \"registre entrada de 10 do SSD Kingston\", \"quais produtos precisam de reposicao?\"."
    };
  }

  if (/estoque baixo|abaixo d[eo] (estoque )?minimo|abaixo do minimo|reposic|alerta|critico|acabando|sem estoque/.test(text)) {
    const { alerts, summary } = await tools.listar_alertas();
    return { reply: summary, data: alerts };
  }

  if (/relatorio|resumo|dashboard|visao geral|balanco/.test(text)) {
    const { report } = await tools.gerar_relatorio();
    return {
      reply: `${report.total_products} produtos cadastrados, ${report.total_items} itens em estoque e valor total de ${money(report.total_stock_value)}. ${report.low_stock_count} produtos precisam de reposicao. Ultimos 30 dias: ${report.entries_30d} entradas e ${report.exits_30d} saidas.`,
      data: report
    };
  }

  if (/historico|ultimas movimentac|movimentacoes recentes/.test(text)) {
    const { movements } = await tools.historico_movimentacoes({ limit: 8 });
    return {
      reply: movements.length
        ? movements.map((movement) => `${movement.type === "entrada" ? "↑" : "↓"} ${movement.quantity} un. de ${movement.product_name} (${new Date(movement.created_at).toLocaleDateString("pt-BR")})`).join("\n")
        : "Ainda nao ha movimentacoes registradas.",
      data: movements
    };
  }

  if (/\b(entrada|entrou|recebi|recebemos|compra|comprei|chegou)\b/.test(text)) {
    const quantity = extractQuantity(message);
    if (!quantity) {
      const product = await resolveProduct(message);
      if (product) return { reply: `Quantas unidades de ${product.name} chegaram? Ex.: "entrada de 10 unidades do ${product.name}".`, data: product };
      return { reply: "Informe o produto e a quantidade. Ex.: \"entrada de 10 unidades do Notebook Dell\"." };
    }
    try {
      const reference = cleanProductReference(message, /\b(entrada|entrou|entraram|recebi|recebemos|compra|comprei|chegou|chegaram|registre|registrar|adicione|adiciona|de|do|da)\b/g);
      if (!reference) return { reply: "Informe o produto. Ex.: \"entrada de 10 unidades do Notebook Dell\"." };
      const output = await tools.registrar_entrada({
        produto: reference,
        quantidade: quantity,
        motivo: "Entrada registrada via agente de IA"
      });
      return { reply: output.summary, data: output.result?.product ?? null };
    } catch (error) {
      return { reply: `Nao consegui registrar a entrada: ${error.message}` };
    }
  }

  if (/\b(saida|saiu|vendi|vendeu|venda|retirei|retirada|baixa|consumo)\b/.test(text)) {
    const quantity = extractQuantity(message);
    const product = await resolveProduct(message);
    if (!quantity) {
      return {
        reply: product
          ? `Quantas unidades de ${product.name} devem sair? Ex.: "saida de 2 unidades do ${product.name}".`
          : "Informe o produto e a quantidade. Ex.: \"saida de 2 unidades do Mouse Logitech\"."
      };
    }
    try {
      const output = await tools.registrar_saida({
        produto: product ? product.name : cleanProductReference(message, /\b(saida|saiu|sairam|vendi|vendeu|venda|retirei|retirada|baixa|consumo|baixar|registre|registrar|de|do|da)\b/g),
        quantidade: quantity,
        motivo: "Saida registrada via agente de IA"
      });
      return { reply: output.summary, data: output.result?.product ?? null };
    } catch (error) {
      return { reply: `Nao consegui registrar a saida: ${error.message}` };
    }
  }

  if (/\b(atualiz|altera|alterar|muda|mudar|troca|trocar|corrig|corrigir|defina|definir|ajust)/.test(text) || /(preco|valor) (do|da|de)/.test(text)) {
    const product = await resolveProduct(message);
    if (!product) return { reply: "Qual produto voce deseja atualizar? Ex.: \"atualize o preco do Mouse Logitech para 150\"." };
    const priceMatch =
      normalize(message).match(/(?:preco|valor|r\$)\s*(?:para|pra|a|em|por)?\s*(\d+(?:[.,]\d{1,2})?)/) ||
      normalize(message).match(/(?:para|pra|em|r\$)\s*(\d+(?:[.,]\d{1,2})?)/) ||
      normalize(message).match(/(\d+(?:[.,]\d{1,2})?)\s*(?:reais|r\$)/) ||
      normalize(message).match(/^\s*(?:atualiz\w*|alter\w*|mud\w*)[^\d]*(\d+(?:[.,]\d{1,2})?)\s*$/);
    const minMatch = text.match(/minimo\s*(?:para|de|em|como|igual a)?\s*(\d+)/);
    const changes = {};
    if (minMatch) {
      changes.min_quantity = Number(minMatch[1]);
    } else if (priceMatch) {
      changes.price = Number(priceMatch[1].replace(",", "."));
    } else {
      const fallback = text.match(/\b(\d+)\b/);
      if (fallback) changes.min_quantity = Number(fallback[1]);
    }
    if (!Object.keys(changes).length) return { reply: `O que devo atualizar em ${product.name}? Ex.: \"atualize o preco para 150\" ou \"defina o minimo como 6\".` };
    const output = await tools.atualizar_produto({ produto: product.name, ...changes });
    const details = [
      changes.price !== undefined ? `preco ${money(changes.price)}` : null,
      changes.min_quantity !== undefined ? `estoque minimo ${changes.min_quantity}` : null
    ].filter(Boolean).join(" e ");
    return { reply: `${product.name} atualizado: ${details}.`, data: output.product };
  }

  if (/quantidade|quantas|quantos|tem em estoque|disponivel|saldo|tem de|tem do|tem da|unidades de|tenho de/.test(text)) {
    const product = await resolveProduct(message);
    if (!product) return { reply: "Qual produto voce quer consultar? Ex.: \"quantas unidades do Monitor LG 24 tem?\"." };
    const output = await tools.consultar_estoque({ produto: product.name });
    return { reply: output.summary, data: output.product };
  }

  if (/listar|lista|todos os produtos|produtos cadastrados|inventario|catalogo/.test(text)) {
    const { products } = await tools.consultar_produtos();
    return { reply: `Produtos cadastrados:\n${formatList(products)}`, data: products };
  }

  const product = await resolveProduct(message);
  if (product) {
    return {
      reply: `${product.name} | SKU ${product.sku} | ${product.quantity} unidades em estoque | minimo ${product.min_quantity} | ${money(product.price)} | categoria ${product.category}.`,
      data: product
    };
  }

  return {
    reply:
      "Nao entendi o comando. Experimente:\n• listar produtos\n• quantas unidades do Mouse Logitech tem?\n• entrada de 10 unidades do SSD Kingston\n• saida de 2 do Cabo HDMI\n• atualizar preco do Teclado Mecanico para 299\n• quais produtos precisam de reposicao?\n• gerar relatorio"
  };
}

/* ------------------------------------------------------------------ */
/* Entrada principal                                                   */
/* ------------------------------------------------------------------ */

async function chat(message) {
  const text = String(message || "").trim();
  if (!text) throw Object.assign(new Error("Informe uma mensagem"), { status: 400 });
  if (text.length > 2000) throw Object.assign(new Error("Mensagem muito longa (maximo 2000 caracteres)"), { status: 400 });

  const source = aiConfig().enabled ? "openai" : "regras";
  let result;
  if (aiConfig().enabled) {
    try {
      result = await runWithOpenAI(text);
    } catch (error) {
      console.error("[agente] fallback para motor local:", error.message);
      result = await runLocal(text);
      result.reply = `${result.reply}\n\n_(IA indisponivel no momento, resposta gerada pelo motor de regras do agente.)_`;
      result.provider_error = error.message;
    }
  } else {
    result = await runLocal(text);
  }

  return {
    reply: result.reply,
    data: result.data ?? null,
    tool_calls: result.tool_calls || [],
    source,
    model: aiConfig().enabled ? aiConfig().model : "smartstock-rules",
    timestamp: new Date().toISOString()
  };
}

module.exports = { chat, tools, buildContext, aiConfig, runLocal };
