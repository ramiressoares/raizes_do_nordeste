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
  '3': { id_usuario: '3', perfil: 'ATENDENTE', id_unidade: '10' }
};
let estoques;
let movimentacoes;
let comandos;

async function consultar(sql, values, estado) {
  if (sql.includes('FROM usuarios WHERE id_usuario')) return { rows: usuarios[values[0]] ? [usuarios[values[0]]] : [] };
  if (sql.startsWith('SELECT') && sql.includes('FROM public.estoque WHERE id_estoque')) {
    const estoque = estado.estoques.get(values[0]);
    return { rows: estoque ? [{ ...estoque }] : [] };
  }
  if (sql.startsWith('SELECT') && sql.includes('FROM public.estoque')) {
    const restrito = sql.includes('WHERE id_unidade = $1');
    const registros = [...estado.estoques.values()].filter((item) => !restrito || item.id_unidade === values[0])
      .sort((a, b) => Number(b.id_estoque) - Number(a.id_estoque));
    const [limite, offset] = restrito ? values.slice(1) : values;
    return { rows: registros.slice(offset, offset + limite) };
  }
  if (sql.startsWith('SELECT') && sql.includes('FROM public.movimentacoes_estoque')) {
    return { rows: estado.movimentacoes.filter((m) => m.id_estoque === values[0]).reverse().slice(values[2], values[2] + values[1]) };
  }
  if (sql.startsWith('INSERT INTO public.estoque')) {
    const [id_unidade, id_produto, quantidade_minima] = values;
    if ([...estado.estoques.values()].some((item) => item.id_unidade === id_unidade && item.id_produto === id_produto)) {
      const error = new Error('Estoque duplicado');
      error.code = '23505';
      throw error;
    }
    const item = { id_estoque: '3', id_unidade, id_produto, quantidade_atual: 0, quantidade_minima };
    estado.estoques.set(item.id_estoque, item);
    return { rows: [{ ...item }] };
  }
  if (sql.startsWith('UPDATE public.estoque')) {
    const [quantidade_atual, quantidade_minima, id] = values;
    const item = estado.estoques.get(id);
    Object.assign(item, { quantidade_atual, quantidade_minima });
    return { rows: [{ ...item }] };
  }
  if (sql.startsWith('INSERT INTO public.movimentacoes_estoque')) {
    const [id_estoque, tipo_movimentacao, quantidade, motivo] = values;
    if (motivo === 'falhar') {
      const error = new Error('Falha simulada no registro da movimentação');
      error.code = '23514';
      throw error;
    }
    const item = { id_movimentacao: String(estado.movimentacoes.length + 1), id_estoque, tipo_movimentacao, quantidade, motivo };
    estado.movimentacoes.push(item);
    return { rows: [{ ...item }] };
  }
  throw new Error(`Consulta inesperada: ${sql}`);
}

