const { Pool } = require("pg");

const connectionString =
  process.env.DATABASE_URL ||
  (process.env.PG_DATABASE
    ? `postgres://${process.env.PG_USER || "smartstock"}:${process.env.PG_PASSWORD || "smartstock"}@${process.env.PG_HOST || "localhost"}:${process.env.PG_PORT || 5432}/${process.env.PG_DATABASE}`
    : "");

const pool = connectionString
  ? new Pool({
      connectionString,
      connectionTimeoutMillis: Number(process.env.PG_CONNECT_TIMEOUT_MS || 10000)
    })
  : null;

// Sem este listener, um erro de conexao ocioso derruba o processo inteiro
if (pool) {
  pool.on("error", (error) => console.error("[db] erro em conexao ociosa:", error.message));
}

// True quando a conexao com o PostgreSQL ja falhou (evita repetir o timeout)
let unavailable = false;

function usingPostgres() {
  return Boolean(pool);
}

function isDatabaseHealthy() {
  return !unavailable;
}

// Chave do erro original (postgres usa .code; rede tambem)
function errorCode(error) {
  return error && (error.code || (error.cause && error.cause.code));
}

function dbError(message, cause) {
  return Object.assign(new Error(message), { status: 500, isDbError: true, cause });
}

const NETWORK_ERROR_CODES = ["ECONNREFUSED", "ETIMEDOUT", "ENOTFOUND", "ECONNRESET", "EHOSTUNREACH", "EPIPE"];

function isDatabaseUnavailable(error) {
  const code = errorCode(error);
  if (!error) return false;
  if (error.isDbError === true) return true;
  return NETWORK_ERROR_CODES.includes(code) || ["57P01", "57P03"].includes(code);
}

function isConnectionError(error) {
  return Boolean(error) && (NETWORK_ERROR_CODES.includes(errorCode(error)) || error.message === "Connection terminated due to connection timeout");
}

// Traduz erros do driver (constraint, indisponibilidade) em erros HTTP conhecidos
function translateError(error) {
  if (error.code === "23505") return Object.assign(new Error("SKU ja cadastrado"), { status: 409 });
  if (error.code === "23503") return Object.assign(new Error("Produto relacionado nao encontrado"), { status: 400 });
  if (error.code === "23514") return Object.assign(new Error("Valor invalido para a operacao"), { status: 400 });
  if (error.code === "22003") return Object.assign(new Error("Valor numerico fora do limite permitido"), { status: 400 });
  if (error.code === "22001") return Object.assign(new Error("Texto maior que o limite permitido"), { status: 400 });
  if (isConnectionError(error) || ["57P01", "57P03"].includes(error.code)) return dbError("Banco de dados indisponivel", error);
  return null;
}

async function query(text, params) {
  if (!pool) throw dbError("Banco de dados nao configurado");
  if (!params || !params.length) params = [];
  try {
    const result = await pool.query(text, params);
    unavailable = false;
    return result;
  } catch (error) {
    const translated = translateError(error);
    if (translated) {
      if (translated.isDbError) unavailable = true;
      throw translated;
    }
    console.error("[db]", error.message);
    unavailable = true;
    throw dbError("Falha ao acessar o banco de dados", error);
  }
}

async function connect() {
  if (!pool) throw dbError("Banco de dados nao configurado");
  try {
    const client = await pool.connect();
    unavailable = false;
    return client;
  } catch (error) {
    const translated = translateError(error);
    if (translated) {
      if (translated.isDbError) unavailable = true;
      throw translated;
    }
    unavailable = true;
    throw dbError("Falha ao conectar ao banco de dados", error);
  }
}

module.exports = { pool, query, connect, usingPostgres, isDatabaseHealthy, isDatabaseUnavailable };
