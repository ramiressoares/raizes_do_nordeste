const { getPool } = require('../config/db');

const colunas = 'id_pedido, canal_pedido, data_hora, observacoes, status, valor_total, id_cliente, id_unidade';
const colunasItem = 'id_item_pedido, preco_unitario, quantidade, subtotal, id_pedido, id_produto, preco_original, percentual_desconto';

async function listar({ limite, pagina, id_unidade }) {
  const offset = (pagina - 1) * limite;
  const query = id_unidade === null
    ? `SELECT ${colunas} FROM public.pedidos
       ORDER BY data_hora DESC, id_pedido DESC
       LIMIT $1 OFFSET $2`
    : `SELECT ${colunas} FROM public.pedidos
       WHERE id_unidade = $1
       ORDER BY data_hora DESC, id_pedido DESC
       LIMIT $2 OFFSET $3`;
  const values = id_unidade === null ? [limite, offset] : [id_unidade, limite, offset];
  const result = await getPool().query(query, values);
  return result.rows;
}

async function buscarPorId(id, client = getPool(), bloquear = false, controleEstoque = false) {
  const result = await client.query(
    `SELECT ${colunas}${controleEstoque ? ', estoque_integrado' : ''} FROM public.pedidos
     WHERE id_pedido = $1${bloquear ? ' FOR UPDATE' : ''}`,
    [id]
  );
  return result.rows[0];
}

async function listarItens(idPedido, client = getPool()) {
  const result = await client.query(
    `SELECT ${colunasItem} FROM public.itens_pedido
     WHERE id_pedido = $1
     ORDER BY id_item_pedido`,
    [idPedido]
  );
  return result.rows;
}

async function criar({ id_cliente, id_unidade, canal_pedido, observacoes, valor_total }, client) {
  const result = await client.query(
    `INSERT INTO public.pedidos (id_cliente, id_unidade, canal_pedido, observacoes, valor_total)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING ${colunas}`,
    [id_cliente, id_unidade, canal_pedido, observacoes, valor_total]
  );
  return result.rows[0];
}

async function criarItem(idPedido, { id_produto, quantidade, preco_unitario, subtotal, preco_original, percentual_desconto }, client) {
  const result = await client.query(
    `INSERT INTO public.itens_pedido (id_pedido, id_produto, quantidade, preco_unitario, subtotal, preco_original, percentual_desconto)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     RETURNING ${colunasItem}`,
    [idPedido, id_produto, quantidade, preco_unitario, subtotal, preco_original, percentual_desconto]
  );
  return result.rows[0];
}

async function atualizarStatus(id, status, client) {
  const result = await client.query(
    `UPDATE public.pedidos
     SET status = $1, estoque_integrado = CASE WHEN $1 = 'CONFIRMADO' THEN TRUE ELSE estoque_integrado END
     WHERE id_pedido = $2
     RETURNING ${colunas}`,
    [status, id]
  );
  return result.rows[0];
}

module.exports = { listar, criar, criarItem, buscarPorId, listarItens, atualizarStatus };
