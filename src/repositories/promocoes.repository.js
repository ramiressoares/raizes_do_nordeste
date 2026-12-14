const { getPool } = require('../config/db');

const colunas = 'id_promocao, nome_promocao, descricao, tipo_desconto, valor_desconto, data_inicio, data_fim, ativa';
const colunasAssociacao = 'id_promocao_produto, id_promocao, id_produto, data_aplicacao, ativo';

async function listar({ limite, pagina }) {
  const result = await getPool().query(
    `SELECT ${colunas} FROM public.promocoes ORDER BY id_promocao DESC LIMIT $1 OFFSET $2`,
    [limite, (pagina - 1) * limite]
  );
  return result.rows;
}

async function buscarPorId(id, client = getPool(), bloquear = false) {
  const result = await client.query(
    `SELECT ${colunas} FROM public.promocoes WHERE id_promocao = $1${bloquear ? ' FOR UPDATE' : ''}`,
    [id]
  );
  return result.rows[0];
}

async function criar({ nome_promocao, descricao, tipo_desconto, valor_desconto, data_inicio, data_fim, ativa }) {
  const result = await getPool().query(
    `INSERT INTO public.promocoes (nome_promocao, descricao, tipo_desconto, valor_desconto, data_inicio, data_fim, ativa)
     VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING ${colunas}`,
    [nome_promocao, descricao, tipo_desconto, valor_desconto, data_inicio, data_fim, ativa]
  );
  return result.rows[0];
}

async function atualizar(id, { nome_promocao, descricao, tipo_desconto, valor_desconto, data_inicio, data_fim, ativa }) {
  const result = await getPool().query(
    `UPDATE public.promocoes SET nome_promocao = $1, descricao = $2, tipo_desconto = $3,
     valor_desconto = $4, data_inicio = $5, data_fim = $6, ativa = $7
     WHERE id_promocao = $8 RETURNING ${colunas}`,
    [nome_promocao, descricao, tipo_desconto, valor_desconto, data_inicio, data_fim, ativa, id]
  );
  return result.rows[0];
}

async function desativar(id) {
  const result = await getPool().query(
    `UPDATE public.promocoes SET ativa = FALSE WHERE id_promocao = $1 RETURNING ${colunas}`,
    [id]
  );
  return result.rows[0];
}

async function listarProdutos(id, { limite, pagina }) {
  const result = await getPool().query(
    `SELECT ${colunasAssociacao} FROM public.promocao_produto
     WHERE id_promocao = $1 ORDER BY id_promocao_produto DESC LIMIT $2 OFFSET $3`,
    [id, limite, (pagina - 1) * limite]
  );
  return result.rows;
}

async function associacaoAtivaExiste(idPromocao, idProduto, idAssociacao, client) {
  const result = await client.query(
    `SELECT EXISTS (SELECT 1 FROM public.promocao_produto
     WHERE id_promocao = $1 AND id_produto = $2 AND ativo = TRUE
     AND ($3::bigint IS NULL OR id_promocao_produto <> $3)) AS existe`,
    [idPromocao, idProduto, idAssociacao]
  );
  return result.rows[0].existe;
}

async function associarProduto(idPromocao, idProduto, client) {
  const result = await client.query(
    `INSERT INTO public.promocao_produto (id_promocao, id_produto)
     VALUES ($1, $2) RETURNING ${colunasAssociacao}`,
    [idPromocao, idProduto]
  );
  return result.rows[0];
}

async function buscarAssociacao(idPromocao, idAssociacao, client) {
  const result = await client.query(
    `SELECT ${colunasAssociacao} FROM public.promocao_produto
     WHERE id_promocao = $1 AND id_promocao_produto = $2 FOR UPDATE`,
    [idPromocao, idAssociacao]
  );
  return result.rows[0];
}

async function alterarAssociacao(idPromocao, idAssociacao, ativo, client) {
  const result = await client.query(
    `UPDATE public.promocao_produto SET ativo = $1
     WHERE id_promocao = $2 AND id_promocao_produto = $3 RETURNING ${colunasAssociacao}`,
    [ativo, idPromocao, idAssociacao]
  );
  return result.rows[0];
}

const consultaPrecos = `SELECT produto.id_produto, produto.preco AS preco_original,
       promocao.id_promocao, promocao.valor_desconto,
       ROUND(produto.preco * (1 - COALESCE(promocao.valor_desconto, 0) / 100), 2) AS preco_com_desconto
     FROM public.produtos produto
     LEFT JOIN LATERAL (
       SELECT p.id_promocao, p.valor_desconto
       FROM public.promocoes p
       JOIN public.promocao_produto pp ON pp.id_promocao = p.id_promocao
       WHERE pp.id_produto = produto.id_produto AND pp.ativo = TRUE AND p.ativa = TRUE
         AND p.data_inicio <= NOW() AND p.data_fim > NOW()
       ORDER BY p.valor_desconto DESC, p.id_promocao ASC
       LIMIT 1
     ) promocao ON TRUE`;

async function consultarPreco(idProduto, client = getPool()) {
  const result = await client.query(`${consultaPrecos} WHERE produto.id_produto = $1`, [idProduto]);
  return result.rows[0];
}

async function consultarPrecos(idsProdutos, client) {
  const result = await client.query(
    `${consultaPrecos} WHERE produto.id_produto = ANY($1::bigint[])`,
    [idsProdutos]
  );
  return result.rows;
}

module.exports = {
  listar, buscarPorId, criar, atualizar, desativar, listarProdutos, associacaoAtivaExiste,
  associarProduto, buscarAssociacao, alterarAssociacao, consultarPreco, consultarPrecos
};
