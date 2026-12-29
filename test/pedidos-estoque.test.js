const { test, before, beforeEach, after } = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const { Pool } = require('pg');

process.env.DATABASE_URL = 'postgresql://test:test@localhost:5432/test';
process.env.JWT_SECRET = 'test-secret-with-at-least-32-characters';
process.env.JWT_EXPIRES_IN = '8h';

const db = require('../src/config/db');
let estado;
let comandos;
let falhar;
let fila;

async function consultar(sql, values, atual) {
  if (sql.includes('FROM usuarios WHERE id_usuario')) {
    return { rows: [{ id_usuario: '1', perfil: 'ADMINISTRADOR', id_unidade: null }] };
  }
  if (sql.includes('LEFT JOIN LATERAL')) {
    return { rows: values[0].map((id) => ({
      id_produto: id, preco_original: '1.00', id_promocao: null, valor_desconto: null, preco_com_desconto: '1.00'
    })) };
  }
  if (sql.includes('FROM public.pedidos') && sql.includes('WHERE id_pedido = $1')) {
    assert.match(sql, /FOR UPDATE/);
    const pedido = atual.pedidos.get(values[0]);
    return { rows: pedido ? [{ ...pedido }] : [] };
  }
  if (sql.includes('FROM public.movimentacoes_estoque m')) {
    return { rows: atual.movimentacoes.filter((m) => m.id_pedido === values[0]).map((m) => ({
      ...m, ...atual.estoques.get(m.id_estoque)
    })) };
  }
  if (sql.includes('FROM public.itens_pedido')) {
    return { rows: atual.itens.filter((item) => item.id_pedido === values[0]).map((item) => ({ ...item })) };
  }
  if (sql.includes('FROM public.estoque') && sql.includes('ANY($2::bigint[])')) {
    assert.match(sql, /ORDER BY id_produto FOR UPDATE/);
    return { rows: [...atual.estoques.values()]
      .filter((e) => e.id_unidade === values[0] && values[1].includes(e.id_produto))
      .sort((a, b) => Number(a.id_produto) - Number(b.id_produto)).map((e) => ({ ...e })) };
  }
  if (sql.startsWith('SELECT EXISTS') && sql.includes('FROM public.pagamentos')) {
    const valorPago = atual.pagamentosValores.get(values[0]) ?? atual.pedidos.get(values[0])?.valor_total;
    return { rows: [{ existe: atual.pagamentos.get(values[0]) === 'APROVADO'
      && (values[1] == null || valorPago === values[1]) }] };
  }
  if (sql.startsWith('INSERT INTO public.pedidos')) {
    const [id_cliente, id_unidade, canal_pedido, observacoes, valor_total] = values;
    const pedido = { id_pedido: '12', id_cliente, id_unidade, canal_pedido, observacoes, valor_total, status: 'PENDENTE', estoque_integrado: false };
    atual.pedidos.set(pedido.id_pedido, pedido);
    return { rows: [{ ...pedido }] };
  }
  if (sql.startsWith('INSERT INTO public.itens_pedido')) {
    const [id_pedido, id_produto, quantidade, preco_unitario, subtotal, preco_original, percentual_desconto] = values;
    const item = { id_pedido, id_produto, quantidade, preco_unitario, subtotal, preco_original, percentual_desconto };
    atual.itens.push(item);
    return { rows: [{ ...item }] };
  }
  if (sql.startsWith('UPDATE public.estoque')) {
    const estoque = atual.estoques.get(values[2]);
    estoque.quantidade_atual = values[0];
    estoque.quantidade_minima = values[1];
    return { rows: [{ ...estoque }] };
  }
  if (sql.startsWith('INSERT INTO public.movimentacoes_estoque')) {
    const [id_estoque, id_pedido, tipo_movimentacao, quantidade, motivo] = values;
    if (falhar === 'movimentacao' && id_estoque === '2') throw new Error('Falha simulada na movimentação');
    const movimentacao = { id_estoque, id_pedido, tipo_movimentacao, quantidade, motivo };
    atual.movimentacoes.push(movimentacao);
    return { rows: [movimentacao] };
  }
  if (sql.startsWith('UPDATE public.pedidos')) {
    if (falhar === 'status') throw new Error('Falha simulada no status');
    const pedido = atual.pedidos.get(values[1]);
    pedido.status = values[0];
    if (values[0] === 'CONFIRMADO') pedido.estoque_integrado = true;
    return { rows: [{ ...pedido }] };
  }
  throw new Error(`Consulta inesperada: ${sql}`);
}

