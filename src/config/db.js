const { Pool } = require('pg');
const { loadEnv } = require('./env');

let pool;

function getPool() {
  if (!pool) {
    pool = new Pool({ connectionString: loadEnv().DATABASE_URL });
    pool.on('error', (error) => console.error('Erro inesperado no pool PostgreSQL:', error.message));
  }
  return pool;
}

async function transaction(callback) {
  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    const result = await callback(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

async function closePool() {
  if (pool) {
    await pool.end();
    pool = undefined;
  }
}

module.exports = { getPool, transaction, closePool };
