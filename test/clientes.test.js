const { test, before, beforeEach, after } = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');

process.env.DATABASE_URL = 'postgresql://test:test@localhost:5432/test';
process.env.JWT_SECRET = 'test-secret-with-at-least-32-characters';
process.env.JWT_EXPIRES_IN = '8h';

const db = require('../src/config/db');
const clientes = new Map();
const fidelidades = new Map();
const consultas = [];
let possuiPedido;
const pool = {
  async query(sql, values = []) {
    if (sql.includes('FROM usuarios WHERE id_usuario')) {
      return { rows: [{ id_usuario: '1', perfil: 'ADMINISTRADOR', id_unidade: null, ativo: true }] };
    }
    consultas.push({ sql, values });
    if (sql.startsWith('SELECT * FROM clientes WHERE id_cliente')) {
      const cliente = clientes.get(values[0]);
      return { rows: cliente ? [{ ...cliente }] : [] };
    }
    if (sql.startsWith('SELECT EXISTS')) {
      return { rows: [{ existe: false }] };
    }
    if (sql.startsWith('UPDATE clientes SET ativo')) {
      const cliente = clientes.get(values[1]);
      if (!cliente) return { rows: [] };
      cliente.ativo = values[0];
      return { rows: [{ ...cliente }] };
    }
    if (sql.startsWith('UPDATE clientes SET nome')) {
      const cliente = clientes.get(values[3]);
      if (!cliente) return { rows: [] };
      [cliente.nome, cliente.email, cliente.telefone] = values;
      return { rows: [{ ...cliente }] };
    }
    if (sql.startsWith('DELETE FROM clientes')) {
      if (possuiPedido) {
        const error = new Error('Pedido vinculado');
        error.code = '23503';
        error.constraint = 'pedidos_id_cliente_fkey';
        throw error;
      }
      const fidelidade = fidelidades.get(values[0]);
      if (fidelidade && (fidelidade.pontos_saldo > 0 || fidelidade.movimentacoes.length > 0)) {
        const error = new Error('Fidelidade protegida');
        error.code = '23503';
        error.constraint = 'fidelidade_preservacao';
        throw error;
      }
      fidelidades.delete(values[0]);
      return { rowCount: clientes.delete(values[0]) ? 1 : 0 };
    }
    throw new Error(`Consulta inesperada: ${sql}`);
  }
};
db.getPool = () => pool;

const app = require('../src/app');
let server;
let base;

async function request(path, { method = 'GET', body, autenticado = true } = {}) {
  const token = autenticado && jwt.sign({}, process.env.JWT_SECRET, { subject: '1' });
  const response = await fetch(`${base}${path}`, {
    method,
    headers: {
      ...(token && { authorization: `Bearer ${token}` }),
      ...(body !== undefined && { 'content-type': 'application/json' })
    },
    ...(body !== undefined && { body: JSON.stringify(body) })
  });
  return { status: response.status, body: response.status === 204 ? null : await response.json() };
}

before(async () => {
  server = await new Promise((resolve) => {
    const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
  });
  base = `http://127.0.0.1:${server.address().port}`;
});

beforeEach(() => {
  clientes.clear();
  fidelidades.clear();
  possuiPedido = false;
  clientes.set('2147483648', {
    id_cliente: '2147483648', nome: 'Cliente', email: 'cliente@example.com',
    telefone: '123', ativo: true
  });
  consultas.length = 0;
});

after(async () => {
  if (server) await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
});

test('rotas de clientes exigem autenticação, inclusive a rota de teste', async () => {
  for (const [path, method] of [
    ['/api/clientes', 'GET'], ['/api/clientes/1', 'GET'], ['/api/clientes', 'POST'],
    ['/api/clientes/1', 'PUT'], ['/api/clientes/1', 'PATCH'], ['/api/clientes/1', 'DELETE'],
    ['/api/clientes/teste', 'POST']
  ]) {
    assert.equal((await request(path, { method, autenticado: false })).status, 401, `${method} ${path}`);
  }
  assert.equal(consultas.length, 0);
  assert.equal((await request('/api/clientes/teste', { method: 'POST', body: { nome: 'Teste' } })).status, 201);
});

