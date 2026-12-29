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
  '3': { id_usuario: '3', perfil: 'ATENDENTE', id_unidade: '10' },
  '4': { id_usuario: '4', perfil: 'COZINHA', id_unidade: '10' }
};
let pedidos;
let pagamentos;
let comandos;

async function consultar(sql, values, estado) {
  if (sql.includes('FROM usuarios WHERE id_usuario')) return { rows: usuarios[values[0]] ? [usuarios[values[0]]] : [] };
  if (sql.includes('FROM public.pedidos') && sql.includes('WHERE id_pedido = $1')) {
    const pedido = estado.pedidos.get(values[0]);
    return { rows: pedido ? [{ ...pedido }] : [] };
  }
  if (sql.startsWith('SELECT EXISTS') && sql.includes('FROM public.pagamentos')) {
    return { rows: [{ existe: [...estado.pagamentos.values()].some((p) => p.id_pedido === values[0]
      && p.status_pagamento === 'APROVADO' && (values[1] == null || p.valor_pago === values[1])) }] };
  }
  if (sql.includes('FROM public.movimentacoes_estoque m')) return { rows: [] };
  if (sql.includes('FROM public.itens_pedido')) {
    return { rows: [{ id_pedido: values[0], id_produto: '20', quantidade: 1 }] };
  }
  if (sql.includes('FROM public.estoque') && sql.includes('FOR UPDATE')) {
    return { rows: [{ id_estoque: '1', id_unidade: values[0], id_produto: '20', quantidade_atual: 5, quantidade_minima: 0 }] };
  }
  if (sql.startsWith('UPDATE public.estoque') || sql.startsWith('INSERT INTO public.movimentacoes_estoque')) {
    return { rows: [{}] };
  }
  if (sql.startsWith('SELECT') && sql.includes('FROM public.movimentacoes_fidelidade')) {
    return { rows: [] };
  }
  if (sql.startsWith('SELECT') && sql.includes('FROM public.pagamentos WHERE id_pagamento')) {
    const pagamento = estado.pagamentos.get(values[0]);
    return { rows: pagamento ? [{ ...pagamento }] : [] };
  }
  if (sql.startsWith('SELECT') && sql.includes('FROM public.pagamentos p JOIN')) {
    const restrito = sql.includes('WHERE d.id_unidade = $1');
    const lista = [...estado.pagamentos.values()].filter((p) => !restrito || estado.pedidos.get(p.id_pedido).id_unidade === values[0])
      .sort((a, b) => Number(b.id_pagamento) - Number(a.id_pagamento));
    const [limite, offset] = restrito ? values.slice(1) : values;
    return { rows: lista.slice(offset, offset + limite) };
  }
  if (sql.startsWith('INSERT INTO public.pagamentos')) {
    const [id_pedido, valor_pago, forma_pagamento] = values;
    if ([...estado.pagamentos.values()].some((p) => p.id_pedido === id_pedido)) {
      const error = new Error('Pagamento duplicado');
      error.code = '23505';
      throw error;
    }
    const pagamento = {
      id_pagamento: String(estado.pagamentos.size + 1), id_pedido,
      valor_pago: Number(valor_pago).toFixed(2), forma_pagamento,
      status_pagamento: 'APROVADO', transacao_gateway: null
    };
    estado.pagamentos.set(pagamento.id_pagamento, pagamento);
    return { rows: [{ ...pagamento }] };
  }
  if (sql.startsWith('UPDATE public.pagamentos')) {
    const pagamento = estado.pagamentos.get(values[0]);
    pagamento.status_pagamento = 'ESTORNADO';
    return { rows: [{ ...pagamento }] };
  }
  if (sql.startsWith('UPDATE public.pedidos')) {
    const pedido = estado.pedidos.get(values[1]);
    pedido.status = values[0];
    if (values[0] === 'CONFIRMADO') pedido.estoque_integrado = true;
    return { rows: [{ ...pedido }] };
  }
  throw new Error(`Consulta inesperada: ${sql}`);
}

