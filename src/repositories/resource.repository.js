const { getPool } = require('../config/db');

async function list(config, user, { limite, pagina }) {
  const scoped = config.unitKey && user.perfil !== 'ADMIN';
  const values = scoped ? [user.unidade_id, limite, (pagina - 1) * limite] : [limite, (pagina - 1) * limite];
  const where = scoped ? `WHERE ${config.unitKey} = $1` : '';
  const offset = scoped ? 2 : 1;
  const result = await getPool().query(`SELECT ${config.columns || '*'} FROM ${config.table} ${where} ORDER BY id LIMIT $${offset} OFFSET $${offset + 1}`, values);
  return result.rows;
}

async function find(config, id, client = getPool()) {
  const result = await client.query(`SELECT ${config.columns || '*'} FROM ${config.table} WHERE id = $1`, [id]);
  return result.rows[0];
}

async function create(config, data, client = getPool()) {
  const keys = Object.keys(data);
  const result = await client.query(
    `INSERT INTO ${config.table} (${keys.join(', ')}) VALUES (${keys.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING ${config.columns || '*'}`,
    Object.values(data)
  );
  return result.rows[0];
}

async function update(config, id, data) {
  const keys = Object.keys(data);
  const result = await getPool().query(
    `UPDATE ${config.table} SET ${keys.map((key, i) => `${key} = $${i + 1}`).join(', ')} WHERE id = $${keys.length + 1} RETURNING ${config.columns || '*'}`,
    [...Object.values(data), id]
  );
  return result.rows[0];
}

async function remove(config, id) {
  const result = await getPool().query(`DELETE FROM ${config.table} WHERE id = $1 RETURNING id`, [id]);
  return result.rowCount > 0;
}

module.exports = { list, find, create, update, remove };
