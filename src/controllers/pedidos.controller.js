const pedidosService = require('../services/pedidos.service');

async function listar(req, res) {
  const pedidos = await pedidosService.listar(req.query, req.user);
  return res.status(200).json(pedidos);
}

async function criar(req, res) {
  const pedido = await pedidosService.criar(req.body, req.user);
  return res.status(201).json(pedido);
}

async function buscarPorId(req, res) {
  const pedido = await pedidosService.buscarPorId(req.params.id, req.user);
  return res.status(200).json(pedido);
}

async function atualizarStatus(req, res) {
  const pedido = await pedidosService.alterarStatus(req.params.id, req.body, req.user);
  return res.status(200).json(pedido);
}

async function cancelar(req, res) {
  const pedido = await pedidosService.cancelar(req.params.id, req.user);
  return res.status(200).json(pedido);
}

module.exports = { listar, criar, buscarPorId, atualizarStatus, cancelar };