const pool = {
  async query(sql, values = []) {
    return consultar(sql, values, { pedidos, pagamentos });
  },
  async connect() {
    let estado;
    return {
      async query(sql, values = []) {
        comandos.push(sql);
        if (sql === 'BEGIN') {
          estado = {
            pedidos: new Map([...pedidos].map(([id, item]) => [id, { ...item }])),
            pagamentos: new Map([...pagamentos].map(([id, item]) => [id, { ...item }]))
          };
          return { rows: [] };
        }
        if (sql === 'COMMIT') {
          pedidos = estado.pedidos;
          pagamentos = estado.pagamentos;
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
  const response = await fetch(`${base}${path}`, {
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
  pedidos = new Map([
    ['10', { id_pedido: '10', id_unidade: '10', status: 'PENDENTE', valor_total: '12.30', estoque_integrado: false }],
    ['11', { id_pedido: '11', id_unidade: '11', status: 'CONFIRMADO', valor_total: '0.00', estoque_integrado: false }],
    ['12', { id_pedido: '12', id_unidade: '10', status: 'ENTREGUE', valor_total: '5.00' }]
  ]);
  pagamentos = new Map();
  comandos = [];
});

after(async () => {
  if (server) await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  await db.closePool();
  Pool.prototype.connect = conectarOriginal;
});

test('pagamento simulado exige autenticação, perfil, unidade e dados válidos', async () => {
  const body = { id_pedido: '10', valor_pago: 12.30, forma_pagamento: 'PIX' };
  assert.equal((await request('/api/pagamentos', { method: 'POST', usuario: null, body })).status, 401);
  assert.equal((await request('/api/pagamentos', { method: 'POST', usuario: '4', body })).status, 403);
  assert.equal((await request('/api/pagamentos', { method: 'POST', usuario: '3', body: { ...body, id_pedido: '11', valor_pago: 0 } })).status, 403);
  assert.equal((await request('/api/pagamentos', { method: 'POST', usuario: '3', body: { ...body, valor_pago: 12.3, forma_pagamento: 'OUTRO' } })).status, 400);
  assert.equal((await request('/api/pagamentos', { method: 'POST', usuario: '3', body: { ...body, transacao_gateway: 'externa' } })).status, 400);
  assert.equal((await request('/api/pagamentos', { method: 'POST', usuario: '3', body: { ...body, valor_pago: 12.29 } })).status, 409);
  assert.equal((await request('/api/pagamentos', { method: 'POST', usuario: '3', body: { ...body, id_pedido: '12', valor_pago: 5 } })).status, 409);
  assert.equal((await request('/api/pagamentos', { method: 'POST', usuario: '3', body: { ...body, id_pedido: '999' } })).status, 404);
  assert.equal(pagamentos.size, 0);
  const criado = await request('/api/pagamentos', { method: 'POST', usuario: '3', body });
  assert.equal(criado.status, 201);
  assert.equal(criado.body.status_pagamento, 'APROVADO');
  assert.equal(criado.body.transacao_gateway, null);
  assert.ok(comandos.some((sql) => sql.includes('FROM public.pedidos') && sql.includes('FOR UPDATE')));
  assert.equal((await request('/api/pagamentos', { method: 'POST', usuario: '3', body })).status, 409);
});

test('consulta é limitada pela unidade do pedido e aceita pedidos gratuitos', async () => {
  await request('/api/pagamentos', { method: 'POST', body: { id_pedido: '10', valor_pago: 12.3, forma_pagamento: 'DINHEIRO' } });
  assert.equal((await request('/api/pagamentos', { method: 'POST', body: { id_pedido: '11', valor_pago: 0, forma_pagamento: 'CARTAO' } })).status, 201);
  assert.equal((await request('/api/pagamentos', { usuario: null })).status, 401);
  assert.deepEqual((await request('/api/pagamentos', { usuario: '4' })).body.map((p) => p.id_pedido), ['10']);
  assert.deepEqual((await request('/api/pagamentos?limite=1&pagina=1')).body.map((p) => p.id_pedido), ['11']);
  assert.equal((await request('/api/pagamentos?limite=101')).status, 400);
  assert.equal((await request('/api/pagamentos/2', { usuario: '2' })).status, 403);
  assert.equal((await request('/api/pagamentos/2')).status, 200);
  assert.equal((await request('/api/pagamentos/999')).status, 404);
  assert.equal((await request('/api/pagamentos/9223372036854775808')).status, 400);
});

test('cancelamento exige estorno manual e pagamento estornado não pode ser substituído', async () => {
  const body = { id_pedido: '10', valor_pago: 12.3, forma_pagamento: 'PIX' };
  await request('/api/pagamentos', { method: 'POST', usuario: '3', body });
  assert.equal((await request('/api/pedidos/10', { method: 'DELETE', usuario: '3' })).status, 409);
  assert.equal((await request('/api/pedidos/10/status', { method: 'PATCH', usuario: '3', body: { status: 'CANCELADO' } })).status, 409);
  assert.equal(pedidos.get('10').status, 'PENDENTE');
  assert.equal((await request('/api/pagamentos/1/estorno', { method: 'PATCH', usuario: '3' })).status, 403);
  const estornado = await request('/api/pagamentos/1/estorno', { method: 'PATCH', usuario: '2' });
  assert.equal(estornado.status, 200);
  assert.equal(estornado.body.status_pagamento, 'ESTORNADO');
  assert.equal((await request('/api/pagamentos/1/estorno', { method: 'PATCH', usuario: '2' })).status, 409);
  assert.equal((await request('/api/pagamentos', { method: 'POST', usuario: '3', body })).status, 409);
  assert.equal((await request('/api/pedidos/10', { method: 'DELETE', usuario: '3' })).status, 200);
  assert.equal(pedidos.get('10').status, 'CANCELADO');
  assert.ok(comandos.some((sql) => sql.includes('FROM public.pagamentos') && sql.includes('FOR UPDATE')));
  assert.ok(comandos.includes('ROLLBACK'));
  assert.equal(comandos.at(-1), 'RELEASE');
});

test('estorno respeita unidade e recusa pedido após confirmação ou inexistente', async () => {
  await request('/api/pagamentos', { method: 'POST', body: { id_pedido: '11', valor_pago: 0, forma_pagamento: 'PIX' } });
  assert.equal((await request('/api/pagamentos/1/estorno', { method: 'PATCH', usuario: '2' })).status, 403);
  assert.equal((await request('/api/pagamentos/999/estorno', { method: 'PATCH' })).status, 404);
  pedidos.get('11').status = 'EM_PREPARACAO';
  assert.equal((await request('/api/pagamentos/1/estorno', { method: 'PATCH' })).status, 409);
  assert.equal(pagamentos.get('1').status_pagamento, 'APROVADO');
});

test('pedido sem pagamento pode ser cancelado, mas não confirmado; pagamento aprovado permite confirmar', async () => {
  pedidos.get('11').status = 'PENDENTE';
  const cancelar = await request('/api/pedidos/11', { method: 'DELETE' });
  assert.equal(cancelar.status, 200);
  assert.equal(cancelar.body.status, 'CANCELADO');
  const semPagamento = await request('/api/pedidos/10/status', {
    method: 'PATCH', usuario: '3', body: { status: 'CONFIRMADO' }
  });
  assert.equal(semPagamento.status, 409);
  assert.equal(semPagamento.body.erro.codigo, 'PAGAMENTO_NAO_APROVADO');
  assert.equal(pedidos.get('10').status, 'PENDENTE');
  await request('/api/pagamentos', {
    method: 'POST', usuario: '3', body: { id_pedido: '10', valor_pago: 12.3, forma_pagamento: 'PIX' }
  });
  const confirmar = await request('/api/pedidos/10/status', {
    method: 'PATCH', usuario: '3', body: { status: 'CONFIRMADO' }
  });
  assert.equal(confirmar.status, 200);
  assert.equal(confirmar.body.status, 'CONFIRMADO');
  assert.equal((await request('/api/pagamentos/1/estorno', { method: 'PATCH', usuario: '2' })).status, 200);
  const aposEstorno = await request('/api/pedidos/10/status', {
    method: 'PATCH', usuario: '3', body: { status: 'EM_PREPARACAO' }
  });
  assert.equal(aposEstorno.status, 409);
  assert.equal(aposEstorno.body.erro.codigo, 'PAGAMENTO_NAO_APROVADO');
  assert.equal(pedidos.get('10').status, 'CONFIRMADO');
});

test('pagamento aprovado parcial não satisfaz a confirmação do pedido', async () => {
  pagamentos.set('1', {
    id_pagamento: '1', id_pedido: '10', valor_pago: '12.29',
    forma_pagamento: 'PIX', status_pagamento: 'APROVADO'
  });
  const confirmar = await request('/api/pedidos/10/status', {
    method: 'PATCH', usuario: '3', body: { status: 'CONFIRMADO' }
  });
  assert.equal(confirmar.status, 409);
  assert.equal(confirmar.body.erro.codigo, 'PAGAMENTO_NAO_APROVADO');
  assert.equal(pedidos.get('10').status, 'PENDENTE');
});
