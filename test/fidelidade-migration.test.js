const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const { Pool } = require('pg');

const url = process.env.FIDELIDADE_TEST_DATABASE_URL;
const habilitado = Boolean(url && process.env.FIDELIDADE_TEST_ALLOW_DB_WRITES === '1');

test('migrations preservam histórico e exigem chave em novos resgates', {
  skip: habilitado ? false : 'Requer banco isolado e autorizado e FIDELIDADE_TEST_ALLOW_DB_WRITES=1',
  timeout: 30000
}, async () => {
  const schema = `fidelidade_test_${crypto.randomUUID().replace(/-/g, '')}`;
  const prefixo = `"${schema}".`;
  const pool = new Pool({ connectionString: url, max: 1 });
  let client;
  let iniciada = false;

  async function rejeitar(sql, codigo) {
    await client.query('SAVEPOINT falha_esperada');
    try {
      await assert.rejects(client.query(sql), { code: codigo });
    } finally {
      await client.query('ROLLBACK TO SAVEPOINT falha_esperada');
      await client.query('RELEASE SAVEPOINT falha_esperada');
    }
  }

  async function migrar(arquivo) {
    const sql = await fs.readFile(path.join(__dirname, '..', 'migrations', arquivo), 'utf8');
    await client.query(sql.replace(/\bpublic\./g, prefixo));
  }

  try {
    client = await pool.connect();
    await client.query('BEGIN');
    iniciada = true;
    await client.query(`CREATE SCHEMA "${schema}"`);
    await migrar('001_initial.sql');
    await migrar('002_promocoes_pedidos.sql');
    await migrar('003_fidelidade_movimentacoes.sql');
    await client.query(`INSERT INTO ${prefixo}usuarios (id_usuario, nome, email, senha_hash, perfil)
      VALUES (1, 'Operador', 'operador@example.com', 'hash', 'ADMINISTRADOR')`);
    await client.query(`INSERT INTO ${prefixo}clientes (id_cliente, nome)
      VALUES (1, 'Histórico'), (2, 'Saldo legado'), (3, 'Sem histórico')`);
    await client.query(`INSERT INTO ${prefixo}fidelidade (id_fidelidade, id_cliente, pontos_saldo)
      VALUES (1, 1, 0), (2, 2, 10), (3, 3, 0)`);
    await client.query(`INSERT INTO ${prefixo}movimentacoes_fidelidade
      (id_fidelidade, id_usuario, tipo_movimentacao, pontos) VALUES (1, 1, 'RESGATE', 1)`);
    await migrar('004_fidelidade_protecao_idempotencia.sql');
    await migrar('005_fidelidade_integridade_historico.sql');

    const legada = await client.query(`SELECT chave_idempotencia, fidelidade_apos
      FROM ${prefixo}movimentacoes_fidelidade WHERE id_fidelidade = 1`);
    assert.deepEqual(legada.rows, [{ chave_idempotencia: null, fidelidade_apos: null }]);

    await rejeitar(`INSERT INTO ${prefixo}movimentacoes_fidelidade
      (id_fidelidade, id_usuario, tipo_movimentacao, pontos) VALUES (1, 1, 'RESGATE', 1)`, '23514');
    await rejeitar(`INSERT INTO ${prefixo}movimentacoes_fidelidade
      (id_fidelidade, id_usuario, tipo_movimentacao, pontos, chave_idempotencia, fidelidade_apos)
      VALUES (1, 1, 'RESGATE', 1, ' ', '{"pontos_saldo":0}')`, '23514');

    await client.query('SAVEPOINT resgate_antigo');
    await client.query(`UPDATE ${prefixo}fidelidade SET pontos_saldo = 9 WHERE id_fidelidade = 2`);
    await assert.rejects(client.query(`INSERT INTO ${prefixo}movimentacoes_fidelidade
      (id_fidelidade, id_usuario, tipo_movimentacao, pontos) VALUES (2, 1, 'RESGATE', 1)`), { code: '23514' });
    await client.query('ROLLBACK TO SAVEPOINT resgate_antigo');
    await client.query('RELEASE SAVEPOINT resgate_antigo');
    const saldoLegado = await client.query(`SELECT pontos_saldo FROM ${prefixo}fidelidade WHERE id_fidelidade = 2`);
    assert.equal(saldoLegado.rows[0].pontos_saldo, 10);

    const novoResgate = `INSERT INTO ${prefixo}movimentacoes_fidelidade
      (id_fidelidade, id_usuario, tipo_movimentacao, pontos, chave_idempotencia, fidelidade_apos)
      VALUES (1, 1, 'RESGATE', 1, 'chave-1', '{"pontos_saldo":0}')`;
    await client.query(novoResgate);
    await rejeitar(novoResgate, '23505');
    await rejeitar(`UPDATE ${prefixo}movimentacoes_fidelidade SET pontos = 2 WHERE id_fidelidade = 1`, '23514');
    await rejeitar(`DELETE FROM ${prefixo}movimentacoes_fidelidade WHERE id_fidelidade = 1`, '23514');
    await rejeitar(`DELETE FROM ${prefixo}clientes WHERE id_cliente = 1`, '23503');
    await rejeitar(`DELETE FROM ${prefixo}clientes WHERE id_cliente = 2`, '23503');

    const excluido = await client.query(`DELETE FROM ${prefixo}clientes WHERE id_cliente = 3`);
    assert.equal(excluido.rowCount, 1);
    const preservados = await client.query(`SELECT COUNT(*)::int AS quantidade
      FROM ${prefixo}movimentacoes_fidelidade WHERE id_fidelidade = 1`);
    assert.equal(preservados.rows[0].quantidade, 2);

    await client.query(`INSERT INTO ${prefixo}unidades (id_unidade) VALUES (1)`);
    await client.query(`INSERT INTO ${prefixo}pedidos
      (id_pedido, id_unidade, canal_pedido, valor_total) VALUES (1, 1, 'WEB', 1)`);
    await client.query(`INSERT INTO ${prefixo}pagamentos
      (id_pagamento, id_pedido, valor_pago, forma_pagamento) VALUES (1, 1, 1, 'PIX')`);
    await client.query(`INSERT INTO ${prefixo}movimentacoes_fidelidade
      (id_fidelidade, id_usuario, id_pagamento, tipo_movimentacao, pontos)
      VALUES (1, 1, 1, 'ACUMULO', 1), (1, 1, 1, 'ESTORNO', 1)`);
  } finally {
    try {
      if (client && iniciada) await client.query('ROLLBACK');
    } finally {
      if (client) client.release();
      await pool.end();
    }
  }
});
