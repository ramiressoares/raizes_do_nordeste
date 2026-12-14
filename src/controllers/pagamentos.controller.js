const pagamentosService = require('../services/pagamentos.service');

async function listar(req, res) {
  return res.status(200).json(await pagamentosService.listar(req.query, req.user));
}

async function buscarPorId(req, res) {
  return res.status(200).json(await pagamentosService.buscarPorId(req.params.id, req.user));
}

async function criar(req, res) {
  return res.status(201).json(await pagamentosService.criar(req.body, req.user));
}

async function estornar(req, res) {
  return res.status(200).json(await pagamentosService.estornar(req.params.id, req.user));
}

module.exports = { listar, buscarPorId, criar, estornar };