test('PATCH desativa cliente globalmente sem removê-lo e valida os dados', async () => {
  const path = '/api/clientes/2147483648';
  assert.equal((await request(path, { method: 'PATCH', body: { ativo: true } })).status, 400);
  assert.equal((await request(path, { method: 'PATCH', body: { ativo: false, nome: 'Outro' } })).status, 400);
  assert.equal((await request('/api/clientes/9223372036854775808', { method: 'PATCH', body: { ativo: false } })).status, 400);
  assert.equal((await request('/api/clientes/999', { method: 'PATCH', body: { ativo: false } })).status, 404);
  const desativado = await request(path, { method: 'PATCH', body: { ativo: false } });
  assert.equal(desativado.status, 200);
  assert.equal(desativado.body.ativo, false);
  assert.equal((await request(path)).body.ativo, false);
  assert.equal((await request(path, { method: 'PATCH', body: { ativo: false } })).status, 200);
  assert.ok(consultas.every(({ sql }) => !sql.startsWith('DELETE')));
  const update = consultas.find(({ sql, values }) => sql.startsWith('UPDATE clientes SET ativo') && values[1] === '2147483648');
  assert.deepEqual(update.values, [false, '2147483648']);
});

test('busca, atualização e exclusão aceitam IDs bigint válidos', async () => {
  const path = '/api/clientes/2147483648';
  assert.equal((await request('/api/clientes/abc')).status, 400);
  assert.equal((await request('/api/clientes/9223372036854775808')).status, 400);
  assert.equal((await request(path)).status, 200);
  assert.equal((await request(path, {
    method: 'PUT', body: { nome: 'Atualizado', email: 'cliente@example.com', telefone: '123' }
  })).status, 200);
  assert.equal((await request(path, { method: 'DELETE' })).status, 204);
  assert.equal(clientes.has('2147483648'), false);
});

test('histórico impede exclusão, mas desativação preserva saldo e movimentações', async () => {
  const id = '2147483648';
  const fidelidade = { pontos_saldo: 0, movimentacoes: [{ tipo_movimentacao: 'RESGATE', pontos: 3 }] };
  fidelidades.set(id, fidelidade);
  const resultado = await request(`/api/clientes/${id}`, { method: 'DELETE' });
  assert.equal(resultado.status, 409);
  assert.match(resultado.body.erro.mensagem, /desativação/i);
  assert.equal(clientes.has(id), true);
  fidelidade.pontos_saldo = 4;
  assert.equal((await request(`/api/clientes/${id}`, { method: 'PATCH', body: { ativo: false } })).status, 200);
  assert.equal(clientes.get(id).ativo, false);
  assert.deepEqual(fidelidades.get(id), { pontos_saldo: 4, movimentacoes: [{ tipo_movimentacao: 'RESGATE', pontos: 3 }] });
});

test('saldo legado positivo sem movimentações impede exclusão', async () => {
  const id = '2147483648';
  fidelidades.set(id, { pontos_saldo: 15, movimentacoes: [] });
  const resultado = await request(`/api/clientes/${id}`, { method: 'DELETE' });
  assert.equal(resultado.status, 409);
  assert.match(resultado.body.erro.mensagem, /desativação/i);
  assert.equal(clientes.has(id), true);
  assert.equal(fidelidades.get(id).pontos_saldo, 15);
});

test('outra referência que impeça a exclusão também orienta a desativação', async () => {
  const id = '2147483648';
  fidelidades.set(id, { pontos_saldo: 0, movimentacoes: [{ tipo_movimentacao: 'ACUMULO', pontos: 1 }] });
  possuiPedido = true;
  const resultado = await request(`/api/clientes/${id}`, { method: 'DELETE' });
  assert.equal(resultado.status, 409);
  assert.match(resultado.body.erro.mensagem, /desativação/i);
  assert.equal(clientes.has(id), true);
  assert.equal(fidelidades.get(id).movimentacoes.length, 1);
});

test('cliente com fidelidade sem saldo ou histórico pode ser excluído', async () => {
  const id = '2147483648';
  fidelidades.set(id, { pontos_saldo: 0, movimentacoes: [] });
  assert.equal((await request(`/api/clientes/${id}`, { method: 'DELETE' })).status, 204);
  assert.equal(clientes.has(id), false);
  assert.equal(fidelidades.has(id), false);
});
