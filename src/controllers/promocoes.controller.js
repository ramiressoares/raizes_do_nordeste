const service = require('../services/promocoes.service');

async function listar(req, res) {
  return res.status(200).json(await service.listar(req.query));
}

async function buscarPorId(req, res) {
  return res.status(200).json(await service.buscarPorId(req.params.id));
}

async function criar(req, res) {
  return res.status(201).json(await service.criar(req.body));
}

async function atualizar(req, res) {
  return res.status(200).json(await service.atualizar(req.params.id, req.body));
}

async function desativar(req, res) {
  return res.status(200).json(await service.desativar(req.params.id));
}

async function listarProdutos(req, res) {
  return res.status(200).json(await service.listarProdutos(req.params.id, req.query));
}

async function associarProduto(req, res) {
  return res.status(201).json(await service.associarProduto(req.params.id, req.body));
}

async function alterarAssociacao(req, res) {
  return res.status(200).json(await service.alterarAssociacao(req.params.id, req.params.id_associacao, req.body));
}

async function consultarPreco(req, res) {
  return res.status(200).json(await service.consultarPreco(req.params.id_produto));
}

module.exports = { listar, buscarPorId, criar, atualizar, desativar, listarProdutos, associarProduto, alterarAssociacao, consultarPreco };
