const service = require('../services/fidelidade.service');

async function consultar(req, res) {
  return res.status(200).json(await service.consultar(req.params.id_cliente));
}

async function listarMovimentacoes(req, res) {
  return res.status(200).json(await service.listarMovimentacoes(req.params.id_cliente, req.query));
}

async function consentir(req, res) {
  return res.status(200).json(await service.consentir(req.params.id_cliente, req.body));
}

async function resgatar(req, res) {
  return res.status(201).json(await service.resgatar(
    req.params.id_cliente, req.body, req.user, req.get('Idempotency-Key')
  ));
}

module.exports = { consultar, listarMovimentacoes, consentir, resgatar };
