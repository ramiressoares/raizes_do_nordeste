const { test, before, beforeEach, after } = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const { Pool } = require('pg');

process.env.DATABASE_URL = 'postgresql://test:test@localhost:5432/test';
process.env.JWT_SECRET = 'test-secret-with-at-least-32-characters';
process.env.JWT_EXPIRES_IN = '8h';

const db = require('../src/config/db');
const usuarios = {
  '1': { id_usuario: '1', perfil: 'ADMINISTRADOR', id_unidade: null },
  '2': { id_usuario: '2', perfil: 'GERENTE', id_unidade: '10' },
  '3': { id_usuario: '3', perfil: 'ATENDENTE', id_unidade: '11' }
};
let promocoes;
let associacoes;
let comandos;

function constraintError(code) {
  const error = new Error('Restrição simulada');
  error.code = code;
  return error;
}

async function consultar(sql, values, estado) {
  if (sql.includes('FROM usuarios WHERE id_usuario')) return { rows: usuarios[values[0]] ? [usuarios[values[0]]] : [] };
  if (sql.includes('LEFT JOIN LATERAL')) {
    assert.match(sql, /ORDER BY p\.valor_desconto DESC/);
    assert.match(sql, /p\.data_inicio <= NOW\(\) AND p\.data_fim > NOW\(\)/);
    return { rows: values[0] === '20' ? [{ id_produto: '20', preco_original: '10.00', id_promocao: null, valor_desconto: null, preco_com_desconto: '10.00' }] : [] };
  }
  if (sql.startsWith('SELECT EXISTS')) {
    const [id_promocao, id_produto, ignorar] = values;
    return { rows: [{ existe: [...estado.associacoes.values()].some((a) =>
      a.id_promocao === id_promocao && a.id_produto === id_produto && a.ativo && a.id_promocao_produto !== ignorar) }] };
  }
  if (sql.startsWith('SELECT') && sql.includes('FROM public.promocao_produto')) {
    if (sql.includes('id_promocao_produto = $2')) {
      const item = estado.associacoes.get(values[1]);
      return { rows: item && item.id_promocao === values[0] ? [{ ...item }] : [] };
    }
    return { rows: [...estado.associacoes.values()].filter((a) => a.id_promocao === values[0]).reverse().slice(values[2], values[2] + values[1]) };
  }
  if (sql.startsWith('SELECT') && sql.includes('FROM public.promocoes')) {
    if (sql.includes('WHERE id_promocao = $1')) {
      const item = estado.promocoes.get(values[0]);
      return { rows: item ? [{ ...item }] : [] };
    }
    return { rows: [...estado.promocoes.values()].reverse().slice(values[1], values[1] + values[0]) };
  }
  if (sql.startsWith('INSERT INTO public.promocoes') || sql.startsWith('UPDATE public.promocoes SET nome_promocao')) {
    const [nome_promocao, descricao, tipo_desconto, valor_desconto, data_inicio, data_fim, ativa, idAtual] = values;
    if (new Date(data_fim) <= new Date(data_inicio)) throw constraintError('23514');
    const id_promocao = idAtual || '1';
    if (idAtual && !estado.promocoes.has(idAtual)) return { rows: [] };
    const item = { id_promocao, nome_promocao, descricao, tipo_desconto, valor_desconto, data_inicio, data_fim, ativa };
    estado.promocoes.set(id_promocao, item);
    return { rows: [{ ...item }] };
  }
  if (sql.startsWith('UPDATE public.promocoes SET ativa')) {
    const item = estado.promocoes.get(values[0]);
    if (!item) return { rows: [] };
    item.ativa = false;
    return { rows: [{ ...item }] };
  }
  if (sql.startsWith('INSERT INTO public.promocao_produto')) {
    if (values[1] !== '20') throw constraintError('23503');
    const item = { id_promocao_produto: String(estado.associacoes.size + 1), id_promocao: values[0], id_produto: values[1], ativo: true };
    estado.associacoes.set(item.id_promocao_produto, item);
    return { rows: [{ ...item }] };
  }
  if (sql.startsWith('UPDATE public.promocao_produto')) {
    const item = estado.associacoes.get(values[2]);
    item.ativo = values[0];
    return { rows: [{ ...item }] };
  }
  throw new Error(`Consulta inesperada: ${sql}`);
}

const pool = {
  async query(sql, values = []) {
    return consultar(sql, values, { promocoes, associacoes });
  },
  async connect() {
    let estado;
    return {
      async query(sql, values = []) {
        comandos.push(sql);
        if (sql === 'BEGIN') {
          estado = {
            promocoes: new Map([...promocoes].map(([id, item]) => [id, { ...item }])),
            associacoes: new Map([...associacoes].map(([id, item]) => [id, { ...item }]))
          };
          return { rows: [] };
        }
        if (sql === 'COMMIT') {
          promocoes = estado.promocoes;
          associacoes = estado.associacoes;
          return { rows: [] };
        }
        if (sql === 'ROLLBACK') return { rows: [] };
        return consultar(sql, values, estado);
      },
      release() { comandos.push('RELEASE'); }
    };
  }
};
db.getPool = () => pool;
const conectarOriginal = Pool.prototype.connect;
Pool.prototype.connect = pool.connect;

const app = require('../src/app');
let server;
let base;

const promocao = {
  nome_promocao: 'Oferta', tipo_desconto: 'PERCENTUAL', valor_desconto: 10,
  data_inicio: '2026-01-01T00:00:00Z', data_fim: '2027-01-01T00:00:00Z'
};

