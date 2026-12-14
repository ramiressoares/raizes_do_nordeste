const unidadesService = require('../services/unidades.service');

async function listar(req, res) {
  const unidades = await unidadesService.listar();
  return res.status(200).json(unidades);
}

async function buscarPorId(req, res) {
  const unidade = await unidadesService.buscarPorId(req.params.id);
  return res.status(200).json(unidade);
}

async function criar(req, res) {
  const unidade = await unidadesService.criar(req.body);
  return res.status(201).json(unidade);
}

async function atualizar(req, res) {
  const unidade = await unidadesService.atualizar(req.params.id, req.body);
  return res.status(200).json(unidade);
}

async function desativar(req, res) {
  const unidade = await unidadesService.desativar(req.params.id, req.body);
  return res.status(200).json(unidade);
}

module.exports = { listar, buscarPorId, criar, atualizar, desativar };
