const { z } = require('zod');
const repository = require('../repositories/promocoes.repository');
const { transaction } = require('../config/db');
const { bigintId, pagination, money, text } = require('../utils/validation');
const { AppError, notFound } = require('../utils/errors');

const dataPromocao = z.iso.datetime({ offset: true }).refine((valor) => {
  const offset = /[+-](\d{2}):\d{2}$/.exec(valor);
  return !valor.startsWith('0000-') && (!offset || Number(offset[1]) <= 15);
}, 'Data ou fuso horário fora do intervalo aceito pelo PostgreSQL.');

const camposPromocao = {
  nome_promocao: text(120),
  descricao: z.string().nullable(),
  tipo_desconto: z.literal('PERCENTUAL'),
  valor_desconto: money.refine((valor) => Math.round(valor * 100) > 0 && valor <= 100, 'O desconto deve ser maior que zero e no máximo 100%.'),
  data_inicio: dataPromocao,
  data_fim: dataPromocao,
  ativa: z.boolean()
};
const criacaoSchema = z.strictObject({
  ...camposPromocao,
  descricao: camposPromocao.descricao.optional(),
  ativa: camposPromocao.ativa.optional()
});
const atualizacaoSchema = z.strictObject(camposPromocao);
const associacaoSchema = z.strictObject({ id_produto: bigintId });
const estadoAssociacaoSchema = z.strictObject({ ativo: z.boolean() });

async function obterPromocao(id, client, bloquear = false) {
  const promocao = await repository.buscarPorId(id, client, bloquear);
  if (!promocao) throw notFound('Promoção não encontrada.');
  return promocao;
}

async function listar(query) {
  return repository.listar(pagination.parse(query));
}

async function buscarPorId(rawId) {
  return obterPromocao(bigintId.parse(rawId));
}

async function criar(input) {
  const dados = criacaoSchema.parse(input);
  return repository.criar({ ...dados, descricao: dados.descricao ?? null, ativa: dados.ativa ?? true });
}

async function atualizar(rawId, input) {
  const id = bigintId.parse(rawId);
  const dados = atualizacaoSchema.parse(input);
  const promocao = await repository.atualizar(id, dados);
  if (!promocao) throw notFound('Promoção não encontrada.');
  return promocao;
}

async function desativar(rawId) {
  const promocao = await repository.desativar(bigintId.parse(rawId));
  if (!promocao) throw notFound('Promoção não encontrada.');
  return promocao;
}

async function listarProdutos(rawId, query) {
  const id = bigintId.parse(rawId);
  const parametros = pagination.parse(query);
  await obterPromocao(id);
  return repository.listarProdutos(id, parametros);
}

async function associarProduto(rawId, input) {
  const id = bigintId.parse(rawId);
  const { id_produto } = associacaoSchema.parse(input);
  return transaction(async (client) => {
    await obterPromocao(id, client, true);
    if (await repository.associacaoAtivaExiste(id, id_produto, null, client)) {
      throw new AppError(409, 'ASSOCIACAO_EXISTENTE', 'O produto já possui associação ativa com esta promoção.');
    }
    return repository.associarProduto(id, id_produto, client);
  });
}

async function alterarAssociacao(rawId, rawAssociacaoId, input) {
  const id = bigintId.parse(rawId);
  const idAssociacao = bigintId.parse(rawAssociacaoId);
  const { ativo } = estadoAssociacaoSchema.parse(input);
  return transaction(async (client) => {
    await obterPromocao(id, client, true);
    const associacao = await repository.buscarAssociacao(id, idAssociacao, client);
    if (!associacao) throw notFound('Associação não encontrada.');
    if (ativo && await repository.associacaoAtivaExiste(id, associacao.id_produto, idAssociacao, client)) {
      throw new AppError(409, 'ASSOCIACAO_EXISTENTE', 'O produto já possui associação ativa com esta promoção.');
    }
    return repository.alterarAssociacao(id, idAssociacao, ativo, client);
  });
}

async function consultarPreco(rawId) {
  const preco = await repository.consultarPreco(bigintId.parse(rawId));
  if (!preco) throw notFound('Produto não encontrado.');
  return preco;
}

module.exports = { listar, buscarPorId, criar, atualizar, desativar, listarProdutos, associarProduto, alterarAssociacao, consultarPreco };
