const bcrypt = require('bcryptjs');
const { z } = require('zod');
const repository = require('../repositories/resource.repository');
const { transaction } = require('../config/db');
const { assertUnit } = require('../middlewares/auth');
const { id, pagination } = require('../utils/validation');
const { AppError, notFound } = require('../utils/errors');

function parseId(value) {
  return id.parse(value);
}

async function list(config, user, query) {
  return repository.list(config, user, pagination.parse(query));
}

async function get(config, user, rawId) {
  const value = parseId(rawId);
  if (config.unitKey) assertUnit(user, value);
  const record = await repository.find(config, value);
  if (!record) throw notFound();
  return record;
}

async function prepare(config, input, partial) {
  const data = (partial ? config.schema.partial() : config.schema).parse(input);
  if (Object.keys(data).length === 0) throw new AppError(400, 'VALIDACAO', 'Informe ao menos um campo.');
  if (config.table === 'usuarios' && data.senha) {
    data.senha_hash = await bcrypt.hash(data.senha, 12);
    delete data.senha;
  }
  return data;
}

async function create(config, input) {
  const data = await prepare(config, input, false);
  if (config.table === 'clientes') {
    return transaction(async (client) => {
      const record = await repository.create(config, data, client);
      await client.query('INSERT INTO fidelidade (cliente_id) VALUES ($1)', [record.id]);
      return record;
    });
  }
  return repository.create(config, data);
}

async function update(config, user, rawId, input) {
  const value = parseId(rawId);
  const data = await prepare(config, input, true);
  if (config.table === 'usuarios' && value === user.id && (data.perfil !== undefined || data.ativo !== undefined)) {
    throw new AppError(400, 'OPERACAO_INVALIDA', 'Não é permitido alterar seu próprio perfil ou estado.');
  }
  const record = await repository.update(config, value, data);
  if (!record) throw notFound();
  return record;
}

async function remove(config, user, rawId) {
  const value = parseId(rawId);
  if (config.table === 'usuarios' && value === user.id) throw new AppError(400, 'OPERACAO_INVALIDA', 'Não é permitido excluir seu próprio usuário.');
  if (!(await repository.remove(config, value))) throw notFound();
}

module.exports = { list, get, create, update, remove };
