const clientesService = require('../services/clientes.service');
const { z } = require('zod');
const { bigintId } = require('../utils/validation');

async function listar(req, res) {
    const clientes = await clientesService.listar();
    res.status(200).json(clientes);
}

async function buscarPorId(req, res) {
    const idValidado = bigintId.safeParse(req.params.id);
    if (!idValidado.success) {
        return res.status(400).json({ mensagem: 'ID inválido.' });
    }

    const cliente = await clientesService.buscarPorId(idValidado.data);
    if (!cliente) {
        return res.status(404).json({ mensagem: 'Cliente não encontrado.' });
    }

    return res.status(200).json(cliente);
}

async function criar(req, res) {
    const { nome, email, telefone } = req.body || {};
    const campos = [nome, email, telefone];

    if (campos.some((campo) => typeof campo !== 'string' || campo.trim() === '')) {
        return res.status(400).json({ mensagem: 'Nome, email e telefone são obrigatórios.' });
    }

    if (!z.string().email().safeParse(email).success) {
        return res.status(400).json({ mensagem: 'Email inválido.' });
    }

    const cliente = await clientesService.criar({ nome, email, telefone });
    if (cliente === null) {
        return res.status(409).json({ mensagem: 'E-mail já cadastrado.' });
    }

    return res.status(201).json(cliente);
}

async function atualizar(req, res) {
    const idValidado = bigintId.safeParse(req.params.id);
    if (!idValidado.success) {
        return res.status(400).json({ mensagem: 'ID inválido.' });
    }

    const { nome, email, telefone } = req.body || {};
    const campos = [nome, email, telefone];
    if (campos.some((campo) => typeof campo !== 'string' || campo.trim() === '')) {
        return res.status(400).json({ mensagem: 'Nome, email e telefone são obrigatórios.' });
    }

    if (!z.string().email().safeParse(email).success) {
        return res.status(400).json({ mensagem: 'Email inválido.' });
    }

    const cliente = await clientesService.atualizar(idValidado.data, { nome, email, telefone });
    return res.status(200).json(cliente);
}

async function excluir(req, res) {
    const idValidado = bigintId.safeParse(req.params.id);
    if (!idValidado.success) {
        return res.status(400).json({ mensagem: 'ID inválido.' });
    }

    await clientesService.excluir(idValidado.data);
    return res.status(204).end();
}

async function desativar(req, res) {
    const cliente = await clientesService.desativar(req.params.id, req.body);
    return res.status(200).json(cliente);
}

module.exports = { listar, buscarPorId, criar, atualizar, excluir, desativar };
