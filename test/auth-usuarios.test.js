const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');

process.env.DATABASE_URL = 'postgresql://test:test@localhost:5432/test';
process.env.JWT_SECRET = 'test-secret-with-at-least-32-characters';
process.env.JWT_EXPIRES_IN = '8h';

const db = require('../src/config/db');
const usuarios = [];
const pool = {
  async query(sql, values = []) {
    if (sql.includes('pg_advisory_xact_lock')) return { rows: [] };
    if (sql.startsWith('SELECT 1 FROM usuarios')) {
      return { rowCount: usuarios.some((usuario) => usuario.email.toLowerCase() === values[0].toLowerCase() && usuario.id_usuario !== values[1]) ? 1 : 0 };
    }
    if (sql.startsWith('INSERT INTO usuarios')) {
      const [nome, email, senha_hash, id_unidade, perfil, ativo] = values;
      const usuario = { id_usuario: String(usuarios.length + 1), nome, email, senha_hash, id_unidade, perfil, ativo };
      usuarios.push(usuario);
      const { senha_hash: _, ...publico } = usuario;
      return { rows: [publico] };
    }
    if (sql.startsWith('UPDATE usuarios')) {
      const usuario = usuarios.find((item) => item.id_usuario === values[values.length - 1]);
      if (!usuario) return { rows: [] };
      const campos = sql.match(/SET ([\s\S]*?)\s+WHERE/)[1].split(', ').map((campo) => campo.split(' = ')[0]);
      campos.forEach((campo, index) => { usuario[campo] = values[index]; });
      const { senha_hash: _, ...publico } = usuario;
      return { rows: [publico] };
    }
    if (sql.includes('WHERE LOWER(email)')) {
      return { rows: usuarios.filter((usuario) => usuario.email.toLowerCase() === values[0].toLowerCase()) };
    }
    if (sql.includes('WHERE id_usuario')) {
      const usuario = usuarios.find((item) => item.id_usuario === values[0] && (!sql.includes('ativo = TRUE') || item.ativo));
      if (!usuario) return { rows: [] };
      const { senha_hash: _, ...publico } = usuario;
      return { rows: [publico] };
    }
    if (sql.includes('FROM usuarios ORDER BY')) {
      const rows = [...usuarios].reverse().slice(values[1], values[1] + values[0]).map(({ senha_hash: _, ...publico }) => publico);
      return { rows };
    }
    throw new Error(`Consulta inesperada: ${sql}`);
  }
};
db.getPool = () => pool;
db.transaction = (callback) => callback(pool);

const app = require('../src/app');
let server;
let base;

async function request(path, body, token, method = 'POST') {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: { 'content-type': 'application/json', ...(token && { authorization: `Bearer ${token}` }) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  });

  return { status: response.status, body: response.status === 204 ? null : await response.json() };
}

before(async () => {
  usuarios.push({
    id_usuario: '1', nome: 'Admin', email: 'admin@example.com',
    senha_hash: await bcrypt.hash('senha-segura', 4), id_unidade: null,
    perfil: 'ADMINISTRADOR', ativo: true
  });
  server = await new Promise((resolve) => {
    const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
  });
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  if (server) await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
});

test('login valida credenciais e retorna token e usuário sem hash', async () => {
  const login = await request('/api/auth/login', { email: ' ADMIN@example.com ', senha: 'senha-segura' });
  assert.equal(login.status, 200);
  assert.equal(login.body.usuario.id_usuario, '1');
  assert.equal(login.body.usuario.senha_hash, undefined);
  assert.equal(jwt.verify(login.body.token, process.env.JWT_SECRET).sub, '1');
  assert.equal((await request('/api/auth/login', { email: 'admin@example.com', senha: 'incorreta' })).status, 401);
  assert.equal((await request('/api/auth/login', { email: 'naoexiste@example.com', senha: 'senha-segura' })).status, 401);
  assert.equal((await request('/api/auth/login', { email: 'invalido', senha: 'senha-segura' })).status, 400);
});

test('cadastro exige token válido e perfil administrador', async () => {
  const input = { nome: 'Usuário', email: 'novo@example.com', senha: 'senha-segura', id_unidade: 1, perfil: 'ATENDENTE', ativo: true };
  assert.equal((await request('/api/usuarios', input)).status, 401);
  assert.equal((await request('/api/usuarios', input, 'invalido')).status, 401);
  const expirado = jwt.sign({ exp: Math.floor(Date.now() / 1000) - 1 }, process.env.JWT_SECRET, { subject: '1' });
  assert.equal((await request('/api/usuarios', input, expirado)).status, 401);
  usuarios.push({ id_usuario: '2', nome: 'Atendente', email: 'atendente@example.com', senha_hash: usuarios[0].senha_hash, id_unidade: '1', perfil: 'ATENDENTE', ativo: true });
  const atendente = jwt.sign({}, process.env.JWT_SECRET, { subject: '2' });
  assert.equal((await request('/api/usuarios', input, atendente)).status, 403);
  usuarios[1].ativo = false;
  assert.equal((await request('/api/usuarios', input, atendente)).status, 401);
  assert.equal((await request('/api/auth/login', { email: 'atendente@example.com', senha: 'senha-segura' })).status, 401);
});

