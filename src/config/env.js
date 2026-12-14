const { z } = require('zod');
const path = require('node:path');
require('dotenv').config({ path: path.join(__dirname, '..', '..', '.env') });

const schema = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  DATABASE_URL: z.string().url().refine(
    (value) => ['postgres:', 'postgresql:'].includes(new URL(value).protocol),
    'DATABASE_URL deve usar o protocolo PostgreSQL'
  ),
  JWT_SECRET: z.string().min(32),
  JWT_EXPIRES_IN: z.string().regex(/^[1-9]\d*[smhd]$/).default('8h'),
  FIDELIDADE_PONTOS_POR_REAL: z.string().max(32)
    .regex(/^(?:0|[1-9]\d*)(?:\.\d+)?$/)
    .refine((value) => /[1-9]/.test(value), 'A taxa deve ser maior que zero.')
    .optional()
});

function loadEnv(source = process.env) {
  const result = schema.safeParse(source);
  if (!result.success) {
    const fields = result.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`);
    throw new Error(`Configuração inválida: ${fields.join('; ')}`);
  }
  return result.data;
}

module.exports = { loadEnv };
