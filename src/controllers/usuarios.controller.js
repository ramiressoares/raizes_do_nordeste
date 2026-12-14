const usuariosService = require('../services/usuarios.service');

async function listar(req, res) {
  return res.status(200).json(await usuariosService.listar(req.query));
}

async function buscarPorId(req, res) {
  return res.status(200).json(await usuariosService.buscarPorId(req.params.id));
}

async function criar(req, res) {
  const usuario = await usuariosService.criar(req.body);
  return res.status(201).json(usuario);
}

async function atualizar(req, res) {
  return res.status(200).json(await usuariosService.atualizar(req.params.id, req.body, req.user));
}

async function substituir(req, res) {
  return res.status(200).json(await usuariosService.substituir(req.params.id, req.body, req.user));
}

async function desativar(req, res) {
  await usuariosService.desativar(req.params.id, req.user);
  return res.status(204).end();
}

module.exports = { listar, buscarPorId, criar, atualizar, substituir, desativar };