const pool = {
  async query(sql, values = []) {
    return consultar(sql, values, { estoques, movimentacoes });
  },
  async connect() {
    let estado;
    return {
      async query(sql, values = []) {
        comandos.push(sql);
        if (sql === 'BEGIN') {
          estado = { estoques: new Map([...estoques].map(([id, item]) => [id, { ...item }])), movimentacoes: [...movimentacoes] };
          return { rows: [] };
        }
        if (sql === 'COMMIT') {
          estoques = estado.estoques;
          movimentacoes = estado.movimentacoes;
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

async function request(path, { method = 'GET', body, usuario = '1' } = {}) {
  const token = usuario && jwt.sign({}, process.env.JWT_SECRET, { subject: usuario });
  const response = await fetch(`${base}/api/estoque${path}`, {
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
  estoques = new Map([
    ['1', { id_estoque: '1', id_unidade: '10', id_produto: '20', quantidade_atual: 5, quantidade_minima: 2 }],
    ['2', { id_estoque: '2', id_unidade: '11', id_produto: '20', quantidade_atual: 1, quantidade_minima: 0 }]
  ]);
  movimentacoes = [];
  comandos = [];
});

after(async () => {
  if (server) await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  await db.closePool();
  Pool.prototype.connect = conectarOriginal;
});

test('consultas exigem autenticação e respeitam o escopo da unidade', async () => {
  assert.equal((await request('', { usuario: null })).status, 401);
  assert.deepEqual((await request('', { usuario: '3' })).body.map((item) => item.id_estoque), ['1']);
  assert.deepEqual((await request('?limite=1&pagina=1')).body.map((item) => item.id_estoque), ['2']);
  assert.equal((await request('?limite=0')).status, 400);
  assert.equal((await request('/2', { usuario: '2' })).status, 403);
  assert.equal((await request('/2/movimentacoes', { usuario: '3' })).status, 403);
  assert.equal((await request('/999')).status, 404);
  assert.equal((await request('/9223372036854775808')).status, 400);
});

test('cadastro começa com saldo zero e exige gerente da unidade ou administrador', async () => {
  const body = { id_unidade: 10, id_produto: 21, quantidade_minima: 3 };
  assert.equal((await request('', { method: 'POST', usuario: '3', body })).status, 403);
  assert.equal((await request('', { method: 'POST', usuario: '2', body: { ...body, id_unidade: 11 } })).status, 403);
  assert.equal((await request('', { method: 'POST', usuario: '2', body: { ...body, quantidade_atual: 5 } })).status, 400);
  assert.equal((await request('', { method: 'POST', usuario: '2', body: { ...body, id_produto: 20 } })).status, 409);
  const criado = await request('', { method: 'POST', usuario: '2', body });
  assert.equal(criado.status, 201);
  assert.equal(criado.body.quantidade_atual, 0);
  assert.equal(criado.body.quantidade_minima, 3);
});

test('movimentações e ajustes mantêm saldo e histórico juntos', async () => {
  const entrada = await request('/1/movimentacoes', {
    method: 'POST', usuario: '2', body: { tipo_movimentacao: 'ENTRADA', quantidade: 3, motivo: 'Entrega' }
  });
  assert.equal(entrada.status, 201);
  assert.equal(entrada.body.estoque.quantidade_atual, 8);
  assert.equal(entrada.body.movimentacao.quantidade, 3);
  assert.ok(comandos.some((sql) => sql.includes('FOR UPDATE')));
  const ajuste = await request('/1', {
    method: 'PATCH', usuario: '2', body: { quantidade_atual: 4, quantidade_minima: 1, motivo: 'Inventário' }
  });
  assert.equal(ajuste.status, 200);
  assert.equal(ajuste.body.quantidade_atual, 4);
  assert.equal(ajuste.body.quantidade_minima, 1);
  const historico = await request('/1/movimentacoes?limite=1', { usuario: '3' });
  assert.equal(historico.body.length, 1);
  assert.equal(historico.body[0].tipo_movimentacao, 'SAIDA');
  assert.equal(historico.body[0].quantidade, 4);
  assert.equal(historico.body[0].motivo, 'Inventário');
  await request('/1', { method: 'PATCH', usuario: '2', body: { quantidade_minima: 0 } });
  assert.equal(movimentacoes.length, 2);
});

test('validação e falhas não alteram o saldo nem geram movimentações parciais', async () => {
  assert.equal((await request('/1', { method: 'PATCH', usuario: '3', body: { quantidade_minima: 1 } })).status, 403);
  assert.equal((await request('/1', { method: 'PATCH', usuario: '2', body: { quantidade_atual: 2 } })).status, 400);
  assert.equal((await request('/1/movimentacoes', { method: 'POST', usuario: '2', body: { tipo_movimentacao: 'SAIDA', quantidade: 0, motivo: 'Teste' } })).status, 400);
  assert.equal((await request('/1/movimentacoes', { method: 'POST', usuario: '2', body: { tipo_movimentacao: 'SAIDA', quantidade: 6, motivo: 'Teste' } })).status, 409);
  assert.equal((await request('/1/movimentacoes', { method: 'POST', usuario: '2', body: { tipo_movimentacao: 'ENTRADA', quantidade: 2147483647, motivo: 'Teste' } })).status, 409);
  assert.equal((await request('/1/movimentacoes', { method: 'POST', usuario: '2', body: { tipo_movimentacao: 'ENTRADA', quantidade: 1, motivo: 'falhar' } })).status, 409);
  assert.equal(estoques.get('1').quantidade_atual, 5);
  assert.equal(movimentacoes.length, 0);
  assert.equal(comandos.at(-2), 'ROLLBACK');
  assert.equal(comandos.at(-1), 'RELEASE');
});

test('gerente não movimenta outra unidade e administrador pode registrar saída', async () => {
  const body = { tipo_movimentacao: 'SAIDA', quantidade: 1, motivo: 'Consumo' };
  assert.equal((await request('/2/movimentacoes', { method: 'POST', usuario: '2', body })).status, 403);
  assert.equal(estoques.get('2').quantidade_atual, 1);
  const saida = await request('/2/movimentacoes', { method: 'POST', usuario: '1', body });
  assert.equal(saida.status, 201);
  assert.equal(saida.body.estoque.quantidade_atual, 0);
  assert.equal(saida.body.movimentacao.tipo_movimentacao, 'SAIDA');
});
