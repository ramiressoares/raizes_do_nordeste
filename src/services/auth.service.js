const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { z } = require('zod');
const repository = require('../repositories/auth.repository');
const { loadEnv } = require('../config/env');
const { AppError } = require('../utils/errors');

const loginSchema = z.strictObject({
  email: z.string().trim().email().max(255).transform((value) => value.toLowerCase()),
  senha: z.string().min(1).max(72).refine((value) => Buffer.byteLength(value, 'utf8') <= 72, 'Senha deve ter no máximo 72 bytes')
});

async function login(input) {
  const { email, senha } = loginSchema.parse(input);
  const user = await repository.findByEmail(email);
  if (!user || !user.ativo || typeof user.senha_hash !== 'string' || !(await bcrypt.compare(senha, user.senha_hash))) {
    throw new AppError(401, 'CREDENCIAIS_INVALIDAS', 'E-mail ou senha inválidos.');
  }
  const env = loadEnv();
  const token = jwt.sign({}, env.JWT_SECRET, { subject: String(user.id_usuario), expiresIn: env.JWT_EXPIRES_IN, algorithm: 'HS256' });
  return { token, usuario: { id_usuario: user.id_usuario, nome: user.nome, email: user.email, perfil: user.perfil, id_unidade: user.id_unidade } };
}

module.exports = { login };
