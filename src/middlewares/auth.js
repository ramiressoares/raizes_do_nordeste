const jwt = require('jsonwebtoken');
const { loadEnv } = require('../config/env');
const { findActiveById } = require('../repositories/auth.repository');
const { AppError } = require('../utils/errors');

async function authenticate(req, res, next) {
  const match = /^Bearer ([^\s]+)$/i.exec(req.get('Authorization') || '');
  if (!match) throw new AppError(401, 'NAO_AUTENTICADO', 'Informe um token Bearer válido.');
  let payload;
  try {
    payload = jwt.verify(match[1], loadEnv().JWT_SECRET, { algorithms: ['HS256'] });
  } catch (error) {
    if (error instanceof jwt.JsonWebTokenError) throw new AppError(401, 'TOKEN_INVALIDO', 'Token inválido ou expirado.');
    throw error;
  }
  if (!payload || typeof payload !== 'object' || typeof payload.sub !== 'string' ||
      !/^[1-9]\d{0,18}$/.test(payload.sub) || BigInt(payload.sub) > 9223372036854775807n) {
    throw new AppError(401, 'TOKEN_INVALIDO', 'Token inválido ou expirado.');
  }
  req.user = await findActiveById(payload.sub);
  if (!req.user) throw new AppError(401, 'TOKEN_INVALIDO', 'Usuário inativo ou inexistente.');
  next();
}

function authorize(...roles) {
  return (req, res, next) => {
    if (!roles.includes(req.user.perfil)) throw new AppError(403, 'ACESSO_NEGADO', 'Perfil sem permissão para esta operação.');
    next();
  };
}

function assertUnit(user, unitId) {
  if (user.perfil !== 'ADMINISTRADOR' && (user.id_unidade == null || String(user.id_unidade) !== String(unitId))) {
    throw new AppError(403, 'ACESSO_NEGADO', 'Operação permitida apenas na unidade do usuário.');
  }
}

module.exports = { authenticate, authorize, assertUnit };