const pool = {
  async query(sql, values = []) { return consultar(sql, values, estado); },
  async connect() {
    let atual;
    let liberar;
    return {
      async query(sql, values = []) {
        comandos.push(sql);
        if (sql === 'BEGIN') {
          const anterior = fila;
          fila = new Promise((resolve) => { liberar = resolve; });
          await anterior;
          atual = structuredClone(estado);
          return { rows: [] };
        }
        if (sql === 'COMMIT') { estado = atual; liberar(); return { rows: [] }; }
        if (sql === 'ROLLBACK') { liberar(); return { rows: [] }; }
        return consultar(sql, values, atual);
      },
      release() {}
    };
  }
};
db.getPool = () => pool;
const conectarOriginal = Pool.prototype.connect;
Pool.prototype.connect = pool.connect;
const app = require('../src/app');
let server;
let base;

async function alterar(status, id = '10', method = 'PATCH') {
  const token = jwt.sign({}, process.env.JWT_SECRET, { subject: '1' });
  const response = await fetch(`${base}/api/pedidos/${id}${method === 'PATCH' ? '/status' : ''}`, {
    method,
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    ...(method === 'PATCH' ? { body: JSON.stringify({ status }) } : {})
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
  estado = {
    pedidos: new Map([['10', { id_pedido: '10', id_unidade: '1', status: 'PENDENTE', valor_total: '5.00', estoque_integrado: false }]]),
    itens: [
      { id_pedido: '10', id_produto: '20', quantidade: 3 },
      { id_pedido: '10', id_produto: '21', quantidade: 2 }
    ],
    estoques: new Map([
      ['1', { id_estoque: '1', id_unidade: '1', id_produto: '20', quantidade_atual: 5, quantidade_minima: 0 }],
      ['2', { id_estoque: '2', id_unidade: '1', id_produto: '21', quantidade_atual: 4, quantidade_minima: 0 }]
    ]),
    movimentacoes: [],
    pagamentos: new Map(),
    pagamentosValores: new Map()
  };
  comandos = [];
  falhar = null;
  fila = Promise.resolve();
});

after(async () => {
  if (server) await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  await db.closePool();
  Pool.prototype.connect = conectarOriginal;
});

test('compra criada e confirmada baixa o estoque dos itens da unidade', async () => {
  const token = jwt.sign({}, process.env.JWT_SECRET, { subject: '1' });
  const response = await fetch(`${base}/api/pedidos`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({
      id_unidade: '1', canal_pedido: 'WEB',
      itens: [{ id_produto: '20', quantidade: 3, preco_unitario: 1 }]
    })
  });
  assert.equal(response.status, 201);
  const pedido = await response.json();
  estado.pagamentos.set(pedido.id_pedido, 'APROVADO');
  assert.equal((await alterar('CONFIRMADO', pedido.id_pedido)).status, 200);
  assert.equal(estado.estoques.get('1').quantidade_atual, 2);
  assert.equal(estado.movimentacoes[0].id_pedido, pedido.id_pedido);
  assert.equal(estado.movimentacoes[0].tipo_movimentacao, 'SAIDA');
});

test('confirmação baixa cada item e registra saída vinculada uma única vez', async () => {
  estado.pagamentos.set('10', 'APROVADO');
  assert.equal((await alterar('CONFIRMADO')).status, 200);
  assert.equal(estado.pedidos.get('10').status, 'CONFIRMADO');
  assert.equal(estado.pedidos.get('10').estoque_integrado, true);
  assert.deepEqual([...estado.estoques.values()].map((e) => e.quantidade_atual), [2, 2]);
  assert.deepEqual(estado.movimentacoes.map((m) => [m.id_pedido, m.tipo_movimentacao, m.quantidade]), [
    ['10', 'SAIDA', 3], ['10', 'SAIDA', 2]
  ]);
  assert.equal((await alterar('CONFIRMADO')).status, 409);
  assert.equal(estado.movimentacoes.length, 2);
});