test('cadastro valida os dados, armazena hash e impede e-mail duplicado', async () => {
  const token = jwt.sign({}, process.env.JWT_SECRET, { subject: '1' });
  const input = { nome: 'Nova pessoa', email: ' Novo@Example.com ', senha: 'senha-segura', id_unidade: 1, perfil: 'GERENTE', ativo: true };
  assert.equal((await request('/api/usuarios', { ...input, senha: 'curta' }, token)).status, 400);
  assert.equal((await request('/api/usuarios', { ...input, senha: 'á'.repeat(37) }, token)).status, 400);
  assert.equal((await request('/api/usuarios', { ...input, id_unidade: null }, token)).status, 400);
  assert.equal((await request('/api/usuarios', { ...input, perfil: 'ADMIN' }, token)).status, 400);
  assert.equal((await request('/api/usuarios', { ...input, senha_hash: 'injetado' }, token)).status, 400);
  const created = await request('/api/usuarios', input, token);
  assert.equal(created.status, 201);
  assert.equal(created.body.email, 'novo@example.com');
  assert.equal(created.body.senha_hash, undefined);
  assert.equal(created.body.senha, undefined);
  assert.notEqual(usuarios[2].senha_hash, input.senha);
  assert.equal(await bcrypt.compare(input.senha, usuarios[2].senha_hash), true);
  assert.equal((await request('/api/usuarios', { ...input, email: 'NOVO@example.com' }, token)).status, 409);
  const login = await request('/api/auth/login', { email: 'NOVO@example.com', senha: input.senha });
  assert.equal(login.status, 200);
  assert.equal(login.body.usuario.id_usuario, created.body.id_usuario);
});

test('gerenciamento exige administrador e lista sem expor senhas', async () => {
  const token = jwt.sign({}, process.env.JWT_SECRET, { subject: '1' });
  const atendente = jwt.sign({}, process.env.JWT_SECRET, { subject: '2' });
  assert.equal((await request('/api/usuarios', undefined, undefined, 'GET')).status, 401);
  assert.equal((await request('/api/usuarios', undefined, atendente, 'GET')).status, 401);
  const lista = await request('/api/usuarios?limite=2&pagina=1', undefined, token, 'GET');
  assert.equal(lista.status, 200);
  assert.equal(lista.body.length, 2);
  assert.ok(lista.body.every((usuario) => !('senha_hash' in usuario)));
  const usuario = await request('/api/usuarios/3', undefined, token, 'GET');
  assert.equal(usuario.status, 200);
  assert.equal(usuario.body.id_usuario, '3');
  assert.equal(usuario.body.senha_hash, undefined);
  assert.equal((await request('/api/usuarios/abc', undefined, token, 'GET')).status, 400);
  assert.equal((await request('/api/usuarios/9223372036854775808', undefined, token, 'GET')).status, 400);
  assert.equal((await request('/api/usuarios/999', undefined, token, 'GET')).status, 404);
});

test('atualização valida unidade e e-mail, protege o próprio perfil e desativa usuário', async () => {
  const token = jwt.sign({}, process.env.JWT_SECRET, { subject: '1' });
  assert.equal((await request('/api/usuarios/1', { ativo: false }, token, 'PATCH')).status, 400);
  assert.equal((await request('/api/usuarios/3', {}, token, 'PATCH')).status, 400);
  assert.equal((await request('/api/usuarios/3', { id_unidade: null }, token, 'PATCH')).status, 400);
  assert.equal((await request('/api/usuarios/3', { email: 'ADMIN@example.com' }, token, 'PATCH')).status, 409);
  assert.equal((await request('/api/usuarios/999', { nome: 'Novo' }, token, 'PATCH')).status, 404);
  const atualizado = await request('/api/usuarios/3', { nome: 'Alterado', senha: 'outra-senha-segura', id_unidade: '9223372036854775807' }, token, 'PATCH');
  assert.equal(atualizado.status, 200);
  assert.equal(atualizado.body.id_unidade, '9223372036854775807');
  assert.equal(atualizado.body.senha_hash, undefined);
  assert.equal(await bcrypt.compare('outra-senha-segura', usuarios[2].senha_hash), true);
  assert.equal((await request('/api/usuarios/3', { ativo: false }, token, 'PATCH')).status, 200);
  assert.equal((await request('/api/auth/login', { email: 'novo@example.com', senha: 'outra-senha-segura' })).status, 401);
});

