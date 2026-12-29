const { getPool } = require('../config/db');

const colunas = 'id_pagamento, id_pedido, valor_pago, forma_pagamento, status_pagamento, transacao_gateway, data_pagamento';
const colunasQualificadas = colunas.split(', ').map((coluna) => `p.${coluna}`).join(', ');

async function listar({ limite, pagina, id_unidade }) {
  const offset = (pagina - 1) * limite;
  const query = id_unidade === null
    ? `SELECT ${colunasQualificadas} FROM public.pagamentos p JOIN public.pedidos d ON d.id_pedido = p.id_pedido
       ORDER BY p.data_pagamento DESC, p.id_pagamento DESC LIMIT $1 OFFSET $2`
    : `SELECT ${colunasQualificadas} FROM public.pagamentos p JOIN public.pedidos d ON d.id_pedido = p.id_pedido
       WHERE d.id_unidade = $1 ORDER BY p.data_pagamento DESC, p.id_pagamento DESC LIMIT $2 OFFSET $3`;
  const values = id_unidade === null ? [limite, offset] : [id_unidade, limite, offset];
  return (await getPool().query(query, values)).rows;
}

async function buscarPorId(id, client = getPool(), bloquear = false) {
  const result = await client.query(
    `SELECT ${colunas} FROM public.pagamentos WHERE id_pagamento = $1${bloquear ? ' FOR UPDATE' : ''}`,
    [id]
  );
  return result.rows[0];
}

async function criar({ id_pedido, valor_pago, forma_pagamento }, client) {
  const result = await client.query(
    `INSERT INTO public.pagamentos (id_pedido, valor_pago, forma_pagamento)
     VALUES ($1, $2, $3) RETURNING ${colunas}`,
    [id_pedido, valor_pago, forma_pagamento]
  );
  return result.rows[0];
}

async function estornar(id, client) {
  const result = await client.query(
    `UPDATE public.pagamentos SET status_pagamento = 'ESTORNADO'
     WHERE id_pagamento = $1 RETURNING ${colunas}`,
    [id]
  );
  return result.rows[0];
}

async function existeAprovado(idPedido, client, valorEsperado = null) {
  const result = await client.query(
    `SELECT EXISTS (SELECT 1 FROM public.pagamentos
     WHERE id_pedido = $1 AND status_pagamento = 'APROVADO'
       AND ($2::numeric IS NULL OR valor_pago = $2::numeric)) AS existe`,
    [idPedido, valorEsperado]
  );
  return result.rows[0].existe;
}

module.exports = { listar, buscarPorId, criar, estornar, existeAprovado };
