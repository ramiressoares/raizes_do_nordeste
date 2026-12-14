const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { Pool } = require('pg');

process.env.DATABASE_URL = 'postgresql://test:test@localhost:5432/test';
process.env.JWT_SECRET = 'test-secret-with-at-least-32-characters';
process.env.JWT_EXPIRES_IN = '8h';

const db = require('../src/config/db');
let associacoes = [];
let bloqueado = false;
let aguardando = [];

async function bloquear() {
  if (bloqueado) {
    await new Promise((resolve) => aguardando.push(resolve));
  } else {
    bloqueado = true;
  }
}

function liberar() {
  const proximo = aguardando.shift();
  if (proximo) proximo();
  else bloqueado = false;
}

const conectarOriginal = Pool.prototype.connect;
Pool.prototype.connect = async () => {
  let possuiBloqueio = false;
  let pendente;
  return {
    async query(sql, values = []) {
      if (sql === 'BEGIN') return { rows: [] };
      if (sql === 'COMMIT') {
        if (pendente) {
          const index = associacoes.findIndex((item) => item.id_promocao_produto === pendente.id_promocao_produto);
          if (index < 0) associacoes.push(pendente);
          else associacoes[index] = pendente;
        }
        return { rows: [] };
      }
      if (sql === 'ROLLBACK') return { rows: [] };
      if (sql.includes('FROM public.promocoes')) {
        if (sql.includes('FOR UPDATE')) {
          await bloquear();
          possuiBloqueio = true;
        }
        return { rows: [{ id_promocao: values[0] }] };
      }
      if (sql.startsWith('SELECT EXISTS')) {
        await new Promise((resolve) => setTimeout(resolve, 10));
        const [promocao, produto, ignorar] = values;
        return { rows: [{ existe: associacoes.some((item) =>
          item.id_promocao === promocao && item.id_produto === produto &&
          item.ativo && item.id_promocao_produto !== ignorar) }] };
      }
      if (sql.startsWith('INSERT INTO public.promocao_produto')) {
        pendente = { id_promocao_produto: String(associacoes.length + 1), id_promocao: values[0], id_produto: values[1], ativo: true };
        return { rows: [{ ...pendente }] };
      }
      if (sql.startsWith('SELECT') && sql.includes('FROM public.promocao_produto')) {
        const item = associacoes.find((a) => a.id_promocao === values[0] && a.id_promocao_produto === values[1]);
        return { rows: item ? [{ ...item }] : [] };
      }
      if (sql.startsWith('UPDATE public.promocao_produto')) {
        const item = associacoes.find((a) => a.id_promocao === values[1] && a.id_promocao_produto === values[2]);
        pendente = { ...item, ativo: values[0] };
        return { rows: [{ ...pendente }] };
      }
      throw new Error(`Consulta inesperada: ${sql}`);
    },
    release() {
      if (possuiBloqueio) liberar();
    }
  };
};

const service = require('../src/services/promocoes.service');

after(async () => {
  await db.closePool();
  Pool.prototype.connect = conectarOriginal;
});

function verificarResultado(resultados) {
  assert.equal(resultados.filter((item) => item.status === 'fulfilled').length, 1);
  assert.equal(resultados.find((item) => item.status === 'rejected').reason.status, 409);
  assert.equal(associacoes.filter((item) => item.ativo).length, 1);
}

test('associações e reativações concorrentes respeitam o bloqueio simulado', async () => {
  associacoes = [];
  verificarResultado(await Promise.allSettled([
    service.associarProduto('1', { id_produto: '20' }),
    service.associarProduto('1', { id_produto: '20' })
  ]));

  associacoes = [
    { id_promocao_produto: '1', id_promocao: '1', id_produto: '20', ativo: false },
    { id_promocao_produto: '2', id_promocao: '1', id_produto: '20', ativo: false }
  ];
  verificarResultado(await Promise.allSettled([
    service.alterarAssociacao('1', '1', { ativo: true }),
    service.alterarAssociacao('1', '2', { ativo: true })
  ]));
});
