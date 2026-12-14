const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');

process.env.DATABASE_URL = 'postgresql://test:test@localhost:5432/test';
process.env.JWT_SECRET = 'test-secret-with-at-least-32-characters';
process.env.JWT_EXPIRES_IN = '8h';

const usuarios = {
  '1': { id_usuario: '1', perfil: 'ADMINISTRADOR', id_unidade: null },
  '2': { id_usuario: '2', perfil: 'GERENTE', id_unidade: '10' },
  '3': { id_usuario: '3', perfil: 'ATENDENTE', id_unidade: '10' },
  '4': { id_usuario: '4', perfil: 'COZINHA', id_unidade: '10' }
};

const db = require('../src/config/db');
db.getPool = () => ({
  async query(sql, values) {
    assert.match(sql, /FROM usuarios WHERE id_usuario/);
    return { rows: usuarios[values[0]] ? [usuarios[values[0]]] : [] };
  }
});

for (const modulo of ['produtos', 'unidades', 'clientes', 'pedidos']) {
  const controller = require(`../src/controllers/${modulo}.controller`);
  for (const nome of Object.keys(controller)) {
    controller[nome] = (req, res) => res.status(204).end();
  }
}

const app = require('../src/app');
let server;
let base;

before(async () => {
  server = await new Promise((resolve) => {
    const instancia = app.listen(0, () => resolve(instancia));
  });
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
});

async function request(path, method, usuario, body) {
  const headers = {};
  if (usuario) headers.authorization = `Bearer ${jwt.sign({}, process.env.JWT_SECRET, { subject: usuario })}`;
  if (body) headers['content-type'] = 'application/json';
  return fetch(`${base}${path}`, { method, headers, ...(body && { body: JSON.stringify(body) }) });
}

test('consultas exigem JWT e permitem os perfis existentes', async () => {
  for (const path of [
    '/api/produtos', '/api/produtos/1', '/api/unidades', '/api/unidades/1',
    '/api/clientes', '/api/clientes/1', '/api/pedidos', '/api/pedidos/1'
  ]) {
    assert.equal((await request(path, 'GET')).status, 401, path);
    for (const usuario of Object.keys(usuarios)) {
      assert.equal((await request(path, 'GET', usuario)).status, 204, `${path}: ${usuario}`);
    }
  }
});

test('operações administrativas respeitam os perfis existentes', async () => {
  const casos = [
    ['POST', '/api/produtos', ['1', '2']],
    ['PUT', '/api/produtos/1', ['1', '2']],
    ['DELETE', '/api/produtos/1', ['1', '2']],
    ['POST', '/api/unidades', ['1']],
    ['PUT', '/api/unidades/1', ['1']],
    ['PATCH', '/api/unidades/1', ['1']],
    ['POST', '/api/clientes', ['1', '2', '3']],
    ['PUT', '/api/clientes/1', ['1', '2', '3']],
    ['PATCH', '/api/clientes/1', ['1', '2', '3']],
    ['DELETE', '/api/clientes/1', ['1', '2']],
    ['POST', '/api/pedidos', ['1', '2', '3']],
    ['DELETE', '/api/pedidos/1', ['1', '2', '3']]
  ];
  for (const [method, path, permitidos] of casos) {
    assert.equal((await request(path, method)).status, 401, `${method} ${path}`);
    for (const usuario of Object.keys(usuarios)) {
      const esperado = permitidos.includes(usuario) ? 204 : 403;
      assert.equal((await request(path, method, usuario)).status, esperado, `${method} ${path}: ${usuario}`);
    }
  }
});

test('cozinha altera status, mas não cancela por PATCH nem DELETE', async () => {
  for (const usuario of Object.keys(usuarios)) {
    assert.equal((await request('/api/pedidos/1/status', 'PATCH', usuario, { status: 'CONFIRMADO' })).status, 204);
    const esperado = usuario === '4' ? 403 : 204;
    assert.equal((await request('/api/pedidos/1/status', 'PATCH', usuario, { status: 'CANCELADO' })).status, esperado);
  }
  assert.equal((await request('/api/pedidos/1', 'DELETE', '4')).status, 403);
});

test('Swagger está público, declara JWT e documenta as operações reais', async () => {
  assert.equal((await request('/api-docs/', 'GET')).status, 200);
  const response = await request('/api-docs.json', 'GET');
  assert.equal(response.status, 200);
  const spec = await response.json();
  assert.equal(spec.openapi, '3.0.3');
  assert.equal(spec.components.securitySchemes.bearerAuth.scheme, 'bearer');
  assert.deepEqual(spec.paths['/api/auth/login'].post.security, []);
  const resgate = spec.paths['/api/fidelidade/{id_cliente}/resgates'].post;
  assert.equal(resgate.parameters.find((p) => p.name === 'Idempotency-Key').required, true);
  assert.deepEqual(resgate.requestBody.content['application/json'].schema, {
    type: 'object', additionalProperties: false, required: ['pontos'],
    properties: { pontos: { type: 'integer', minimum: 1, maximum: 2147483647 } }
  });
  const consentimento = spec.paths['/api/fidelidade/{id_cliente}/consentimento'].patch;
  assert.deepEqual(consentimento.requestBody.content['application/json'].schema, {
    type: 'object', additionalProperties: false, required: ['consentimento'],
    properties: { consentimento: { type: 'boolean' } }
  });

  const rotas = [
    ['/health', 'get'], ['/api/auth/login', 'post'], ['/api/clientes/teste', 'post'],
    ['/api/clientes', 'get,post'], ['/api/clientes/{id}', 'get,put,patch,delete'],
    ['/api/produtos', 'get,post'], ['/api/produtos/{id}', 'get,put,delete'],
    ['/api/unidades', 'get,post'], ['/api/unidades/{id}', 'get,put,patch'],
    ['/api/usuarios', 'get,post'], ['/api/usuarios/{id}', 'get,put,patch,delete'],
    ['/api/pedidos', 'get,post'], ['/api/pedidos/{id}', 'get,delete'], ['/api/pedidos/{id}/status', 'patch'],
    ['/api/pagamentos', 'get,post'], ['/api/pagamentos/{id}', 'get'], ['/api/pagamentos/{id}/estorno', 'patch'],
    ['/api/estoque', 'get,post'], ['/api/estoque/{id}', 'get,patch'], ['/api/estoque/{id}/movimentacoes', 'get,post'],
    ['/api/promocoes', 'get,post'], ['/api/promocoes/{id}', 'get,put,delete'], ['/api/promocoes/preco/{id_produto}', 'get'],
    ['/api/promocoes/{id}/produtos', 'get,post'], ['/api/promocoes/{id}/produtos/{id_associacao}', 'patch'],
    ['/api/fidelidade/{id_cliente}', 'get'], ['/api/fidelidade/{id_cliente}/movimentacoes', 'get'],
    ['/api/fidelidade/{id_cliente}/consentimento', 'patch'], ['/api/fidelidade/{id_cliente}/resgates', 'post']
  ];
  assert.equal(Object.keys(spec.paths).length, rotas.length);
  for (const [path, methods] of rotas) {
    assert.deepEqual(Object.keys(spec.paths[path]).sort(), methods.split(',').sort(), path);
  }
});
