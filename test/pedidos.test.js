const { test, before, beforeEach, after } = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const { Pool } = require('pg');

process.env.DATABASE_URL = 'postgresql://test:test@localhost:5432/test';
process.env.JWT_SECRET = 'test-secret-with-at-least-32-characters';
process.env.JWT_EXPIRES_IN = '8h';

const db = require('../src/config/db');
const consultas = [];
const persistidos = [];
const precosPromocionais = new Map();
const produtosInexistentes = new Set();
const usuarios = {
  '1': { id_usuario: '1', perfil: 'ADMINISTRADOR', id_unidade: null, ativo: true },
  '2': { id_usuario: '2', perfil: 'ATENDENTE', id_unidade: '10', ativo: true }
};

const pool = {
  async query(sql, values) {
    if (sql.includes('FROM usuarios WHERE id_usuario')) {
      const usuario = usuarios[values[0]];
      return { rows: usuario ? [usuario] : [] };
    }
    if (sql.includes('FROM public.pedidos') && sql.includes('WHERE id_pedido = $1')) {
      return { rows: persistidos.filter((item) => item.id_pedido === values[0] && item.status) };
    }
    if (sql.includes('FROM public.itens_pedido')) {
      return { rows: persistidos.filter((item) => item.id_pedido === values[0] && item.id_item_pedido) };
    }
    throw new Error(`Consulta inesperada: ${sql}`);
  },
  async connect() {
    let pendentes = [];
    return {
      async query(sql, values = []) {
        consultas.push({ sql, values });
        if (sql === 'BEGIN') return { rows: [] };
        if (sql === 'ROLLBACK') {
          pendentes = [];
          return { rows: [] };
        }
        if (sql === 'COMMIT') {
          persistidos.push(...pendentes);
          return { rows: [] };
        }
        if (sql.includes('LEFT JOIN LATERAL')) {
          return { rows: values[0].filter((id) => !produtosInexistentes.has(id)).map((id) => precosPromocionais.get(id) || {
            id_produto: id, preco_original: '1.00', id_promocao: null, valor_desconto: null, preco_com_desconto: '1.00'
          }) };
        }
        if (sql.startsWith('INSERT INTO public.pedidos')) {
          const [id_cliente, id_unidade, canal_pedido, observacoes, valor_total] = values;
          const pedido = { id_pedido: '1', id_cliente, id_unidade, canal_pedido, observacoes, valor_total, status: 'PENDENTE' };
          pendentes.push(pedido);
          return { rows: [pedido] };
        }
        if (sql.startsWith('INSERT INTO public.itens_pedido')) {
          const [id_pedido, id_produto, quantidade, preco_unitario, subtotal, preco_original, percentual_desconto] = values;
          if (id_produto === '999') {
            const error = new Error('Produto inexistente');
            error.code = '23503';
            throw error;
          }
          const item = {
            id_item_pedido: String(pendentes.length), id_pedido, id_produto, quantidade,
            preco_unitario: Number(preco_unitario).toFixed(2), subtotal,
            preco_original: Number(preco_original).toFixed(2), percentual_desconto
          };
          pendentes.push(item);
          return { rows: [item] };
        }
        throw new Error(`Consulta inesperada: ${sql}`);
      },
      release() {
        consultas.push({ sql: 'RELEASE' });
      }
    };
  }
};
db.getPool = () => pool;
const conectarOriginal = Pool.prototype.connect;
Pool.prototype.connect = pool.connect;

const app = require('../src/app');
let server;
let base;

const pedido = {
  id_cliente: '5',
  id_unidade: '10',
  canal_pedido: 'WEB',
  observacoes: 'Sem pimenta',
  itens: [
    { id_produto: '20', quantidade: 3, preco_unitario: 0.1 },
    { id_produto: '21', quantidade: 2, preco_unitario: 1.25 }
  ]
};

async function criar(body, usuario = '1') {
  const token = usuario && jwt.sign({}, process.env.JWT_SECRET, { subject: usuario });
  const response = await fetch(`${base}/api/pedidos`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(token && { authorization: `Bearer ${token}` }) },
    body: JSON.stringify(body)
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
  consultas.length = 0;
  persistidos.length = 0;
  precosPromocionais.clear();
  produtosInexistentes.clear();
});

after(async () => {
  if (server) await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  await db.closePool();
  Pool.prototype.connect = conectarOriginal;
});

test('POST cria pedido e itens com totais exatos na mesma transação', async () => {
  const response = await criar(pedido, '2');
  assert.equal(response.status, 201);
  assert.equal(response.body.id_cliente, '5');
  assert.equal(response.body.id_unidade, '10');
  assert.equal(response.body.status, 'PENDENTE');
  assert.equal(response.body.valor_total, '2.80');
  assert.deepEqual(response.body.itens.map((item) => item.subtotal), ['0.30', '2.50']);
  assert.equal(persistidos.length, 3);
  assert.deepEqual(consultas.map(({ sql }) => sql.split(' ')[0]), ['BEGIN', 'SELECT', 'INSERT', 'INSERT', 'INSERT', 'COMMIT', 'RELEASE']);
  assert.ok(consultas.filter(({ sql }) => sql.startsWith('INSERT')).every(({ sql }) => sql.includes('$1')));
});

