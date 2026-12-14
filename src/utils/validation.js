const { z } = require('zod');

const id = z.coerce.number().int().positive().max(2147483647);
const bigintId = z.union([
  z.string().regex(/^[1-9]\d{0,18}$/),
  z.number().int().positive().safe().transform(String)
]).refine((value) => /^[1-9]\d{0,18}$/.test(value) && BigInt(value) <= 9223372036854775807n, 'ID fora do limite do PostgreSQL');
const pagination = z.object({
  limite: z.coerce.number().int().min(1).max(100).default(50),
  pagina: z.coerce.number().int().min(1).max(100000).default(1)
}).strict();
const password = z.string().min(10).max(72).refine((value) => Buffer.byteLength(value, 'utf8') <= 72, 'Senha deve ter no máximo 72 bytes');
const money = z.number().min(0).max(99999999.99).refine((value) => Math.abs(value * 100 - Math.round(value * 100)) < 0.000001, 'Use no máximo duas casas decimais');
const text = (max) => z.string().trim().min(1).max(max);

module.exports = { id, bigintId, pagination, password, money, text };
