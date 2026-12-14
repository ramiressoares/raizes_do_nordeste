const { getPool, transaction } = require('../config/db');
const { AppError } = require('../utils/errors');

const colunas = 'id_usuario, nome, email, id_unidade, perfil, ativo';

async function listar({ limite, pagina }) {
  const result = await getPool().query(
    `SELECT ${colunas} FROM usuarios ORDER BY id_usuario DESC LIMIT $1 OFFSET $2`,
    [limite, (pagina - 1) * limite]
  );
  return result.rows;
}

async function buscarPorId(id, client = getPool(), bloquear = false) {
  const result = await client.query(
    `SELECT ${colunas} FROM usuarios WHERE id_usuario = $1${bloquear ? ' FOR UPDATE' : ''}`,
    [id]
  );
  return result.rows[0];
}

async function verificarEmail(client, email, id) {
  await client.query("SELECT pg_advisory_xact_lock(hashtext('raizes_usuarios_email'), hashtext(LOWER($1)))", [email]);
  const existente = await client.query(
    'SELECT 1 FROM usuarios WHERE LOWER(email) = LOWER($1) AND ($2::bigint IS NULL OR id_usuario <> $2) LIMIT 1',
    [email, id || null]
  );
  if (existente.rowCount) throw new AppError(409, 'CONFLITO', 'E-mail já cadastrado.');
}

async function criar(usuario, client) {
  if (!client) return transaction((transactionClient) => criar(usuario, transactionClient));

  const { nome, email, senha_hash, id_unidade, perfil, ativo } = usuario;
  await verificarEmail(client, email);

  const result = await client.query(
    `INSERT INTO usuarios (id_usuario, nome, email, senha_hash, id_unidade, perfil, ativo, data_cadastro)
     VALUES (nextval('public.usuarios_id_usuario_seq'), $1, $2, $3, $4, $5, $6, CURRENT_TIMESTAMP)
     RETURNING id_usuario, nome, email, id_unidade, perfil, ativo`,
    [nome, email, senha_hash, id_unidade, perfil, ativo]
  );
  return result.rows[0];
}

async function atualizar(id, dados, client) {
  if (dados.email !== undefined) await verificarEmail(client, dados.email, id);
  const campos = ['nome', 'email', 'senha_hash', 'id_unidade', 'perfil', 'ativo']
    .filter((campo) => dados[campo] !== undefined);
  const values = campos.map((campo) => dados[campo]);
  const result = await client.query(
    `UPDATE usuarios SET ${campos.map((campo, index) => `${campo} = $${index + 1}`).join(', ')}
     WHERE id_usuario = $${campos.length + 1} RETURNING ${colunas}`,
    [...values, id]
  );
  return result.rows[0];
}

module.exports = { listar, buscarPorId, criar, atualizar };