test('POST exige autenticação e respeita a unidade do usuário', async () => {
  assert.equal((await criar(pedido, null)).status, 401);
  assert.equal((await criar({ ...pedido, id_unidade: '11' }, '2')).status, 403);
  assert.equal(consultas.length, 0);
  assert.equal((await criar({ ...pedido, id_unidade: '11', id_cliente: null, observacoes: null })).status, 201);
});

test('POST valida campos, restrições dos itens e limites numéricos', async () => {
  const invalidos = [
    { ...pedido, canal_pedido: 'OUTRO' },
    { ...pedido, id_unidade: '9223372036854775808' },
    { ...pedido, itens: [] },
    { ...pedido, itens: [{ id_produto: 20, quantidade: 0, preco_unitario: 1 }] },
    { ...pedido, itens: [{ id_produto: 20, quantidade: 1.5, preco_unitario: 1 }] },
    { ...pedido, itens: [{ id_produto: 20, quantidade: 2147483648, preco_unitario: 1 }] },
    { ...pedido, itens: [{ id_produto: 20, quantidade: 1, preco_unitario: 1.001 }] },
    { ...pedido, itens: [{ id_produto: 20, quantidade: 2, preco_unitario: 99999999.99 }] },
    { ...pedido, itens: [{ id_produto: 20, quantidade: 1, preco_unitario: 50000000 }, { id_produto: 21, quantidade: 1, preco_unitario: 50000000 }] },
    { ...pedido, itens: [{ id_produto: 20, quantidade: 1, preco_unitario: 1 }, { id_produto: '20', quantidade: 1, preco_unitario: 1 }] },
    { ...pedido, status: 'ENTREGUE' }
  ];
  for (const invalido of invalidos) {
    assert.equal((await criar(invalido)).status, 400, JSON.stringify(invalido));
  }
  assert.ok(consultas.every(({ sql }) => !sql.startsWith('INSERT')));
  const maximo = await criar({ id_unidade: 10, canal_pedido: 'APP', itens: [{ id_produto: 20, quantidade: 1, preco_unitario: 99999999.99 }] });
  assert.equal(maximo.status, 201);
  assert.equal(maximo.body.valor_total, '99999999.99');
  assert.equal(maximo.body.id_cliente, null);
});

test('POST desfaz pedido e itens se a inserção de um item falhar', async () => {
  const response = await criar({
    ...pedido,
    itens: [pedido.itens[0], { id_produto: '999', quantidade: 1, preco_unitario: 1 }]
  });
  assert.equal(response.status, 409);
  assert.equal(persistidos.length, 0);
  assert.equal(consultas.at(-2).sql, 'ROLLBACK');
  assert.equal(consultas.at(-1).sql, 'RELEASE');
});

test('POST calcula promoções e preserva histórico dos itens na consulta posterior', async () => {
  precosPromocionais.set('20', {
    id_produto: '20', id_promocao: '4', preco_original: '0.05',
    valor_desconto: '50.00', preco_com_desconto: '0.03'
  });
  const criado = await criar(pedido, '2');
  assert.equal(criado.status, 201);
  assert.equal(criado.body.valor_total, '2.59');
  assert.equal(criado.body.itens[0].preco_original, '0.05');
  assert.equal(criado.body.itens[0].percentual_desconto, '50.00');
  assert.equal(criado.body.itens[0].preco_unitario, '0.03');
  assert.equal(criado.body.itens[1].preco_original, '1.25');
  assert.equal(criado.body.itens[1].percentual_desconto, '0.00');
  precosPromocionais.clear();
  const token = jwt.sign({}, process.env.JWT_SECRET, { subject: '2' });
  const response = await fetch(`${base}/api/pedidos/1`, { headers: { authorization: `Bearer ${token}` } });
  const detalhe = await response.json();
  assert.equal(response.status, 200);
  assert.equal(detalhe.itens[0].preco_original, '0.05');
  assert.equal(detalhe.itens[0].percentual_desconto, '50.00');
  assert.equal(detalhe.itens[0].preco_unitario, '0.03');
});

test('POST aplica desconto integral antes de validar o limite do total', async () => {
  precosPromocionais.set('20', {
    id_produto: '20', id_promocao: '5', preco_original: '99999999.99',
    valor_desconto: '100.00', preco_com_desconto: '0.00'
  });
  const criado = await criar({
    id_unidade: '10', canal_pedido: 'WEB',
    itens: [{ id_produto: '20', quantidade: 2, preco_unitario: 99999999.99 }]
  });
  assert.equal(criado.status, 201);
  assert.equal(criado.body.valor_total, '0.00');
  assert.equal(criado.body.itens[0].preco_original, '99999999.99');
  assert.equal(criado.body.itens[0].percentual_desconto, '100.00');
});

test('POST rejeita produto inexistente sem gravar o pedido', async () => {
  produtosInexistentes.add('21');
  const response = await criar(pedido);
  assert.equal(response.status, 409);
  assert.equal(persistidos.length, 0);
  assert.ok(consultas.every(({ sql }) => !sql.startsWith('INSERT')));
  assert.equal(consultas.at(-2).sql, 'ROLLBACK');
});
