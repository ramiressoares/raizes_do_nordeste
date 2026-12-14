const { z } = require('zod');
const produtosRepository = require('../repositories/produtos.repository');
const { id, money, text } = require('../utils/validation');
const { notFound } = require('../utils/errors');

const produtoSchema = z.strictObject({
  nome: text(120),
  descricao: z.string().trim().min(1).nullable().optional(),
  preco: money,
  ativo: z.boolean().optional()
});

const produtoAtualizacaoSchema = z.strictObject({
  nome: text(120),
  descricao: z.string().trim().min(1).nullable(),
  preco: money,
  ativo: z.boolean()
});

async function listar() {
  return produtosRepository.listar();
}

async function buscarPorId(rawId) {
  const produtoId = id.parse(rawId);
  const produto = await produtosRepository.buscarPorId(produtoId);
  if (!produto) throw notFound('Produto não encontrado.');
  return produto;
}

async function criar(input) {
  const produto = produtoSchema.parse(input);
  return produtosRepository.criar({
    ...produto,
    descricao: produto.descricao ?? null,
    ativo: produto.ativo ?? true
  });
}

async function atualizar(rawId, input) {
  const produtoId = id.parse(rawId);
  const produto = produtoAtualizacaoSchema.parse(input);
  const atualizado = await produtosRepository.atualizar(produtoId, produto);
  if (!atualizado) throw notFound('Produto não encontrado.');
  return atualizado;
}

async function excluir(rawId) {
  const produtoId = id.parse(rawId);
  if (!await produtosRepository.excluir(produtoId)) {
    throw notFound('Produto não encontrado.');
  }
}

module.exports = { listar, buscarPorId, criar, atualizar, excluir };