test('login recusa e-mail que já está duplicado no banco', async () => {
  usuarios.push({ ...usuarios[0], id_usuario: '4', email: 'ADMIN@example.com' });
  try {
    const login = await request('/api/auth/login', { email: 'admin@example.com', senha: 'senha-segura' });
    assert.equal(login.status, 401);
    assert.equal(login.body.token, undefined);
  } finally {
    usuarios.pop();
  }
});

test('PUT exige representação completa e preserva ou altera a senha quando solicitado', async () => {
  const token = jwt.sign({}, process.env.JWT_SECRET, { subject: '1' });
  const registro = {
    id_usuario: '10', nome: 'Pessoa', email: 'put@example.com',
    senha_hash: await bcrypt.hash('senha-inicial', 4), id_unidade: '1', perfil: 'ATENDENTE', ativo: true
  };
  usuarios.push(registro);
  const dados = { nome: 'Pessoa atualizada', email: 'PUT@example.com', id_unidade: 1, perfil: 'GERENTE', ativo: true };
  try {
    assert.equal((await request('/api/usuarios/10', dados, undefined, 'PUT')).status, 401);
    const usuarioToken = jwt.sign({}, process.env.JWT_SECRET, { subject: '10' });
    assert.equal((await request('/api/usuarios/10', dados, usuarioToken, 'PUT')).status, 403);
    const { ativo, ...incompleto } = dados;
    assert.equal((await request('/api/usuarios/10', incompleto, token, 'PUT')).status, 400);
    assert.equal((await request('/api/usuarios/10', { ...dados, id_unidade: null }, token, 'PUT')).status, 400);
    assert.equal((await request('/api/usuarios/10', { ...dados, email: 'admin@example.com' }, token, 'PUT')).status, 409);
    assert.equal((await request('/api/usuarios/999', dados, token, 'PUT')).status, 404);
    const hashOriginal = registro.senha_hash;
    const atualizado = await request('/api/usuarios/10', dados, token, 'PUT');
    assert.equal(atualizado.status, 200);
    assert.equal(atualizado.body.nome, dados.nome);
    assert.equal(atualizado.body.email, 'put@example.com');
    assert.equal(atualizado.body.perfil, 'GERENTE');
    assert.equal(atualizado.body.senha_hash, undefined);
    assert.equal(registro.senha_hash, hashOriginal);
    const comSenha = await request('/api/usuarios/10', { ...dados, senha: 'senha-nova-segura' }, token, 'PUT');
    assert.equal(comSenha.status, 200);
    assert.notEqual(registro.senha_hash, 'senha-nova-segura');
    assert.equal(await bcrypt.compare('senha-nova-segura', registro.senha_hash), true);

    const proprio = { nome: 'Admin', email: 'admin@example.com', id_unidade: null, perfil: 'ADMINISTRADOR', ativo: true };
    assert.equal((await request('/api/usuarios/1', proprio, token, 'PUT')).status, 200);
    assert.equal((await request('/api/usuarios/1', { ...proprio, ativo: false }, token, 'PUT')).status, 400);
    assert.equal((await request('/api/usuarios/1', { ...proprio, perfil: 'GERENTE', id_unidade: 1 }, token, 'PUT')).status, 400);
  } finally {
    usuarios.pop();
  }
});

test('DELETE desativa sem remover registro e mantém restrições de autenticação', async () => {
  const token = jwt.sign({}, process.env.JWT_SECRET, { subject: '1' });
  const registro = {
    id_usuario: '10', nome: 'Pessoa', email: 'delete@example.com',
    senha_hash: await bcrypt.hash('senha-inicial', 4), id_unidade: '1', perfil: 'ATENDENTE', ativo: true
  };
  usuarios.push(registro);
  const usuarioToken = jwt.sign({}, process.env.JWT_SECRET, { subject: '10' });
  try {
    assert.equal((await request('/api/usuarios/10', undefined, undefined, 'DELETE')).status, 401);
    assert.equal((await request('/api/usuarios/10', undefined, usuarioToken, 'DELETE')).status, 403);
    assert.equal((await request('/api/usuarios/1', undefined, token, 'DELETE')).status, 400);
    assert.equal((await request('/api/usuarios/invalido', undefined, token, 'DELETE')).status, 400);
    assert.equal((await request('/api/usuarios/999', undefined, token, 'DELETE')).status, 404);
    assert.equal((await request('/api/usuarios/10', undefined, token, 'DELETE')).status, 204);
    assert.equal(registro.ativo, false);
    assert.ok(usuarios.includes(registro));
    assert.equal((await request('/api/usuarios/10', undefined, token, 'DELETE')).status, 204);
    assert.equal((await request('/api/usuarios', undefined, usuarioToken, 'GET')).status, 401);
    assert.equal((await request('/api/auth/login', { email: registro.email, senha: 'senha-inicial' })).status, 401);
  } finally {
    usuarios.pop();
  }
});
