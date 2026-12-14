const { z } = require('zod');
const pagamentosRepository = require('../repositories/pagamentos.repository');
const pedidosRepository = require('../repositories/pedidos.repository');
const fidelidadeService = require('./fidelidade.service');
const { transaction } = require('../config/db');
const { assertUnit } = require('../middlewares/auth');
const { bigintId, pagination, money } = require('../utils/validation');
const { AppError, notFound } = require('../utils/errors');

const criacaoSchema = z.strictObject({
  id_pedido: bigintId,
  valor_pago: money,
  forma_pagamento: z.enum(['DINHEIRO', 'CARTAO', 'PIX'])
});

function escopoUnidade(usuario) {
  if (usuario.perfil === 'ADMINISTRADOR') return null;
  assertUnit(usuario, usuario.id_unidade);
  return usuario.id_unidade;
}

function validarStatusPedido(pedido) {
  if (!['PENDENTE', 'CONFIRMADO'].includes(pedido.status)) {
    throw new AppError(409, 'STATUS_PEDIDO_INVALIDO', 'Pagamento ou estorno permitido apenas para pedidos pendentes ou confirmados.');
  }
}

async function obterPedido(id, usuario, client, bloquear = false) {
  const pedido = await pedidosRepository.buscarPorId(id, client, bloquear);
  if (!pedido) throw notFound('Pedido não encontrado.');
  assertUnit(usuario, pedido.id_unidade);
  return pedido;
}

async function listar(query, usuario) {
  return pagamentosRepository.listar({ ...pagination.parse(query), id_unidade: escopoUnidade(usuario) });
}

async function buscarPorId(rawId, usuario) {
  const pagamento = await pagamentosRepository.buscarPorId(bigintId.parse(rawId));
  if (!pagamento) throw notFound('Pagamento não encontrado.');
  await obterPedido(pagamento.id_pedido, usuario);
  return pagamento;
}

async function criar(input, usuario) {
  const dados = criacaoSchema.parse(input);
  return transaction(async (client) => {
    const pedido = await obterPedido(dados.id_pedido, usuario, client, true);
    validarStatusPedido(pedido);
    if (Math.round(dados.valor_pago * 100) !== Math.round(Number(pedido.valor_total) * 100)) {
      throw new AppError(409, 'VALOR_PAGAMENTO_INVALIDO', 'O valor pago deve ser igual ao total do pedido.');
    }
    const pagamento = await pagamentosRepository.criar(dados, client);
    const fidelidade = await fidelidadeService.acumularPagamento(pedido, pagamento, usuario, client);
    return { ...pagamento, fidelidade };
  });
}

async function estornar(rawId, usuario) {
  const id = bigintId.parse(rawId);
  return transaction(async (client) => {
    const pagamento = await pagamentosRepository.buscarPorId(id, client);
    if (!pagamento) throw notFound('Pagamento não encontrado.');
    const pedido = await obterPedido(pagamento.id_pedido, usuario, client, true);
    validarStatusPedido(pedido);
    const atual = await pagamentosRepository.buscarPorId(id, client, true);
    if (!atual) throw notFound('Pagamento não encontrado.');
    if (atual.id_pedido !== pagamento.id_pedido) {
      throw new AppError(409, 'PAGAMENTO_ALTERADO', 'O pedido do pagamento foi alterado; tente novamente.');
    }
    if (atual.status_pagamento !== 'APROVADO') {
      throw new AppError(409, 'STATUS_PAGAMENTO_INVALIDO', 'Somente pagamentos aprovados podem ser estornados.');
    }
    await fidelidadeService.estornarPagamento(atual, usuario, client);
    return pagamentosRepository.estornar(id, client);
  });
}

module.exports = { listar, buscarPorId, criar, estornar };