test('estoque insuficiente ou ausente impede confirmação sem baixa parcial', async () => {
  estado.pagamentos.set('10', 'APROVADO');
  estado.estoques.get('2').quantidade_atual = 1;
  assert.equal((await alterar('CONFIRMADO')).status, 409);
  assert.deepEqual([...estado.estoques.values()].map((e) => e.quantidade_atual), [5, 1]);
  assert.equal(estado.pedidos.get('10').status, 'PENDENTE');
  assert.equal(estado.movimentacoes.length, 0);
  estado.estoques.delete('2');
  assert.equal((await alterar('CONFIRMADO')).status, 409);
  assert.equal(estado.estoques.get('1').quantidade_atual, 5);
  assert.equal(estado.movimentacoes.length, 0);
});

test('cancelamento devolve apenas baixa comprovada e não devolve duas vezes', async () => {
  estado.pagamentos.set('10', 'APROVADO');
  assert.equal((await alterar('CONFIRMADO')).status, 200);
  estado.pagamentos.set('10', 'ESTORNADO');
  assert.equal((await alterar(null, '10', 'DELETE')).status, 200);
  assert.deepEqual([...estado.estoques.values()].map((e) => e.quantidade_atual), [5, 4]);
  assert.deepEqual(estado.movimentacoes.map((m) => m.tipo_movimentacao), ['SAIDA', 'SAIDA', 'ENTRADA', 'ENTRADA']);
  assert.equal((await alterar('CANCELADO')).status, 409);
  assert.equal(estado.movimentacoes.length, 4);
});

test('cancelamento pendente e legado sem baixa vinculada não movimentam estoque', async () => {
  assert.equal((await alterar('CANCELADO')).status, 200);
  estado.pedidos.set('11', { id_pedido: '11', id_unidade: '1', status: 'CONFIRMADO', estoque_integrado: false });
  const legado = await alterar('CANCELADO', '11');
  assert.equal(legado.status, 200);
  assert.equal(estado.pedidos.get('11').status, 'CANCELADO');
  assert.equal((await alterar('CANCELADO', '11')).status, 409);
  assert.equal(estado.movimentacoes.length, 0);
  assert.deepEqual([...estado.estoques.values()].map((e) => e.quantidade_atual), [5, 4]);
});

test('pagamento aprovado impede cancelamento e preserva a baixa', async () => {
  estado.pagamentos.set('10', 'APROVADO');
  assert.equal((await alterar('CONFIRMADO')).status, 200);
  estado.pagamentosValores.set('10', '4.99');
  assert.equal((await alterar('CANCELADO')).status, 409);
  assert.equal(estado.pedidos.get('10').status, 'CONFIRMADO');
  assert.deepEqual([...estado.estoques.values()].map((e) => e.quantidade_atual), [2, 2]);
  assert.equal(estado.movimentacoes.length, 2);
});

for (const ponto of ['movimentacao', 'status']) {
  test(`falha em ${ponto} reverte estoque, histórico e status`, async () => {
    estado.pagamentos.set('10', 'APROVADO');
    falhar = ponto;
    assert.equal((await alterar('CONFIRMADO')).status, 500);
    assert.equal(estado.pedidos.get('10').status, 'PENDENTE');
    assert.deepEqual([...estado.estoques.values()].map((e) => e.quantidade_atual), [5, 4]);
    assert.equal(estado.movimentacoes.length, 0);
    assert.ok(comandos.includes('ROLLBACK'));
  });
}

test('histórico parcial impede devolução inconsistente', async () => {
  estado.pagamentos.set('10', 'APROVADO');
  assert.equal((await alterar('CONFIRMADO')).status, 200);
  estado.pagamentos.set('10', 'ESTORNADO');
  estado.movimentacoes.pop();
  assert.equal((await alterar('CANCELADO')).status, 409);
  assert.equal(estado.pedidos.get('10').status, 'CONFIRMADO');
  assert.deepEqual([...estado.estoques.values()].map((e) => e.quantidade_atual), [2, 2]);
});

test('pedido integrado com histórico ausente não é tratado como legado', async () => {
  estado.pagamentos.set('10', 'APROVADO');
  assert.equal((await alterar('CONFIRMADO')).status, 200);
  estado.pagamentos.set('10', 'ESTORNADO');
  estado.movimentacoes = [];
  const resultado = await alterar('CANCELADO');
  assert.equal(resultado.status, 409);
  assert.equal(resultado.body.erro.codigo, 'HISTORICO_ESTOQUE_INDISPONIVEL');
  assert.equal(estado.pedidos.get('10').status, 'CONFIRMADO');
  assert.deepEqual([...estado.estoques.values()].map((e) => e.quantidade_atual), [2, 2]);
});

