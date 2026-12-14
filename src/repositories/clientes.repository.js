const { getPool } = require('../config/db');

async function listar() {
  const client = await getPool().connect();
  try {
    const diagnostico = await client.query(`
      SELECT current_database() AS banco,
             current_user AS usuario,
             current_schema() AS schema_efetivo,
             current_setting('search_path') AS search_path,
             c.oid IS NOT NULL AS clientes_existe,
             n.nspname AS clientes_schema,
             COALESCE(array_agg(a.attname ORDER BY a.attnum)
               FILTER (WHERE a.attname IS NOT NULL), ARRAY[]::name[]) AS clientes_colunas
      FROM (SELECT to_regclass('clientes') AS oid) AS tabela
      LEFT JOIN pg_catalog.pg_class c ON c.oid = tabela.oid
      LEFT JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
      LEFT JOIN pg_catalog.pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
      GROUP BY c.oid, n.nspname
    `);
    console.log('Diagnóstico temporário da conexão:', diagnostico.rows[0]);
    const result = await client.query('SELECT * FROM clientes ORDER BY id_cliente DESC');
    return result.rows;
  } finally {
    client.release();
  }
}

async function buscarPorId(id) {
  const result = await getPool().query('SELECT * FROM clientes WHERE id_cliente = $1', [id]);
  return result.rows[0];
}

async function buscarPorEmail(email) {
  const result = await getPool().query('SELECT * FROM clientes WHERE email = $1', [email]);
  return result.rows[0];
}

async function criar({ nome, email, telefone }) {
  const result = await getPool().query(
    'INSERT INTO clientes (nome, email, telefone) VALUES ($1, $2, $3) RETURNING *',
    [nome, email, telefone]
  );
  return result.rows[0];
}

async function emailExiste(email, id) {
  const sql = id === undefined
    ? 'SELECT EXISTS(SELECT 1 FROM clientes WHERE LOWER(email) = LOWER($1)) AS existe'
    : 'SELECT EXISTS(SELECT 1 FROM clientes WHERE LOWER(email) = LOWER($1) AND id_cliente <> $2) AS existe';
  const values = id === undefined ? [email] : [email, id];
  const result = await getPool().query(sql, values);
  return result.rows[0].existe;
}

async function atualizar(id, { nome, email, telefone }) {
  const result = await getPool().query(
    'UPDATE clientes SET nome = $1, email = $2, telefone = $3 WHERE id_cliente = $4 RETURNING *',
    [nome, email, telefone, id]
  );
  return result.rows[0];
}

async function excluir(id) {
  const result = await getPool().query('DELETE FROM clientes WHERE id_cliente = $1 RETURNING id_cliente', [id]);
  return result.rowCount > 0;
}

async function desativar(id) {
  const result = await getPool().query(
    'UPDATE clientes SET ativo = $1 WHERE id_cliente = $2 RETURNING *',
    [false, id]
  );
  return result.rows[0];
}

module.exports = { listar, buscarPorId, buscarPorEmail, criar, emailExiste, atualizar, excluir, desativar };