async function request(path, { method = 'GET', body, usuario = '1' } = {}) {
  const token = usuario && jwt.sign({}, process.env.JWT_SECRET, { subject: usuario });
  const response = await fetch(`${base}/api/promocoes${path}`, {
    method,
    headers: {
      ...(token && { authorization: `Bearer ${token}` }),
      ...(body !== undefined && { 'content-type': 'application/json' })
    },
    ...(body !== undefined && { body: JSON.stringify(body) })
  });
  return { status: response.status, body: await response.json() };
}

before(async () => {
  server = await new Promise((resolve) => {
    const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
  });
  base = `http://127.0.0.1:${server.address().port}`;
});

beforeEach(() => {
  promocoes = new Map();
  associacoes = new Map();
  comandos = [];
});

after(async () => {
  if (server) await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  await db.closePool();
  Pool.prototype.connect = conectarOriginal;
});

test('promoções globais exigem autenticação e alteração por gerente ou administrador', async () => {
  assert.equal((await request('', { usuario: null })).status, 401);
  assert.equal((await request('', { method: 'POST', usuario: '3', body: promocao })).status, 403);
  const criada = await request('', { method: 'POST', usuario: '2', body: promocao });
  assert.equal(criada.status, 201);
  assert.equal(criada.body.ativa, true);
  assert.equal((await request('/1', { usuario: '3' })).body.nome_promocao, 'Oferta');
  assert.equal((await request('', { usuario: '3' })).body.length, 1);
  assert.equal((await request('/1', { method: 'DELETE', usuario: '3' })).status, 403);
  assert.equal((await request('/1', { method: 'DELETE', usuario: '2' })).body.ativa, false);
  assert.equal(promocoes.has('1'), true);
});

test('cadastro e substituição validam campos, IDs e período', async () => {
  for (const body of [
    { ...promocao, tipo_desconto: 'FIXO' },
    { ...promocao, valor_desconto: 0 },
    { ...promocao, valor_desconto: 100.01 },
    { ...promocao, valor_desconto: 1.001 },
    { ...promocao, data_inicio: 'inválido' },
    { ...promocao, unidade_id: 1 }
  ]) {
    assert.equal((await request('', { method: 'POST', body })).status, 400);
  }
  assert.equal((await request('', { method: 'POST', body: { ...promocao, data_fim: promocao.data_inicio } })).status, 409);
  assert.equal((await request('', { method: 'POST', body: promocao })).status, 201);
  assert.equal((await request('/1', { method: 'PUT', body: { ...promocao, descricao: null, ativa: false, valor_desconto: 100 } })).status, 200);
  assert.equal((await request('/1', { method: 'PUT', body: promocao })).status, 400);
  assert.equal((await request('/999')).status, 404);
  assert.equal((await request('/9223372036854775808')).status, 400);
});

test('associação impede duplicidade ativa e permite desativar e reativar', async () => {
  await request('', { method: 'POST', body: promocao });
  const body = { id_produto: '20' };
  assert.equal((await request('/1/produtos', { method: 'POST', usuario: '3', body })).status, 403);
  assert.equal((await request('/1/produtos', { method: 'POST', usuario: '2', body: { id_produto: 999 } })).status, 409);
  assert.equal((await request('/1/produtos', { method: 'POST', usuario: '2', body })).status, 201);
  assert.ok(comandos.some((sql) => sql.includes('FROM public.promocoes') && sql.includes('FOR UPDATE')));
  assert.equal((await request('/1/produtos', { method: 'POST', usuario: '2', body })).status, 409);
  assert.equal((await request('/1/produtos/1', { method: 'PATCH', usuario: '2', body: { ativo: false } })).status, 200);
  assert.equal((await request('/1/produtos', { method: 'POST', usuario: '2', body })).status, 201);
  assert.equal((await request('/1/produtos/1', { method: 'PATCH', usuario: '2', body: { ativo: true } })).status, 409);
  assert.equal((await request('/1/produtos/2', { method: 'PATCH', usuario: '2', body: { ativo: false } })).status, 200);
  assert.equal((await request('/1/produtos/1', { method: 'PATCH', usuario: '2', body: { ativo: true } })).status, 200);
  assert.equal((await request('/1/produtos', { usuario: '3' })).body.length, 2);
  assert.equal((await request('/1/produtos/999', { method: 'PATCH', body: { ativo: false } })).status, 404);
  assert.ok(comandos.includes('ROLLBACK'));
  assert.equal(comandos.at(-1), 'RELEASE');
});

test('consulta de preço mantém o preço original sem promoção e valida produto', async () => {
  const resultado = await request('/preco/20', { usuario: '3' });
  assert.equal(resultado.status, 200);
  assert.equal(resultado.body.preco_com_desconto, '10.00');
  assert.equal(resultado.body.id_promocao, null);
  assert.equal((await request('/preco/999')).status, 404);
  assert.equal((await request('/preco/abc')).status, 400);
});

test('datas e desconto respeitam os limites reais do PostgreSQL', async () => {
  for (const body of [
    { ...promocao, data_inicio: '0000-01-01T00:00:00Z' },
    { ...promocao, data_inicio: '2026-01-01T00:00:00+16:00' },
    { ...promocao, valor_desconto: 0.000000001 }
  ]) {
    assert.equal((await request('', { method: 'POST', body })).status, 400);
  }
  assert.equal(promocoes.size, 0);
});
