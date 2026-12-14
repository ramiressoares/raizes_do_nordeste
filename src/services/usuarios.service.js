const bcrypt = require('bcryptjs');
const { z } = require('zod');
const repository = require('../repositories/usuarios.repository');
const { transaction } = require('../config/db');
const { bigintId, pagination, password, text } = require('../utils/validation');
const { AppError, notFound } = require('../utils/errors');

const camposUsuario = z.strictObject({
  nome: text(255),
  email: z.string().trim().email().max(255).transform((value) => value.toLowerCase()),
  senha: password,
  id_unidade: bigintId.nullable(),
  perfil: z.enum(['ADMINISTRADOR', 'GERENTE', 'ATENDENTE', 'COZINHA']),
  ativo: z.boolean()
});
const usuarioSchema = camposUsuario.refine((usuario) => usuario.perfil === 'ADMINISTRADOR' || usuario.id_unidade !== null, {
  path: ['id_unidade'],
  message: 'A unidade é obrigatória para este perfil.'
});
const usuarioCompletoSchema = camposUsuario.omit({ senha: true }).extend({ senha: password.optional() });

async function listar(query) {
  return repository.listar(pagination.parse(query));
}

async function buscarPorId(rawId) {
  const usuario = await repository.buscarPorId(bigintId.parse(rawId));
  if (!usuario) throw notFound('Usuário não encontrado.');
  return usuario;
}

async function criar(input) {
  const { senha, ...usuario } = usuarioSchema.parse(input);
  const senha_hash = await bcrypt.hash(senha, 12);
  return repository.criar({ ...usuario, senha_hash });
}

async function atualizarDados(rawId, input, user, completo) {
  const id = bigintId.parse(rawId);
  const dados = (completo ? usuarioCompletoSchema : camposUsuario.partial()).parse(input);
  if (Object.keys(dados).length === 0) throw new AppError(400, 'VALIDACAO', 'Informe ao menos um campo.');
  if (!completo && id === String(user.id_usuario) && (dados.perfil !== undefined || dados.ativo !== undefined)) {
    throw new AppError(400, 'OPERACAO_INVALIDA', 'Não é permitido alterar seu próprio perfil ou estado.');
  }
  if (dados.senha !== undefined) {
    dados.senha_hash = await bcrypt.hash(dados.senha, 12);
    delete dados.senha;
  }

  return transaction(async (client) => {
    const atual = await repository.buscarPorId(id, client, true);
    if (!atual) throw notFound('Usuário não encontrado.');
    if (completo && id === String(user.id_usuario) && (dados.perfil !== atual.perfil || dados.ativo !== atual.ativo)) {
      throw new AppError(400, 'OPERACAO_INVALIDA', 'Não é permitido alterar seu próprio perfil ou estado.');
    }
    const perfil = dados.perfil === undefined ? atual.perfil : dados.perfil;
    const unidade = dados.id_unidade === undefined ? atual.id_unidade : dados.id_unidade;
    if (perfil !== 'ADMINISTRADOR' && unidade == null) {
      throw new AppError(400, 'VALIDACAO', 'A unidade é obrigatória para este perfil.');
    }
    return repository.atualizar(id, dados, client);
  });
}

async function atualizar(rawId, input, user) {
  return atualizarDados(rawId, input, user, false);
}

async function substituir(rawId, input, user) {
  return atualizarDados(rawId, input, user, true);
}

async function desativar(rawId, user) {
  await atualizar(rawId, { ativo: false }, user);
}

module.exports = { listar, buscarPorId, criar, atualizar, substituir, desativar };
