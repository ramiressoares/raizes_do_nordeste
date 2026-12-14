const produtosService = require('../services/produtos.service');

async function listar(req, res) {
  const produtos = await produtosService.listar();
  return res.status(200).json(produtos);
}

async function buscarPorId(req, res) {
  const produto = await produtosService.buscarPorId(req.params.id);
  return res.status(200).json(produto);
}

async function criar(req, res) {
  const produto = await produtosService.criar(req.body);
  return res.status(201).json(produto);
}

async function atualizar(req, res) {
  const produto = await produtosService.atualizar(req.params.id, req.body);
  return res.status(200).json(produto);
}

async function excluir(req, res) {
  await produtosService.excluir(req.params.id);
  return res.status(204).end();
}

module.exports = { listar, buscarPorId, criar, atualizar, excluir };
