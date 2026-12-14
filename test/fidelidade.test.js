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
let estado;
let falharMovimentacao;
let chaveSequencia = 0;
let bloqueado = false;
let aguardando = [];
let esperasBloqueio = 0;

async function bloquear() {
  if (bloqueado) {
    esperasBloqueio++;
    await new Promise((resolve) => aguardando.push(resolve));
  } else {
    bloqueado = true;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

function liberar() {
  const proximo = aguardando.shift();
  if (proximo) proximo();
  else bloqueado = false;
}

function copiar(estadoAtual) {
  return {
    clientes: new Set(estadoAtual.clientes),
    fidelidades: new Map([...estadoAtual.fidelidades].map(([id, item]) => [id, { ...item }])),
    pedidos: new Map([...estadoAtual.pedidos].map(([id, item]) => [id, { ...item }])),
    pagamentos: new Map([...estadoAtual.pagamentos].map(([id, item]) => [id, { ...item }])),
    movimentacoes: estadoAtual.movimentacoes.map((item) => ({ ...item }))
  };
}

async function consultar(sql, values, atual) {
  if (sql.includes('FROM usuarios WHERE id_usuario')) {
    return { rows: usuarios[values[0]] ? [usuarios[values[0]]] : [] };
  }
  if (sql.startsWith('SELECT 1 FROM public.clientes')) {
    return { rowCount: atual.clientes.has(values[0]) ? 1 : 0 };
  }
  if (sql.startsWith('SELECT') && sql.includes('FROM public.fidelidade WHERE id_cliente')) {
    const item = atual.fidelidades.get(values[0]);
    return { rows: item ? [{ ...item }] : [] };
  }
  if (sql.startsWith('SELECT') && sql.includes('FROM public.fidelidade WHERE id_fidelidade')) {
    const item = [...atual.fidelidades.values()].find((f) => f.id_fidelidade === values[0]);
    return { rows: item ? [{ ...item }] : [] };
  }
  if (sql.startsWith('INSERT INTO public.fidelidade')) {
    const [id, consentimento] = values;
    const existente = atual.fidelidades.get(id);
    const item = existente || { id_fidelidade: id, id_cliente: id, pontos_saldo: 0, data_consentimento: null };
    if (consentimento && !item.consentimento) item.data_consentimento = 'agora';
    item.consentimento = consentimento;
    item.data_atualizacao = 'agora';
    atual.fidelidades.set(id, item);
    return { rows: [{ ...item }] };
  }
  if (sql.startsWith('UPDATE public.fidelidade')) {
    const item = [...atual.fidelidades.values()].find((f) => f.id_fidelidade === values[1]);
    item.pontos_saldo = values[0];
    return { rows: [{ ...item }] };
  }
  if (sql.startsWith('SELECT') && sql.includes('FROM public.movimentacoes_fidelidade')) {
    if (sql.includes('chave_idempotencia = $2')) {
      const item = atual.movimentacoes.find((m) =>
        m.id_fidelidade === values[0] && m.chave_idempotencia === values[1]);
      if (!item) return { rows: [] };
      const { chave_idempotencia, ...restante } = item;
      return { rows: [restante] };
    }
    const itens = sql.includes('WHERE id_pagamento')
      ? atual.movimentacoes.filter((m) => m.id_pagamento === values[0] && m.tipo_movimentacao === 'ACUMULO')
      : atual.movimentacoes.filter((m) => m.id_fidelidade === values[0]).reverse().slice(values[2], values[2] + values[1]);
    return { rows: itens.map(({ chave_idempotencia, fidelidade_apos, ...m }) => ({ ...m })) };
  }
  if (sql.startsWith('INSERT INTO public.movimentacoes_fidelidade')) {
    const [id_fidelidade, id_pagamento, id_usuario, tipo_movimentacao, pontos, chave_idempotencia, fidelidade_apos] = values;
    if (falharMovimentacao || (id_pagamento && atual.movimentacoes.some((m) =>
      m.id_pagamento === id_pagamento && m.tipo_movimentacao === tipo_movimentacao)) ||
      (chave_idempotencia && atual.movimentacoes.some((m) =>
        m.id_fidelidade === id_fidelidade && m.chave_idempotencia === chave_idempotencia))) {
      const error = new Error('Falha simulada na movimentação');
      error.code = '23505';
      throw error;
    }
    const item = {
      id_movimentacao_fidelidade: String(atual.movimentacoes.length + 1),
      id_fidelidade, id_pagamento, id_usuario, tipo_movimentacao, pontos
    };
    atual.movimentacoes.push({
      ...item, chave_idempotencia, fidelidade_apos: fidelidade_apos && JSON.parse(fidelidade_apos)
    });
    return { rows: [{ ...item }] };
  }
  if (sql.includes('FROM public.pedidos') && sql.includes('WHERE id_pedido = $1')) {
    const pedido = atual.pedidos.get(values[0]);
    return { rows: pedido ? [{ ...pedido }] : [] };
  }
  if (sql.startsWith('INSERT INTO public.pagamentos')) {
    const [id_pedido, valor_pago, forma_pagamento] = values;
    if ([...atual.pagamentos.values()].some((p) => p.id_pedido === id_pedido)) {
      const error = new Error('Pagamento duplicado');
      error.code = '23505';
      throw error;
    }
    const item = {
      id_pagamento: String(atual.pagamentos.size + 1), id_pedido,
      valor_pago: Number(valor_pago).toFixed(2), forma_pagamento, status_pagamento: 'APROVADO'
    };
    atual.pagamentos.set(item.id_pagamento, item);
    return { rows: [{ ...item }] };
  }
  if (sql.startsWith('SELECT') && sql.includes('FROM public.pagamentos WHERE id_pagamento')) {
    const item = atual.pagamentos.get(values[0]);
    return { rows: item ? [{ ...item }] : [] };
  }
  if (sql.startsWith('UPDATE public.pagamentos')) {
    const item = atual.pagamentos.get(values[0]);
    item.status_pagamento = 'ESTORNADO';
    return { rows: [{ ...item }] };
  }
  throw new Error(`Consulta inesperada: ${sql}`);
}

const pool = {
  async query(sql, values = []) {
    return consultar(sql, values, estado);
  },
  async connect() {
    let atual;
    let possuiBloqueio = false;
    return {
      async query(sql, values = []) {
        if (sql === 'BEGIN') { atual = copiar(estado); return { rows: [] }; }
        if (sql === 'COMMIT') { estado = atual; return { rows: [] }; }
        if (sql === 'ROLLBACK') return { rows: [] };
        if (sql.includes('FROM public.fidelidade WHERE') && sql.includes('FOR UPDATE')) {
          await bloquear();
          possuiBloqueio = true;
          const recente = copiar(estado);
          atual.fidelidades = recente.fidelidades;
          atual.movimentacoes = recente.movimentacoes;
        }
        return consultar(sql, values, atual);
      },
      release() { if (possuiBloqueio) liberar(); }
    };
  }
};
db.getPool = () => pool;
const conectarOriginal = Pool.prototype.connect;
Pool.prototype.connect = pool.connect;

const app = require('../src/app');
let server;
let base;

async function request(path, { method = 'GET', body, usuario = '1', chave } = {}) {
  const token = usuario && jwt.sign({}, process.env.JWT_SECRET, { subject: usuario });
  if (chave === undefined && path.endsWith('/resgates')) chave = `teste-${++chaveSequencia}`;
  const response = await fetch(`${base}${path}`, {
    method,
    headers: {
      ...(token && { authorization: `Bearer ${token}` }),
      ...(chave !== undefined && chave !== null && { 'Idempotency-Key': chave }),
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
  delete process.env.FIDELIDADE_PONTOS_POR_REAL;
  falharMovimentacao = false;
  esperasBloqueio = 0;
  estado = {
    clientes: new Set(['20', '21']),
    fidelidades: new Map([
      ['20', { id_fidelidade: '20', id_cliente: '20', pontos_saldo: 0, consentimento: true }],
      ['21', { id_fidelidade: '21', id_cliente: '21', pontos_saldo: 0, consentimento: false }]
    ]),
    pedidos: new Map([
      ['10', { id_pedido: '10', id_cliente: '20', id_unidade: '10', status: 'PENDENTE', valor_total: '12.39' }],
      ['11', { id_pedido: '11', id_cliente: '21', id_unidade: '10', status: 'PENDENTE', valor_total: '5.00' }],
      ['12', { id_pedido: '12', id_cliente: null, id_unidade: '10', status: 'PENDENTE', valor_total: '0.00' }]
    ]),
    pagamentos: new Map(),
    movimentacoes: []
  };
});

after(async () => {
  if (server) await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  await db.closePool();
  Pool.prototype.connect = conectarOriginal;
  delete process.env.FIDELIDADE_PONTOS_POR_REAL;
});

test('consultas, consentimento e resgate exigem autenticação e perfis autorizados', async () => {
  assert.equal((await request('/api/fidelidade/20', { usuario: null })).status, 401);
  assert.equal((await request('/api/fidelidade/20', { usuario: '4' })).status, 200);
  assert.equal((await request('/api/fidelidade/20/resgates', { method: 'POST', usuario: '4', body: { pontos: 1 } })).status, 403);
  assert.equal((await request('/api/fidelidade/20/consentimento', { method: 'PATCH', usuario: '4', body: { consentimento: true } })).status, 403);
  assert.equal((await request('/api/fidelidade/999/consentimento', { method: 'PATCH', body: { consentimento: true } })).status, 404);
  assert.equal((await request('/api/fidelidade/20/resgates', { method: 'POST', body: { pontos: 0 } })).status, 400);
  assert.equal((await request('/api/fidelidade/20/movimentacoes?limite=0')).status, 400);
  const resposta = await request('/api/fidelidade/21/consentimento', {
    method: 'PATCH', usuario: '3', body: { consentimento: true }
  });
  assert.equal(resposta.status, 200);
  assert.equal(resposta.body.consentimento, true);
});

test('pagamento gera pontos inteiros com taxa configurada e histórico vinculado', async () => {
  process.env.FIDELIDADE_PONTOS_POR_REAL = '0.25';
  const body = { id_pedido: '10', valor_pago: 12.39, forma_pagamento: 'PIX' };
  const pago = await request('/api/pagamentos', { method: 'POST', usuario: '3', body });
  assert.equal(pago.status, 201);
  assert.deepEqual(pago.body.fidelidade, { status: 'ACUMULADO', pontos: 3 });
  assert.equal(estado.fidelidades.get('20').pontos_saldo, 3);
  const historico = await request('/api/fidelidade/20/movimentacoes');
  assert.equal(historico.body.length, 1);
  assert.equal(historico.body[0].id_pagamento, pago.body.id_pagamento);
  assert.equal(historico.body[0].tipo_movimentacao, 'ACUMULO');
  assert.equal((await request('/api/pagamentos', { method: 'POST', usuario: '3', body })).status, 409);
  assert.equal(estado.fidelidades.get('20').pontos_saldo, 3);
  assert.equal(estado.movimentacoes.length, 1);
});

test('acúmulo repetido para o mesmo pagamento não duplica saldo', async () => {
  process.env.FIDELIDADE_PONTOS_POR_REAL = '1';
  const pago = await request('/api/pagamentos', {
    method: 'POST', body: { id_pedido: '10', valor_pago: 12.39, forma_pagamento: 'PIX' }
  });
  const fidelidadeService = require('../src/services/fidelidade.service');
  await assert.rejects(
    db.transaction((client) => fidelidadeService.acumularPagamento(
      estado.pedidos.get('10'), pago.body, usuarios['1'], client
    )),
    { code: '23505' }
  );
  assert.equal(estado.fidelidades.get('20').pontos_saldo, 12);
  assert.equal(estado.movimentacoes.length, 1);
});

test('sem taxa, cliente ou consentimento o pagamento informa que não gerou pontos', async () => {
  const primeiro = await request('/api/pagamentos', {
    method: 'POST', body: { id_pedido: '10', valor_pago: 12.39, forma_pagamento: 'PIX' }
  });
  assert.equal(primeiro.body.fidelidade.status, 'TAXA_NAO_CONFIGURADA');
  assert.equal((await request('/api/pagamentos/1/estorno', { method: 'PATCH' })).status, 200);
  process.env.FIDELIDADE_PONTOS_POR_REAL = '1';
  const segundo = await request('/api/pagamentos', {
    method: 'POST', body: { id_pedido: '11', valor_pago: 5, forma_pagamento: 'PIX' }
  });
  assert.equal(segundo.body.fidelidade.status, 'SEM_CONSENTIMENTO');
  const terceiro = await request('/api/pagamentos', {
    method: 'POST', body: { id_pedido: '12', valor_pago: 0, forma_pagamento: 'PIX' }
  });
  assert.equal(terceiro.body.fidelidade.status, 'SEM_CLIENTE');
  assert.equal((await request('/api/pagamentos/3/estorno', { method: 'PATCH' })).status, 200);
  assert.equal(estado.movimentacoes.length, 0);
});

test('configuração de taxa inválida é rejeitada explicitamente', () => {
  const { loadEnv } = require('../src/config/env');
  const configuracao = {
    DATABASE_URL: 'postgresql://test:test@localhost:5432/test',
    JWT_SECRET: 'test-secret-with-at-least-32-characters'
  };
  assert.throws(() => loadEnv({ ...configuracao, FIDELIDADE_PONTOS_POR_REAL: '0' }), /FIDELIDADE_PONTOS_POR_REAL/);
  assert.throws(() => loadEnv({ ...configuracao, FIDELIDADE_PONTOS_POR_REAL: 'abc' }), /FIDELIDADE_PONTOS_POR_REAL/);
  assert.equal(loadEnv(configuracao).FIDELIDADE_PONTOS_POR_REAL, undefined);
});

test('resgate valida saldo e consentimento; estorno reverte pontos mesmo após retirada', async () => {
  process.env.FIDELIDADE_PONTOS_POR_REAL = '1';
  await request('/api/pagamentos', {
    method: 'POST', body: { id_pedido: '10', valor_pago: 12.39, forma_pagamento: 'PIX' }
  });
  assert.equal((await request('/api/fidelidade/20/resgates', { method: 'POST', usuario: '3', body: { pontos: 13 } })).status, 409);
  const resgate = await request('/api/fidelidade/20/resgates', { method: 'POST', usuario: '3', body: { pontos: 1 } });
  assert.equal(resgate.status, 201);
  assert.equal(resgate.body.fidelidade.pontos_saldo, 11);
  assert.equal((await request('/api/pagamentos/1/estorno', { method: 'PATCH', usuario: '2' })).status, 409);
  assert.equal(estado.pagamentos.get('1').status_pagamento, 'APROVADO');
  estado.pedidos.set('13', {
    id_pedido: '13', id_cliente: '20', id_unidade: '10', status: 'PENDENTE', valor_total: '1.00'
  });
  assert.equal((await request('/api/pagamentos', {
    method: 'POST', body: { id_pedido: '13', valor_pago: 1, forma_pagamento: 'PIX' }
  })).status, 201);
  await request('/api/fidelidade/20/consentimento', { method: 'PATCH', body: { consentimento: false } });
  assert.equal((await request('/api/fidelidade/20/resgates', { method: 'POST', body: { pontos: 1 } })).status, 409);
  assert.equal((await request('/api/pagamentos/1/estorno', { method: 'PATCH', usuario: '2' })).status, 200);
  assert.equal(estado.fidelidades.get('20').pontos_saldo, 0);
  assert.deepEqual(estado.movimentacoes.map((m) => m.tipo_movimentacao), ['ACUMULO', 'RESGATE', 'ACUMULO', 'ESTORNO']);
});

test('falha no histórico desfaz pagamento ou resgate e não altera saldo', async () => {
  process.env.FIDELIDADE_PONTOS_POR_REAL = '1';
  falharMovimentacao = true;
  const pago = await request('/api/pagamentos', {
    method: 'POST', body: { id_pedido: '10', valor_pago: 12.39, forma_pagamento: 'PIX' }
  });
  assert.equal(pago.status, 409);
  assert.equal(estado.pagamentos.size, 0);
  assert.equal(estado.fidelidades.get('20').pontos_saldo, 0);
  estado.fidelidades.get('20').pontos_saldo = 5;
  const resgate = await request('/api/fidelidade/20/resgates', { method: 'POST', body: { pontos: 2 }, chave: 'falha' });
  assert.equal(resgate.status, 409);
  assert.equal(estado.fidelidades.get('20').pontos_saldo, 5);
  assert.equal(estado.movimentacoes.length, 0);
  falharMovimentacao = false;
  assert.equal((await request('/api/fidelidade/20/resgates', { method: 'POST', body: { pontos: 2 }, chave: 'falha' })).status, 201);
  assert.equal(estado.fidelidades.get('20').pontos_saldo, 3);
  assert.equal(estado.movimentacoes.length, 1);
});

test('resgate exige chave e repete resultado original mesmo após alteração do cadastro', async () => {
  estado.fidelidades.get('20').pontos_saldo = 5;
  const path = '/api/fidelidade/20/resgates';
  assert.equal((await request(path, { method: 'POST', body: { pontos: 2 }, chave: null })).status, 400);
  assert.equal((await request(path, { method: 'POST', body: { pontos: 2 }, chave: '  ' })).status, 400);
  assert.equal((await request(path, { method: 'POST', body: { pontos: 2 }, chave: 'x'.repeat(129) })).status, 400);
  const primeiro = await request(path, { method: 'POST', body: { pontos: 2 }, chave: 'pedido-1' });
  assert.equal(primeiro.status, 201);
  assert.equal(primeiro.body.fidelidade.pontos_saldo, 3);
  estado.fidelidades.get('20').consentimento = false;
  estado.fidelidades.get('20').pontos_saldo = 0;
  const repetido = await request(path, { method: 'POST', body: { pontos: 2 }, chave: 'pedido-1' });
  assert.deepEqual(repetido, primeiro);
  const conflito = await request(path, { method: 'POST', body: { pontos: 1 }, chave: 'pedido-1' });
  assert.equal(conflito.status, 409);
  assert.equal(conflito.body.erro.codigo, 'CHAVE_IDEMPOTENCIA_CONFLITANTE');
  assert.equal(estado.fidelidades.get('20').pontos_saldo, 0);
  assert.equal(estado.movimentacoes.length, 1);
});

test('resgates simultâneos com a mesma chave descontam uma única vez', async () => {
  estado.fidelidades.get('20').pontos_saldo = 5;
  const opcoes = { method: 'POST', body: { pontos: 4 }, chave: 'simultaneo' };
  const respostas = await Promise.all([
    request('/api/fidelidade/20/resgates', opcoes),
    request('/api/fidelidade/20/resgates', opcoes)
  ]);
  assert.equal(respostas[0].status, 201);
  assert.deepEqual(respostas[1], respostas[0]);
  assert.equal(estado.fidelidades.get('20').pontos_saldo, 1);
  assert.equal(estado.movimentacoes.length, 1);
  assert.ok(esperasBloqueio > 0);
});

test('estorno usa o histórico mesmo se o cliente do pedido tiver mudado', async () => {
  process.env.FIDELIDADE_PONTOS_POR_REAL = '1';
  await request('/api/pagamentos', {
    method: 'POST', body: { id_pedido: '10', valor_pago: 12.39, forma_pagamento: 'PIX' }
  });
  estado.pedidos.get('10').id_cliente = null;
  assert.equal((await request('/api/pagamentos/1/estorno', { method: 'PATCH' })).status, 200);
  assert.equal(estado.fidelidades.get('20').pontos_saldo, 0);
  assert.equal(estado.movimentacoes[1].tipo_movimentacao, 'ESTORNO');
});
