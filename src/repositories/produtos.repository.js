const { getPool } = require('../config/db');

async function listar() {
  const result = await getPool().query(
    'SELECT id_produto, nome, descricao, preco, ativo FROM produtos ORDER BY id_produto DESC'
  );
  return result.rows;
}

async function buscarPorId(id) {
  const result = await getPool().query(
    'SELECT id_produto, nome, descricao, preco, ativo FROM produtos WHERE id_produto = $1',
    [id]
  );
  return result.rows[0];
}

async function criar({ nome, descricao, preco, ativo }) {
  const result = await getPool().query(
    'INSERT INTO produtos (nome, descricao, preco, ativo) VALUES ($1, $2, $3, $4) RETURNING id_produto, nome, descricao, preco, ativo',
    [nome, descricao, preco, ativo]
  );
  return result.rows[0];
}

async function atualizar(id, { nome, descricao, preco, ativo }) {
  const result = await getPool().query(
    'UPDATE produtos SET nome = $1, descricao = $2, preco = $3, ativo = $4 WHERE id_produto = $5 RETURNING id_produto, nome, descricao, preco, ativo',
    [nome, descricao, preco, ativo, id]
  );
  return result.rows[0];
}

async function excluir(id) {
  const result = await getPool().query(
    'DELETE FROM produtos WHERE id_produto = $1 RETURNING id_produto',
    [id]
  );
  return result.rowCount > 0;
}

module.exports = { listar, buscarPorId, criar, atualizar, excluir };
