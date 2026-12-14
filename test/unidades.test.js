const { test, before, beforeEach, after } = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');

process.env.DATABASE_URL = 'postgresql://test:test@localhost:5432/test';
process.env.JWT_SECRET = 'test-secret-with-at-least-32-characters';
process.env.JWT_EXPIRES_IN = '8h';

const db = require('../src/config/db');
const colunas = ['ativo', 'cep', 'cidade', 'cnpj', 'estado', 'logradouro', 'nome', 'numero', 'telefone'];
const unidades = new Map();
const consultas = [];
let proximoId = 1n;

const pool = {
  async query(sql, values = []) {
    if (sql.includes('FROM usuarios WHERE id_usuario')) {
      return { rows: [{ id_usuario: '1', perfil: 'ADMINISTRADOR', id_unidade: null, ativo: true }] };
    }
    consultas.push({ sql, values });

    if (sql.includes('FROM public.unidades ORDER BY id_unidade DESC')) {
      return { rows: [...unidades.values()].sort((a, b) => BigInt(a.id_unidade) > BigInt(b.id_unidade) ? -1 : 1) };
    }

    if (sql.includes('FROM public.unidades WHERE id_unidade = $1')) {
      const unidade = unidades.get(String(values[0]));
      return { rows: unidade ? [{ ...unidade }] : [] };
    }

    if (sql.startsWith('INSERT INTO public.unidades')) {
      const campos = sql.match(/INSERT INTO public\.unidades \(([^)]+)\)/)[1].split(', ').slice(1);
      const unidade = Object.fromEntries(colunas.map((campo) => [campo, null]));
      campos.forEach((campo, index) => { unidade[campo] = values[index]; });
      unidade.id_unidade = String(proximoId++);
      unidades.set(unidade.id_unidade, unidade);
      return { rows: [{ ...unidade }] };
    }

    if (sql.startsWith('UPDATE public.unidades SET')) {
      const campos = sql.match(/SET ([\s\S]*?)\s+WHERE/)[1]
        .split(', ')
        .map((definicao) => definicao.split(' = ')[0]);
      const id = String(values[values.length - 1]);
      const unidade = unidades.get(id);
      if (!unidade) return { rows: [] };
      campos.forEach((campo, index) => { unidade[campo] = values[index]; });
      return { rows: [{ ...unidade }] };
    }

    throw new Error(`Consulta inesperada: ${sql}`);
  }
};

db.getPool = () => pool;

const app = require('../src/app');
let server;
let base;

async function request(path, { method = 'GET', body } = {}) {
  const token = jwt.sign({}, process.env.JWT_SECRET, { subject: '1' });
  const response = await fetch(`${base}${path}`, {
    method,
    headers: { authorization: `Bearer ${token}`, ...(body !== undefined && { 'content-type': 'application/json' }) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  });
  return { status: response.status, body: response.status === 204 ? null : await response.json() };
}

async function criarUnidade(overrides = {}) {
  return request('/api/unidades', {
    method: 'POST',
    body: { ativo: true, nome: 'Unidade', ...overrides }
  });
}

before(async () => {
  server = await new Promise((resolve) => {
    const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
  });
  base = `http://127.0.0.1:${server.address().port}`;
});

beforeEach(() => {
  unidades.clear();
  consultas.length = 0;
  proximoId = 1n;
});

after(async () => {
  if (server) await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
});

test('GET lista e consulta unidades sem expor campos fora da tabela', async () => {
  const criada = await criarUnidade({ cep: null, cidade: 'Recife' });
  assert.equal(criada.status, 201);
  assert.deepEqual((await request('/api/unidades')).body, [criada.body]);
  assert.deepEqual((await request('/api/unidades/1')).body, criada.body);
  assert.equal((await request('/api/unidades/2')).status, 404);
  assert.equal((await request('/api/unidades/abc')).status, 400);
  assert.equal((await request('/api/unidades/9223372036854775808')).status, 400);
  assert.equal((await request('/api/unidades/9223372036854775807')).status, 404);
});

test('POST valida os dados e usa parâmetros com a sequência explícita', async () => {
  const nome = "Unidade '); SELECT 1; --";
  const response = await criarUnidade({ nome, cep: null });
  assert.equal(response.status, 201);
  assert.equal(response.body.nome, nome);
  assert.equal(response.body.cep, null);

  const insert = consultas.find(({ sql }) => sql.startsWith('INSERT INTO public.unidades'));
  assert.match(insert.sql, /nextval\('public\.unidades_id_unidade_seq'\)/);
  assert.ok(insert.sql.includes('$'));
  assert.ok(!insert.sql.includes(nome));
  assert.ok(insert.values.includes(nome));

  assert.equal((await request('/api/unidades', { method: 'POST', body: { ativo: 'true' } })).status, 400);
  assert.equal((await request('/api/unidades', { method: 'POST', body: { ativo: true, campo_extra: 'x' } })).status, 400);
  assert.equal((await request('/api/unidades', { method: 'POST', body: { ativo: true, nome: '😀'.repeat(256) } })).status, 400);
  assert.equal((await request('/api/unidades', { method: 'POST', body: { ativo: true, nome: '😀'.repeat(255) } })).status, 201);
});

test('PUT substitui os campos e PATCH apenas desativa logicamente', async () => {
  const criada = await criarUnidade({ cidade: 'Recife' });
  const dados = {
    ativo: true,
    cep: null,
    cidade: 'Olinda',
    cnpj: null,
    estado: 'PE',
    logradouro: null,
    nome: 'Matriz',
    numero: null,
    telefone: null
  };
  const atualizada = await request(`/api/unidades/${criada.body.id_unidade}`, { method: 'PUT', body: dados });
  assert.equal(atualizada.status, 200);
  assert.equal(atualizada.body.cidade, 'Olinda');
  assert.equal((await request('/api/unidades/999', { method: 'PUT', body: dados })).status, 404);
  assert.equal((await request(`/api/unidades/${criada.body.id_unidade}`, { method: 'PUT', body: { ativo: true } })).status, 400);

  const desativada = await request(`/api/unidades/${criada.body.id_unidade}`, {
    method: 'PATCH',
    body: { ativo: false }
  });
  assert.equal(desativada.status, 200);
  assert.equal(desativada.body.ativo, false);
  assert.equal((await request(`/api/unidades/${criada.body.id_unidade}`)).body.ativo, false);
  assert.equal((await request(`/api/unidades/${criada.body.id_unidade}`, {
    method: 'PATCH',
    body: { ativo: true }
  })).status, 400);
  assert.ok(consultas.every(({ sql }) => !/\bDELETE\s+FROM\b/i.test(sql)));
});
