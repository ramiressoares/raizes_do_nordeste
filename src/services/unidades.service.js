const { z } = require('zod');
const unidadesRepository = require('../repositories/unidades.repository');
const { bigintId } = require('../utils/validation');
const { notFound } = require('../utils/errors');

const varchar255 = z.string().refine(
  (value) => Array.from(value).length <= 255,
  'O campo deve ter no máximo 255 caracteres.'
);

const camposOpcionais = {
  cep: varchar255.nullable().optional(),
  cidade: varchar255.nullable().optional(),
  cnpj: varchar255.nullable().optional(),
  estado: varchar255.nullable().optional(),
  logradouro: varchar255.nullable().optional(),
  nome: varchar255.nullable().optional(),
  numero: varchar255.nullable().optional(),
  telefone: varchar255.nullable().optional()
};

const unidadeCriacaoSchema = z.strictObject({
  ativo: z.boolean(),
  ...camposOpcionais
});

const unidadeAtualizacaoSchema = z.strictObject({
  ativo: z.boolean(),
  cep: varchar255.nullable(),
  cidade: varchar255.nullable(),
  cnpj: varchar255.nullable(),
  estado: varchar255.nullable(),
  logradouro: varchar255.nullable(),
  nome: varchar255.nullable(),
  numero: varchar255.nullable(),
  telefone: varchar255.nullable()
});

const desativacaoSchema = z.strictObject({ ativo: z.literal(false) });

async function listar() {
  return unidadesRepository.listar();
}

async function buscarPorId(rawId) {
  const id = bigintId.parse(rawId);
  const unidade = await unidadesRepository.buscarPorId(id);
  if (!unidade) throw notFound('Unidade não encontrada.');
  return unidade;
}

async function criar(input) {
  const unidade = unidadeCriacaoSchema.parse(input);
  return unidadesRepository.criar(unidade);
}

async function atualizar(rawId, input) {
  const id = bigintId.parse(rawId);
  const dados = unidadeAtualizacaoSchema.parse(input);
  const unidade = await unidadesRepository.atualizar(id, dados);
  if (!unidade) throw notFound('Unidade não encontrada.');
  return unidade;
}

async function desativar(rawId, input) {
  const id = bigintId.parse(rawId);
  desativacaoSchema.parse(input);
  const unidade = await unidadesRepository.desativar(id);
  if (!unidade) throw notFound('Unidade não encontrada.');
  return unidade;
}

module.exports = { listar, buscarPorId, criar, atualizar, desativar };