test('pedido legado com movimentação vinculada exige reconciliação', async () => {
  estado.pedidos.get('10').status = 'CONFIRMADO';
  estado.movimentacoes.push({
    id_pedido: '10', id_estoque: '1', tipo_movimentacao: 'SAIDA', quantidade: 3, motivo: 'registro anterior'
  });
  assert.equal((await alterar('CANCELADO')).status, 409);
  assert.equal(estado.pedidos.get('10').status, 'CONFIRMADO');
  assert.equal(estado.estoques.get('1').quantidade_atual, 5);
});

test('pedido pendente com movimentação vinculada não pode ser cancelado', async () => {
  estado.movimentacoes.push({
    id_pedido: '10', id_estoque: '1', tipo_movimentacao: 'SAIDA', quantidade: 3, motivo: 'registro inconsistente'
  });
  assert.equal((await alterar('CANCELADO')).status, 409);
  assert.equal(estado.pedidos.get('10').status, 'PENDENTE');
  assert.equal(estado.estoques.get('1').quantidade_atual, 5);
});

test('falha no cancelamento reverte a devolução e permite nova tentativa', async () => {
  estado.pagamentos.set('10', 'APROVADO');
  assert.equal((await alterar('CONFIRMADO')).status, 200);
  estado.pagamentos.set('10', 'ESTORNADO');
  falhar = 'status';
  assert.equal((await alterar('CANCELADO')).status, 500);
  assert.equal(estado.pedidos.get('10').status, 'CONFIRMADO');
  assert.equal(estado.movimentacoes.length, 2);
  assert.deepEqual([...estado.estoques.values()].map((e) => e.quantidade_atual), [2, 2]);
  falhar = null;
  assert.equal((await alterar('CANCELADO')).status, 200);
  assert.deepEqual([...estado.estoques.values()].map((e) => e.quantidade_atual), [5, 4]);
});

test('devolução que excede o limite do estoque é rejeitada integralmente', async () => {
  estado.pagamentos.set('10', 'APROVADO');
  assert.equal((await alterar('CONFIRMADO')).status, 200);
  estado.pagamentos.set('10', 'ESTORNADO');
  estado.estoques.get('2').quantidade_atual = 2147483647;
  assert.equal((await alterar('CANCELADO')).status, 409);
  assert.equal(estado.pedidos.get('10').status, 'CONFIRMADO');
  assert.equal(estado.estoques.get('1').quantidade_atual, 2);
  assert.equal(estado.movimentacoes.length, 2);
});

test('pedido sem itens não pode ser confirmado', async () => {
  estado.pagamentos.set('10', 'APROVADO');
  estado.itens = [];
  assert.equal((await alterar('CONFIRMADO')).status, 409);
  assert.equal(estado.pedidos.get('10').status, 'PENDENTE');
  assert.equal(estado.movimentacoes.length, 0);
});

test('confirmações simultâneas do mesmo pedido não duplicam a baixa simulada', async () => {
  estado.pagamentos.set('10', 'APROVADO');
  const respostas = await Promise.all([alterar('CONFIRMADO'), alterar('CONFIRMADO')]);
  assert.deepEqual(respostas.map((r) => r.status).sort(), [200, 409]);
  assert.equal(estado.movimentacoes.length, 2);
  assert.deepEqual([...estado.estoques.values()].map((e) => e.quantidade_atual), [2, 2]);
});

test('pedidos concorrentes não consomem o mesmo saldo simulado', async () => {
  estado.pedidos.set('11', { id_pedido: '11', id_unidade: '1', status: 'PENDENTE', valor_total: '5.00', estoque_integrado: false });
  estado.itens.push({ id_pedido: '11', id_produto: '20', quantidade: 3 });
  estado.pagamentos.set('10', 'APROVADO');
  estado.pagamentos.set('11', 'APROVADO');
  const respostas = await Promise.all([alterar('CONFIRMADO'), alterar('CONFIRMADO', '11')]);
  assert.deepEqual(respostas.map((r) => r.status).sort(), [200, 409]);
  assert.equal(estado.estoques.get('1').quantidade_atual, 2);
});

