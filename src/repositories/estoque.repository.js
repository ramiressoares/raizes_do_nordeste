const { getPool } = require('../config/db');

const colunas = 'id_estoque, id_unidade, id_produto, quantidade_atual, quantidade_minima, data_atualizacao';
const colunasMovimentacao = 'id_movimentacao, id_estoque, tipo_movimentacao, quantidade, motivo, data_movimentacao';

async function listar({ limite, pagina, id_unidade }) {
  const offset = (pagina - 1) * limite;
  const query = id_unidade === null
    ? `SELECT ${colunas} FROM public.estoque ORDER BY id_estoque DESC LIMIT $1 OFFSET $2`
    : `SELECT ${colunas} FROM public.estoque WHERE id_unidade = $1 ORDER BY id_estoque DESC LIMIT $2 OFFSET $3`;
  const values = id_unidade === null ? [limite, offset] : [id_unidade, limite, offset];
  return (await getPool().query(query, values)).rows;
}

async function buscarPorId(id, client = getPool(), bloquear = false) {
  const result = await client.query(
    `SELECT ${colunas} FROM public.estoque WHERE id_estoque = $1${bloquear ? ' FOR UPDATE' : ''}`,
    [id]
  );
  return result.rows[0];
}

async function bloquearPorProdutos(idUnidade, idsProdutos, client) {
  const result = await client.query(
    `SELECT ${colunas} FROM public.estoque
     WHERE id_unidade = $1 AND id_produto = ANY($2::bigint[])
     ORDER BY id_produto FOR UPDATE`,
    [idUnidade, idsProdutos]
  );
  return result.rows;
}

async function criar({ id_unidade, id_produto, quantidade_minima }) {
  const result = await getPool().query(
    `INSERT INTO public.estoque (id_unidade, id_produto, quantidade_minima)
     VALUES ($1, $2, $3) RETURNING ${colunas}`,
    [id_unidade, id_produto, quantidade_minima]
  );
  return result.rows[0];
}

async function atualizar(id, quantidade_atual, quantidade_minima, client) {
  const result = await client.query(
    `UPDATE public.estoque SET quantidade_atual = $1, quantidade_minima = $2, data_atualizacao = NOW()
     WHERE id_estoque = $3 RETURNING ${colunas}`,
    [quantidade_atual, quantidade_minima, id]
  );
  return result.rows[0];
}

async function criarMovimentacao(id, { tipo_movimentacao, quantidade, motivo }, client) {
  const result = await client.query(
    `INSERT INTO public.movimentacoes_estoque (id_estoque, tipo_movimentacao, quantidade, motivo)
     VALUES ($1, $2, $3, $4) RETURNING ${colunasMovimentacao}`,
    [id, tipo_movimentacao, quantidade, motivo]
  );
  return result.rows[0];
}

async function criarMovimentacaoPedido(id, idPedido, { tipo_movimentacao, quantidade, motivo }, client) {
  const result = await client.query(
    `INSERT INTO public.movimentacoes_estoque (id_estoque, id_pedido, tipo_movimentacao, quantidade, motivo)
     VALUES ($1, $2, $3, $4, $5) RETURNING ${colunasMovimentacao}`,
    [id, idPedido, tipo_movimentacao, quantidade, motivo]
  );
  return result.rows[0];
}

async function listarMovimentacoesPedido(idPedido, client) {
  const result = await client.query(
    `SELECT m.id_estoque, m.tipo_movimentacao, m.quantidade, e.id_unidade, e.id_produto
     FROM public.movimentacoes_estoque m
     JOIN public.estoque e ON e.id_estoque = m.id_estoque
     WHERE m.id_pedido = $1`,
    [idPedido]
  );
  return result.rows;
}

async function listarMovimentacoes(id, { limite, pagina }) {
  const result = await getPool().query(
    `SELECT ${colunasMovimentacao} FROM public.movimentacoes_estoque
     WHERE id_estoque = $1 ORDER BY id_movimentacao DESC LIMIT $2 OFFSET $3`,
    [id, limite, (pagina - 1) * limite]
  );
  return result.rows;
}

module.exports = {
  listar, buscarPorId, bloquearPorProdutos, criar, atualizar, criarMovimentacao,
  criarMovimentacaoPedido, listarMovimentacoesPedido, listarMovimentacoes
};
