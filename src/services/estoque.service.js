const { z } = require('zod');
const estoqueRepository = require('../repositories/estoque.repository');
const { transaction } = require('../config/db');
const { assertUnit } = require('../middlewares/auth');
const { bigintId, pagination } = require('../utils/validation');
const { AppError, notFound } = require('../utils/errors');

const quantidade = z.number().int().min(0).max(2147483647);
const motivo = z.string().trim().min(1);
const criacaoSchema = z.strictObject({
  id_unidade: bigintId,
  id_produto: bigintId,
  quantidade_minima: quantidade.optional()
});
const ajusteSchema = z.strictObject({
  quantidade_atual: quantidade.optional(),
  quantidade_minima: quantidade.optional(),
  motivo: motivo.optional()
}).refine((dados) => dados.quantidade_atual !== undefined || dados.quantidade_minima !== undefined, {
  message: 'Informe a quantidade atual ou mínima.'
}).refine((dados) => dados.quantidade_atual === undefined || dados.motivo !== undefined, {
  path: ['motivo'],
  message: 'Informe o motivo do ajuste de quantidade.'
});
const movimentacaoSchema = z.strictObject({
  tipo_movimentacao: z.enum(['ENTRADA', 'SAIDA']),
  quantidade: quantidade.min(1),
  motivo
});

function escopoUnidade(usuario) {
  if (usuario.perfil === 'ADMINISTRADOR') return null;
  assertUnit(usuario, usuario.id_unidade);
  return usuario.id_unidade;
}

async function obterEstoque(id, usuario, client, bloquear = false) {
  const estoque = await estoqueRepository.buscarPorId(id, client, bloquear);
  if (!estoque) throw notFound('Estoque não encontrado.');
  assertUnit(usuario, estoque.id_unidade);
  return estoque;
}

async function listar(query, usuario) {
  return estoqueRepository.listar({ ...pagination.parse(query), id_unidade: escopoUnidade(usuario) });
}

async function buscarPorId(rawId, usuario) {
  return obterEstoque(bigintId.parse(rawId), usuario);
}

async function criar(input, usuario) {
  const dados = criacaoSchema.parse(input);
  assertUnit(usuario, dados.id_unidade);
  return estoqueRepository.criar({ ...dados, quantidade_minima: dados.quantidade_minima ?? 0 });
}

async function ajustar(rawId, input, usuario) {
  const id = bigintId.parse(rawId);
  const dados = ajusteSchema.parse(input);
  return transaction(async (client) => {
    const estoque = await obterEstoque(id, usuario, client, true);
    const atual = dados.quantidade_atual ?? estoque.quantidade_atual;
    const minima = dados.quantidade_minima ?? estoque.quantidade_minima;
    const diferenca = atual - estoque.quantidade_atual;
    const atualizado = await estoqueRepository.atualizar(id, atual, minima, client);
    if (diferenca !== 0) {
      await estoqueRepository.criarMovimentacao(id, {
        tipo_movimentacao: diferenca > 0 ? 'ENTRADA' : 'SAIDA',
        quantidade: Math.abs(diferenca),
        motivo: dados.motivo
      }, client);
    }
    return atualizado;
  });
}

async function listarMovimentacoes(rawId, query, usuario) {
  const id = bigintId.parse(rawId);
  const parametros = pagination.parse(query);
  await obterEstoque(id, usuario);
  return estoqueRepository.listarMovimentacoes(id, parametros);
}

async function movimentar(rawId, input, usuario) {
  const id = bigintId.parse(rawId);
  const dados = movimentacaoSchema.parse(input);
  return transaction(async (client) => {
    const estoque = await obterEstoque(id, usuario, client, true);
    const atual = estoque.quantidade_atual + (dados.tipo_movimentacao === 'ENTRADA' ? dados.quantidade : -dados.quantidade);
    if (atual < 0 || atual > 2147483647) {
      throw new AppError(409, 'QUANTIDADE_INVALIDA', 'A movimentação resulta em quantidade fora dos limites do estoque.');
    }
    const atualizado = await estoqueRepository.atualizar(id, atual, estoque.quantidade_minima, client);
    const movimentacao = await estoqueRepository.criarMovimentacao(id, dados, client);
    return { estoque: atualizado, movimentacao };
  });
}

module.exports = { listar, buscarPorId, criar, ajustar, listarMovimentacoes, movimentar };
