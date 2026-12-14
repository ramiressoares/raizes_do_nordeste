const bcrypt = require('bcryptjs');
const { z } = require('zod');
const { closePool, transaction } = require('../src/config/db');
const usuariosRepository = require('../src/repositories/usuarios.repository');

const schema = z.object({
  ADMIN_NOME: z.string().trim().min(1).max(120),
  ADMIN_EMAIL: z.string().trim().email().max(255).transform((value) => value.toLowerCase()),
  ADMIN_SENHA: z.string().min(10).max(72).refine((value) => Buffer.byteLength(value, 'utf8') <= 72, 'Senha deve ter no máximo 72 bytes')
});

async function main() {
  const input = schema.parse(process.env);
  const hash = await bcrypt.hash(input.ADMIN_SENHA, 12);
  await transaction(async (client) => {
    await client.query("SELECT pg_advisory_xact_lock(hashtext('raizes_bootstrap_admin'))");
    const existing = await client.query("SELECT 1 FROM usuarios WHERE perfil = 'ADMINISTRADOR' LIMIT 1");
    if (existing.rowCount) throw new Error('Já existe um administrador; use a API para gerenciar usuários.');
    await usuariosRepository.criar({
      nome: input.ADMIN_NOME,
      email: input.ADMIN_EMAIL,
      senha_hash: hash,
      perfil: 'ADMINISTRADOR',
      id_unidade: null,
      ativo: true
    }, client);
  });
  console.log('Administrador inicial criado.');
}

main().catch((error) => {
  console.error('Falha ao criar administrador:', error.message);
  process.exitCode = 1;
}).finally(() => closePool().catch((error) => {
  console.error('Falha ao encerrar conexão:', error.message);
  process.exitCode = 1;
}));
