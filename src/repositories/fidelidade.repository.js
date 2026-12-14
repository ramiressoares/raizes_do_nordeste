const { getPool } = require('../config/db');

const colunas = 'id_fidelidade, id_cliente, pontos_saldo, consentimento, data_consentimento, data_atualizacao';
const colunasMovimentacao = 'id_movimentacao_fidelidade, id_fidelidade, id_pagamento, id_usuario, tipo_movimentacao, pontos, data_movimentacao';

async function clienteExiste(id, client = getPool()) {
  const result = await client.query('SELECT 1 FROM public.clientes WHERE id_cliente = $1', [id]);
  return result.rowCount > 0;
}

async function buscarPorCliente(id, client = getPool(), bloquear = false) {
  const result = await client.query(
    `SELECT ${colunas} FROM public.fidelidade WHERE id_cliente = $1${bloquear ? ' FOR UPDATE' : ''}`,
    [id]
  );
  return result.rows[0];
}

async function buscarPorId(id, client, bloquear = false) {
  const result = await client.query(
    `SELECT ${colunas} FROM public.fidelidade WHERE id_fidelidade = $1${bloquear ? ' FOR UPDATE' : ''}`,
    [id]
  );
  return result.rows[0];
}

async function definirConsentimento(id, consentimento, client) {
  const result = await client.query(
    `INSERT INTO public.fidelidade (id_cliente, consentimento, data_consentimento)
     VALUES ($1, $2, CASE WHEN $2 THEN NOW() ELSE NULL END)
     ON CONFLICT (id_cliente) DO UPDATE SET
       consentimento = EXCLUDED.consentimento,
       data_consentimento = CASE
         WHEN EXCLUDED.consentimento AND NOT fidelidade.consentimento THEN NOW()
         ELSE fidelidade.data_consentimento
       END,
       data_atualizacao = NOW()
     RETURNING ${colunas}`,
    [id, consentimento]
  );
  return result.rows[0];
}

async function atualizarSaldo(id, saldo, client) {
  const result = await client.query(
    `UPDATE public.fidelidade SET pontos_saldo = $1, data_atualizacao = NOW()
     WHERE id_fidelidade = $2 RETURNING ${colunas}`,
    [saldo, id]
  );
  return result.rows[0];
}

async function criarMovimentacao(id, { id_pagamento, id_usuario, tipo_movimentacao, pontos, chave_idempotencia, fidelidade_apos }, client) {
  const result = await client.query(
    `INSERT INTO public.movimentacoes_fidelidade
       (id_fidelidade, id_pagamento, id_usuario, tipo_movimentacao, pontos, chave_idempotencia, fidelidade_apos)
     VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING ${colunasMovimentacao}`,
    [id, id_pagamento, id_usuario, tipo_movimentacao, pontos, chave_idempotencia ?? null,
      fidelidade_apos ? JSON.stringify(fidelidade_apos) : null]
  );
  return result.rows[0];
}

async function buscarResgatePorChave(id, chave, client) {
  const result = await client.query(
    `SELECT ${colunasMovimentacao}, fidelidade_apos FROM public.movimentacoes_fidelidade
     WHERE id_fidelidade = $1 AND chave_idempotencia = $2`,
    [id, chave]
  );
  if (!result.rows[0]) return undefined;
  const { fidelidade_apos, ...movimentacao } = result.rows[0];
  return { fidelidade: fidelidade_apos, movimentacao };
}

async function listarMovimentacoes(id, { limite, pagina }) {
  const result = await getPool().query(
    `SELECT ${colunasMovimentacao} FROM public.movimentacoes_fidelidade
     WHERE id_fidelidade = $1 ORDER BY id_movimentacao_fidelidade DESC LIMIT $2 OFFSET $3`,
    [id, limite, (pagina - 1) * limite]
  );
  return result.rows;
}

async function buscarAcumulo(idPagamento, client) {
  const result = await client.query(
    `SELECT ${colunasMovimentacao} FROM public.movimentacoes_fidelidade
     WHERE id_pagamento = $1 AND tipo_movimentacao = 'ACUMULO'`,
    [idPagamento]
  );
  return result.rows[0];
}

module.exports = {
  clienteExiste, buscarPorCliente, buscarPorId, definirConsentimento, atualizarSaldo,
  criarMovimentacao, buscarResgatePorChave, listarMovimentacoes, buscarAcumulo
};
