const { getPool } = require('../config/db');
const { AppError } = require('../utils/errors');

async function findByEmail(email) {
  const result = await getPool().query(
    'SELECT id_usuario, nome, email, senha_hash, perfil, id_unidade, ativo FROM usuarios WHERE LOWER(email) = LOWER($1) LIMIT 2',
    [email]
  );
  if (result.rows.length > 1) {
    console.error('Autenticação recusada: há usuários com e-mail duplicado.');
    throw new AppError(401, 'CREDENCIAIS_INVALIDAS', 'E-mail ou senha inválidos.');
  }
  return result.rows[0];
}

async function findActiveById(id) {
  const result = await getPool().query(
    'SELECT id_usuario, nome, email, perfil, id_unidade, ativo FROM usuarios WHERE id_usuario = $1 AND ativo = TRUE',
    [id]
  );
  return result.rows[0];
}

module.exports = { findByEmail, findActiveById };
