const { z } = require('zod');
const repository = require('../repositories/fidelidade.repository');
const { transaction } = require('../config/db');
const { loadEnv } = require('../config/env');
const { bigintId, pagination } = require('../utils/validation');
const { AppError, notFound } = require('../utils/errors');

const consentimentoSchema = z.strictObject({ consentimento: z.boolean() });
const resgateSchema = z.strictObject({ pontos: z.number().int().min(1).max(2147483647) });
const chaveIdempotenciaSchema = z.string().trim().min(1).max(128);

async function obterFidelidade(id, client, bloquear = false) {
  const fidelidade = await repository.buscarPorCliente(id, client, bloquear);
  if (!fidelidade) throw notFound('Cadastro de fidelidade não encontrado.');
  return fidelidade;
}

async function consultar(rawId) {
  return obterFidelidade(bigintId.parse(rawId));
}

async function listarMovimentacoes(rawId, query) {
  const id = bigintId.parse(rawId);
  const parametros = pagination.parse(query);
  const fidelidade = await obterFidelidade(id);
  return repository.listarMovimentacoes(fidelidade.id_fidelidade, parametros);
}

async function consentir(rawId, input) {
  const id = bigintId.parse(rawId);
  const { consentimento } = consentimentoSchema.parse(input);
  return transaction(async (client) => {
    if (!await repository.clienteExiste(id, client)) throw notFound('Cliente não encontrado.');
    return repository.definirConsentimento(id, consentimento, client);
  });
}

async function resgatar(rawId, input, usuario, rawChave) {
  const id = bigintId.parse(rawId);
  const { pontos } = resgateSchema.parse(input);
  const chave = chaveIdempotenciaSchema.parse(rawChave);
  return transaction(async (client) => {
    const fidelidade = await obterFidelidade(id, client, true);
    const anterior = await repository.buscarResgatePorChave(fidelidade.id_fidelidade, chave, client);
    if (anterior) {
      if (anterior.movimentacao.pontos !== pontos) {
        throw new AppError(409, 'CHAVE_IDEMPOTENCIA_CONFLITANTE', 'A chave de idempotência já foi usada com outra quantidade de pontos.');
      }
      return anterior;
    }
    if (!fidelidade.consentimento) {
      throw new AppError(409, 'CONSENTIMENTO_NECESSARIO', 'O cliente não autorizou o programa de fidelidade.');
    }
    if (pontos > fidelidade.pontos_saldo) {
      throw new AppError(409, 'SALDO_INSUFICIENTE', 'Saldo de pontos insuficiente.');
    }
    const atualizado = await repository.atualizarSaldo(fidelidade.id_fidelidade, fidelidade.pontos_saldo - pontos, client);
    const movimentacao = await repository.criarMovimentacao(fidelidade.id_fidelidade, {
      id_pagamento: null, id_usuario: usuario.id_usuario, tipo_movimentacao: 'RESGATE', pontos,
      chave_idempotencia: chave, fidelidade_apos: atualizado
    }, client);
    return { fidelidade: atualizado, movimentacao };
  });
}

function calcularPontos(valorPago, taxa) {
  const [inteiro, fracao = ''] = taxa.split('.');
  const multiplicador = BigInt(inteiro + fracao);
  const centavos = BigInt(valorPago.replace('.', ''));
  return centavos * multiplicador / (100n * 10n ** BigInt(fracao.length));
}

async function acumularPagamento(pedido, pagamento, usuario, client) {
  if (pedido.id_cliente == null) return { status: 'SEM_CLIENTE', pontos: 0 };
  const fidelidade = await repository.buscarPorCliente(pedido.id_cliente, client, true);
  if (!fidelidade || !fidelidade.consentimento) return { status: 'SEM_CONSENTIMENTO', pontos: 0 };
  const taxa = loadEnv().FIDELIDADE_PONTOS_POR_REAL;
  if (taxa === undefined) return { status: 'TAXA_NAO_CONFIGURADA', pontos: 0 };
  const pontos = calcularPontos(pagamento.valor_pago, taxa);
  if (pontos === 0n) return { status: 'SEM_PONTOS', pontos: 0 };
  if (pontos + BigInt(fidelidade.pontos_saldo) > 2147483647n) {
    throw new AppError(409, 'LIMITE_PONTOS', 'O acúmulo excede o limite de pontos permitido.');
  }
  const quantidade = Number(pontos);
  await repository.atualizarSaldo(fidelidade.id_fidelidade, fidelidade.pontos_saldo + quantidade, client);
  await repository.criarMovimentacao(fidelidade.id_fidelidade, {
    id_pagamento: pagamento.id_pagamento, id_usuario: usuario.id_usuario, tipo_movimentacao: 'ACUMULO', pontos: quantidade
  }, client);
  return { status: 'ACUMULADO', pontos: quantidade };
}

async function estornarPagamento(pagamento, usuario, client) {
  const acumulo = await repository.buscarAcumulo(pagamento.id_pagamento, client);
  if (!acumulo) return;
  const fidelidade = await repository.buscarPorId(acumulo.id_fidelidade, client, true);
  if (!fidelidade) throw notFound('Cadastro de fidelidade não encontrado.');
  if (fidelidade.pontos_saldo < acumulo.pontos) {
    throw new AppError(409, 'SALDO_INSUFICIENTE', 'Saldo insuficiente para estornar os pontos do pagamento.');
  }
  await repository.atualizarSaldo(fidelidade.id_fidelidade, fidelidade.pontos_saldo - acumulo.pontos, client);
  await repository.criarMovimentacao(fidelidade.id_fidelidade, {
    id_pagamento: pagamento.id_pagamento, id_usuario: usuario.id_usuario,
    tipo_movimentacao: 'ESTORNO', pontos: acumulo.pontos
  }, client);
}

module.exports = { consultar, listarMovimentacoes, consentir, resgatar, acumularPagamento, estornarPagamento };
