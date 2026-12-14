const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const { Pool } = require('pg');

const url = process.env.PROMO_TEST_DATABASE_URL;
const habilitado = Boolean(url && process.env.PROMO_TEST_ALLOW_DB_WRITES === '1');

test('associações concorrentes respeitam unicidade na aplicação e no PostgreSQL', {
  skip: habilitado ? false : 'Requer PROMO_TEST_DATABASE_URL de banco isolado e PROMO_TEST_ALLOW_DB_WRITES=1',
  timeout: 30000
}, async () => {
  const schema = `promocoes_test_${crypto.randomUUID().replace(/-/g, '')}`;
  const prefixo = `"${schema}".`;
  const admin = new Pool({ connectionString: url, max: 4 });
  let criado = false;
  let db;
  try {
    await admin.query(`CREATE SCHEMA "${schema}"`);
    criado = true;
    const inicial = await fs.readFile(path.join(__dirname, '..', 'migrations', '001_initial.sql'), 'utf8');
    const migracao = await fs.readFile(path.join(__dirname, '..', 'migrations', '002_promocoes_pedidos.sql'), 'utf8');
    const adaptar = (sql) => sql.replace(/\bpublic\./g, prefixo);
    await admin.query(adaptar(inicial));
    await admin.query(`INSERT INTO ${prefixo}unidades (id_unidade) VALUES (1)`);
    await admin.query(`INSERT INTO ${prefixo}produtos (id_produto, nome, preco) VALUES (1, 'Produto', 10)`);
    await admin.query(`INSERT INTO ${prefixo}pedidos (id_pedido, id_unidade, canal_pedido, valor_total) VALUES (1, 1, 'WEB', 10)`);
    await admin.query(`INSERT INTO ${prefixo}itens_pedido (id_pedido, id_produto, quantidade, preco_unitario, subtotal) VALUES (1, 1, 1, 10, 10)`);
    await admin.query(adaptar(migracao));
    const historico = await admin.query(`SELECT preco_original, percentual_desconto FROM ${prefixo}itens_pedido WHERE id_pedido = 1`);
    assert.deepEqual(historico.rows[0], { preco_original: null, percentual_desconto: null });
    await admin.query(`INSERT INTO ${prefixo}promocoes
      (id_promocao, nome_promocao, tipo_desconto, valor_desconto, data_inicio, data_fim)
      VALUES (1, 'Promoção 1', 'PERCENTUAL', 10, NOW() - interval '1 day', NOW() + interval '1 day'),
             (2, 'Promoção 2', 'PERCENTUAL', 20, NOW() - interval '1 day', NOW() + interval '1 day')`);

    process.env.DATABASE_URL = url;
    process.env.JWT_SECRET = 'test-secret-with-at-least-32-characters';
    process.env.JWT_EXPIRES_IN = '8h';
    db = require('../src/config/db');
    const appPool = db.getPool();
    const conectar = appPool.connect.bind(appPool);
    appPool.connect = async () => {
      const client = await conectar();
      return {
        query(sql, values) { return client.query(adaptar(sql), values); },
        release() { client.release(); }
      };
    };
    const service = require('../src/services/promocoes.service');
    const associar = await Promise.allSettled([
      service.associarProduto('1', { id_produto: '1' }),
      service.associarProduto('1', { id_produto: '1' })
    ]);
    assert.equal(associar.filter((r) => r.status === 'fulfilled').length, 1);
    const conflito = associar.find((r) => r.status === 'rejected');
    assert.equal(conflito.reason.status, 409);

    const existentes = await admin.query(`SELECT id_promocao_produto FROM ${prefixo}promocao_produto WHERE id_promocao = 1`);
    const primeiro = existentes.rows[0].id_promocao_produto;
    await service.alterarAssociacao('1', primeiro, { ativo: false });
    const segundo = await admin.query(`INSERT INTO ${prefixo}promocao_produto (id_promocao, id_produto, ativo)
      VALUES (1, 1, FALSE) RETURNING id_promocao_produto`);
    const reativar = await Promise.allSettled([
      service.alterarAssociacao('1', primeiro, { ativo: true }),
      service.alterarAssociacao('1', segundo.rows[0].id_promocao_produto, { ativo: true })
    ]);
    assert.equal(reativar.filter((r) => r.status === 'fulfilled').length, 1);
    assert.equal(reativar.find((r) => r.status === 'rejected').reason.status, 409);

    const insercoes = await Promise.allSettled([
      admin.query(`INSERT INTO ${prefixo}promocao_produto (id_promocao, id_produto) VALUES (2, 1)`),
      admin.query(`INSERT INTO ${prefixo}promocao_produto (id_promocao, id_produto) VALUES (2, 1)`)
    ]);
    assert.equal(insercoes.filter((r) => r.status === 'fulfilled').length, 1);
    assert.equal(insercoes.find((r) => r.status === 'rejected').reason.code, '23505');
    const duplicadas = await admin.query(`SELECT COUNT(*)::int AS quantidade FROM (
      SELECT id_promocao, id_produto FROM ${prefixo}promocao_produto WHERE ativo
      GROUP BY id_promocao, id_produto HAVING COUNT(*) > 1
    ) duplicadas`);
    assert.equal(duplicadas.rows[0].quantidade, 0);
  } finally {
    try {
      if (db) await db.closePool();
    } finally {
      try {
        if (criado) await admin.query(`DROP SCHEMA "${schema}" CASCADE`);
      } finally {
        await admin.end();
      }
    }
  }
});
