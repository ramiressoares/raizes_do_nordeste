const { z } = require('zod');
const { id, password, money, text } = require('../utils/validation');

const email = z.string().trim().email().max(255).transform((value) => value.toLowerCase());
const resources = {
  clientes: {
    table: 'clientes',
    schema: z.strictObject({ nome: text(120), email: email.nullable().optional(), telefone: text(30).nullable().optional() }),
    read: ['ADMIN', 'GERENTE', 'ATENDENTE'], write: ['ADMIN', 'GERENTE', 'ATENDENTE'], remove: ['ADMIN', 'GERENTE']
  },
  unidades: {
    table: 'unidades',
    schema: z.strictObject({ nome: text(120), endereco: text(500), ativo: z.boolean().optional() }),
    read: ['ADMIN', 'GERENTE', 'ATENDENTE', 'COZINHA'], write: ['ADMIN'], remove: ['ADMIN'], unitKey: 'id'
  },
  produtos: {
    table: 'produtos',
    schema: z.strictObject({ nome: text(120), descricao: text(1000).nullable().optional(), preco: money, ativo: z.boolean().optional() }),
    read: ['ADMIN', 'GERENTE', 'ATENDENTE', 'COZINHA'], write: ['ADMIN'], remove: ['ADMIN']
  },
  promocoes: {
    table: 'promocoes',
    schema: z.strictObject({ nome: text(120), desconto_percentual: z.number().positive().max(100).refine((v) => Math.abs(v * 100 - Math.round(v * 100)) < 0.000001, 'Use no máximo duas casas decimais'), inicio: z.iso.datetime({ offset: true }), fim: z.iso.datetime({ offset: true }), ativo: z.boolean().optional() }),
    read: ['ADMIN', 'GERENTE', 'ATENDENTE', 'COZINHA'], write: ['ADMIN'], remove: ['ADMIN']
  },
  usuarios: {
    table: 'usuarios',
    schema: z.strictObject({ nome: text(120), email, senha: password, perfil: z.enum(['ADMIN', 'GERENTE', 'ATENDENTE', 'COZINHA']), unidade_id: id.nullable().optional(), ativo: z.boolean().optional() }),
    read: ['ADMIN'], write: ['ADMIN'], remove: ['ADMIN'],
    columns: 'id, nome, email, perfil, unidade_id, ativo'
  }
};

module.exports = { resources };
