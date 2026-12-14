const estoqueService = require('../services/estoque.service');

async function listar(req, res) {
  return res.status(200).json(await estoqueService.listar(req.query, req.user));
}

async function buscarPorId(req, res) {
  return res.status(200).json(await estoqueService.buscarPorId(req.params.id, req.user));
}

async function criar(req, res) {
  return res.status(201).json(await estoqueService.criar(req.body, req.user));
}

async function ajustar(req, res) {
  return res.status(200).json(await estoqueService.ajustar(req.params.id, req.body, req.user));
}

async function listarMovimentacoes(req, res) {
  return res.status(200).json(await estoqueService.listarMovimentacoes(req.params.id, req.query, req.user));
}

async function movimentar(req, res) {
  return res.status(201).json(await estoqueService.movimentar(req.params.id, req.body, req.user));
}

module.exports = { listar, buscarPorId, criar, ajustar, listarMovimentacoes, movimentar };