test('pedido positivo sem pagamento aprovado não confirma nem baixa estoque', async () => {
  const resposta = await alterar('CONFIRMADO');
  assert.equal(resposta.status, 409);
  assert.equal(resposta.body.erro.codigo, 'PAGAMENTO_NAO_APROVADO');
  assert.equal(estado.pedidos.get('10').status, 'PENDENTE');
  assert.deepEqual([...estado.estoques.values()].map((e) => e.quantidade_atual), [5, 4]);
  assert.equal(estado.movimentacoes.length, 0);
  assert.ok(!comandos.some((sql) => sql.startsWith('UPDATE public.estoque')));
  const bloqueioPedido = comandos.findIndex((sql) => sql.includes('FROM public.pedidos') && sql.includes('FOR UPDATE'));
  const verificacaoPagamento = comandos.findIndex((sql) => sql.startsWith('SELECT EXISTS') && sql.includes('FROM public.pagamentos'));
  assert.ok(bloqueioPedido >= 0);
  assert.ok(verificacaoPagamento > bloqueioPedido);
});

test('pagamento aprovado parcial não permite confirmar nem iniciar preparação', async () => {
  estado.pagamentos.set('10', 'APROVADO');
  estado.pagamentosValores.set('10', '4.99');
  const confirmar = await alterar('CONFIRMADO');
  assert.equal(confirmar.status, 409);
  assert.equal(confirmar.body.erro.codigo, 'PAGAMENTO_NAO_APROVADO');
  assert.equal(estado.pedidos.get('10').status, 'PENDENTE');
  assert.deepEqual([...estado.estoques.values()].map((e) => e.quantidade_atual), [5, 4]);
  assert.equal(estado.movimentacoes.length, 0);

  estado.pedidos.get('10').status = 'CONFIRMADO';
  estado.pedidos.get('10').estoque_integrado = true;
  const preparar = await alterar('EM_PREPARACAO');
  assert.equal(preparar.status, 409);
  assert.equal(preparar.body.erro.codigo, 'PAGAMENTO_NAO_APROVADO');
  assert.deepEqual([...estado.estoques.values()].map((e) => e.quantidade_atual), [5, 4]);
  assert.equal(estado.movimentacoes.length, 0);
});

test('pedido gratuito pode confirmar e iniciar preparação sem consultar pagamento', async () => {
  estado.pedidos.get('10').valor_total = '0.00';
  assert.equal((await alterar('CONFIRMADO')).status, 200);
  assert.equal((await alterar('EM_PREPARACAO')).status, 200);
  assert.equal(estado.pedidos.get('10').status, 'EM_PREPARACAO');
  assert.deepEqual([...estado.estoques.values()].map((e) => e.quantidade_atual), [2, 2]);
  assert.equal(estado.movimentacoes.length, 2);
  assert.ok(!comandos.some((sql) => sql.startsWith('SELECT EXISTS') && sql.includes('FROM public.pagamentos')));
});

test('pedido positivo com pagamento aprovado pode confirmar e iniciar preparação', async () => {
  estado.pagamentos.set('10', 'APROVADO');
  assert.equal((await alterar('CONFIRMADO')).status, 200);
  assert.equal((await alterar('EM_PREPARACAO')).status, 200);
  assert.equal(estado.pedidos.get('10').status, 'EM_PREPARACAO');
  assert.deepEqual([...estado.estoques.values()].map((e) => e.quantidade_atual), [2, 2]);
  assert.equal(estado.movimentacoes.length, 2);
});

test('pedido positivo exige pagamento aprovado também para iniciar preparação', async () => {
  estado.pedidos.get('10').status = 'CONFIRMADO';
  estado.pedidos.get('10').estoque_integrado = true;
  estado.pagamentos.set('10', 'ESTORNADO');
  const resposta = await alterar('EM_PREPARACAO');
  assert.equal(resposta.status, 409);
  assert.equal(resposta.body.erro.codigo, 'PAGAMENTO_NAO_APROVADO');
  assert.equal(estado.pedidos.get('10').status, 'CONFIRMADO');
  assert.deepEqual([...estado.estoques.values()].map((e) => e.quantidade_atual), [5, 4]);
  assert.equal(estado.movimentacoes.length, 0);
});

test('total negativo é rejeitado antes de qualquer movimentação de estoque', async () => {
  estado.pedidos.get('10').valor_total = '-0.01';
  const resposta = await alterar('CONFIRMADO');
  assert.equal(resposta.status, 409);
  assert.equal(resposta.body.erro.codigo, 'TOTAL_PEDIDO_INVALIDO');
  assert.equal(estado.pedidos.get('10').status, 'PENDENTE');
  assert.deepEqual([...estado.estoques.values()].map((e) => e.quantidade_atual), [5, 4]);
  assert.equal(estado.movimentacoes.length, 0);
});
