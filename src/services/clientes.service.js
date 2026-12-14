const clientesRepository = require('../repositories/clientes.repository');
const { z } = require('zod');
const { bigintId } = require('../utils/validation');
const { AppError, notFound } = require('../utils/errors');

const desativacaoSchema = z.strictObject({ ativo: z.literal(false) });

async function listar() {
    return clientesRepository.listar();
}

async function buscarPorId(id) {
    return clientesRepository.buscarPorId(id);
}

async function criar(cliente) {
    if (await clientesRepository.emailExiste(cliente.email)) {
        return null;
    }

    return clientesRepository.criar(cliente);
}

async function atualizar(id, dados) {
    if (!await clientesRepository.buscarPorId(id)) {
        throw notFound('Cliente não encontrado.');
    }

    if (await clientesRepository.emailExiste(dados.email, id)) {
        throw new AppError(409, 'CONFLITO', 'E-mail já cadastrado.');
    }

    const cliente = await clientesRepository.atualizar(id, dados);
    if (!cliente) {
        throw notFound('Cliente não encontrado.');
    }
    return cliente;
}

async function excluir(id) {
    try {
        if (!await clientesRepository.excluir(id)) {
            throw notFound('Cliente não encontrado.');
        }
    } catch (error) {
        if (error.code === '23503') {
            throw new AppError(409, 'CLIENTE_COM_VINCULOS', 'Cliente possui vínculos, histórico ou saldo de fidelidade; utilize a desativação.');
        }
        throw error;
    }
}

async function desativar(rawId, input) {
    const id = bigintId.parse(rawId);
    desativacaoSchema.parse(input);
    const cliente = await clientesRepository.desativar(id);
    if (!cliente) throw notFound('Cliente não encontrado.');
    return cliente;
}

module.exports = { listar, buscarPorId, criar, atualizar, excluir, desativar };
