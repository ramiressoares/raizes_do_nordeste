const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createHash } = require('node:crypto');
const { esperado, validarEstrutura001 } = require('../scripts/estrutura-001');

const raiz = path.join(__dirname, '..');
const codigoDb = fs.readFileSync(path.join(raiz, 'src', 'config', 'db.js'), 'utf8');
const codigoMigrate = fs.readFileSync(path.join(raiz, 'scripts', 'migrate.js'), 'utf8');

async function executar(falha, opcoes = {}) {
  const eventos = [];
  const registros = new Set(opcoes.registros || ['001.sql']);
  let pendentes = [];
  let linhaBase = opcoes.linhaBase || null;
  let linhaBasePendente = null;
  let confirmarEncerramento;
  const encerrado = new Promise((resolve) => { confirmarEncerramento = resolve; });
  const processo = { exitCode: 0, argv: ['node', 'migrate.js', ...(opcoes.args || [])] };
  const consoleSimulado = {
    log: (...args) => eventos.push(['log', ...args]),
    error: (...args) => eventos.push(['error', ...args])
  };
  const client = {
    async query(sql, values = []) {
      eventos.push(['query', sql, values]);
      if (sql === 'BEGIN') {
        if (falha === 'begin') throw new Error('falha no início');
        pendentes = [];
      }
      if (sql.includes("to_regclass('public.migrations') IS NOT NULL")) {
        return { rows: [{
          publico: Boolean(opcoes.historicoExiste),
          visivel: Boolean(opcoes.historicoExiste || opcoes.outroHistorico),
          mesmo: opcoes.outroHistorico ? false : Boolean(opcoes.historicoExiste)
        }] };
      }
      if (sql === 'SELECT EXISTS (SELECT 1 FROM public.migrations) AS existe') {
        return { rows: [{ existe: registros.size > 0 }] };
      }
      if (sql.includes('SELECT EXISTS (') && sql.includes('FROM pg_catalog.pg_class')) {
        return { rows: [{ existe: Boolean(opcoes.esquemaInicialExistente) }] };
      }
      if (sql.includes("to_regclass('public.migrations_linha_base')")) return { rows: [{ existe: Boolean(linhaBase) }] };
      if (sql === 'SELECT nome, sha256, banco FROM public.migrations_linha_base') return { rows: [linhaBase] };
      if (sql === 'SELECT current_database() AS nome') return { rows: [{ nome: opcoes.banco || 'raizes_do_nordeste_teste' }] };
      if (sql.startsWith('SELECT 1 FROM public.migrations')) return { rowCount: registros.has(values[0]) ? 1 : 0 };
      if (sql === 'SQL 003.sql' && ['migration', 'rollback'].includes(falha)) throw new Error('falha na migration');
      if (sql.startsWith('INSERT INTO public.migrations_linha_base')) {
        linhaBasePendente = { nome: values[0], sha256: values[1], banco: values[2], evidencia: values[3] };
      } else if (sql.startsWith('INSERT INTO public.migrations')) pendentes.push(values[0]);
      if (sql === 'COMMIT') {
        if (falha === 'commit') throw new Error('falha no commit');
        for (const arquivo of pendentes) registros.add(arquivo);
        pendentes = [];
        if (linhaBasePendente) linhaBase = linhaBasePendente;
        if (falha === 'commit-incerto') throw new Error('conexão perdida no commit');
      }
      if (sql === 'ROLLBACK') {
        if (falha === 'rollback') throw new Error('falha no rollback');
        pendentes = [];
      }
      return { rows: [] };
    },
    release(error) { eventos.push(['release', error]); }
  };
  class PoolSimulado {
    on() {}
    async connect() { return client; }
    async end() { eventos.push(['end']); confirmarEncerramento(); }
  }
  const moduloDb = { exports: {} };
  vm.runInNewContext(codigoDb, {
    module: moduloDb,
    require(nome) {
      if (nome === 'pg') return { Pool: PoolSimulado };
      if (nome === './env') return { loadEnv: () => ({ DATABASE_URL: 'simulada' }) };
      throw new Error(`Dependência inesperada: ${nome}`);
    },
    console: consoleSimulado
  });
  const arquivos = {
    async readdir() { return opcoes.arquivos || ['003.sql', '001.sql', '002.sql']; },
    async readFile(arquivo) {
      if (opcoes.validacaoReal && path.basename(arquivo) === '001_initial.sql') return migrationReal;
      return `SQL ${path.basename(arquivo)}`;
    }
  };
  vm.runInNewContext(codigoMigrate, {
    __dirname: path.join(raiz, 'scripts'),
    require(nome) {
      if (nome === 'node:fs/promises') return arquivos;
      if (nome === 'node:path') return path;
      if (nome === 'node:crypto') return require('node:crypto');
      if (nome === '../src/config/db') return moduloDb.exports;
      if (nome === './estrutura-001') return {
        tabelasIniciais: ['clientes', 'unidades'],
        async validarEstrutura001(_client, conteudo) {
          eventos.push(['validacao', 'estrutura']);
          if (opcoes.validacaoReal) return validarEstrutura001(clienteEstrutura(opcoes.alterarEstrutura), conteudo);
          if (opcoes.tabelasAusentes || opcoes.identidadeInvalida) throw new Error('Estrutura divergente');
        }
      };
      throw new Error(`Dependência inesperada: ${nome}`);
    },
    console: consoleSimulado,
    process: processo
  });
  await encerrado;
  return { eventos, registros, processo, linhaBase };
}

test('migrations são informadas somente após commit confirmado', async () => {
  const { eventos, registros, processo } = await executar();
  const commit = eventos.findIndex(([tipo, sql]) => tipo === 'query' && sql === 'COMMIT');
  const logs = eventos.filter(([tipo]) => tipo === 'log');
  assert.deepEqual(logs, [
    ['log', 'Migration aplicada: 002.sql'],
    ['log', 'Migration aplicada: 003.sql'],
    ['log', 'Banco de dados atualizado.']
  ]);
  assert.ok(eventos.findIndex(([tipo]) => tipo === 'log') > commit);
  assert.deepEqual([...registros], ['001.sql', '002.sql', '003.sql']);
  assert.equal(processo.exitCode, 0);
  assert.ok(eventos.some(([tipo]) => tipo === 'release'));
  assert.ok(eventos.some(([tipo]) => tipo === 'end'));
});

for (const falha of ['begin', 'migration', 'commit', 'commit-incerto', 'rollback']) {
  test(`falha de ${falha} não informa sucesso e libera a conexão`, async () => {
    const { eventos, registros, processo } = await executar(falha);
    assert.equal(eventos.filter(([tipo]) => tipo === 'log').length, 0);
    assert.equal(eventos.some(([tipo, sql]) => tipo === 'query' && sql === 'ROLLBACK'), falha !== 'begin');
    assert.ok(eventos.some(([tipo]) => tipo === 'release'));
    assert.ok(eventos.some(([tipo]) => tipo === 'end'));
    assert.ok(eventos.some(([tipo]) => tipo === 'error'));
    assert.equal(processo.exitCode, 1);
    const erroLiberacao = eventos.find(([tipo]) => tipo === 'release')[1];
    assert.equal(Boolean(erroLiberacao), ['begin', 'rollback'].includes(falha));
    if (falha === 'rollback') {
      assert.ok(eventos.some(([tipo, mensagem]) => tipo === 'error' && mensagem === 'Falha ao reverter migrations:'));
      assert.ok(eventos.some(([tipo, mensagem, detalhe]) =>
        tipo === 'error' && mensagem === 'Falha ao executar migrations:' && detalhe === 'falha na migration'));
    }
    assert.deepEqual([...registros], falha === 'commit-incerto'
      ? ['001.sql', '002.sql', '003.sql']
      : ['001.sql']);
  });
}

const arquivosLinhaBase = [
  '006_pedidos_estoque.sql', '005_fidelidade_integridade_historico.sql', '003_fidelidade_movimentacoes.sql',
  '001_initial.sql', '004_fidelidade_protecao_idempotencia.sql', '002_promocoes_pedidos.sql'
];
const hash = createHash('sha256').update('SQL 001_initial.sql').digest('hex');
const argsLinhaBase = [
  '--adotar-linha-base-001', `--sha256=${hash}`, '--evidencia=revisao-001',
  '--confirmar-reconciliacao-001'
];

test('adoção registra evidência e hash sem executar ou registrar migrations', async () => {
  const resultado = await executar(null, { args: argsLinhaBase, arquivos: arquivosLinhaBase, registros: [] });
  assert.equal(resultado.processo.exitCode, 0);
  assert.equal(resultado.linhaBase.sha256, hash);
  assert.equal(resultado.linhaBase.evidencia, 'revisao-001');
  assert.equal(resultado.registros.size, 0);
  assert.equal(resultado.eventos.some(([tipo, sql]) => tipo === 'query' && sql.startsWith('SQL ')), false);
  const validacao = resultado.eventos.findIndex(([tipo]) => tipo === 'validacao');
  const registro = resultado.eventos.findIndex(([tipo, sql]) =>
    tipo === 'query' && sql.startsWith('INSERT INTO public.migrations_linha_base'));
  assert.ok(validacao >= 0 && validacao < registro);
  assert.ok(resultado.eventos.some(([tipo, mensagem]) =>
    tipo === 'log' && mensagem === 'Linha de base 001 adotada; nenhuma migration foi executada.'));
});

for (const [nome, opcoes] of [
  ['banco diferente', { banco: 'outro_banco' }],
  ['tabela ausente', { tabelasAusentes: true }],
  ['IDENTITY divergente', { identidadeInvalida: true }],
  ['histórico não vazio', { historicoExiste: true, registros: ['001_initial.sql'] }],
  ['histórico em outro schema', { outroHistorico: true }],
  ['linha de base existente', { linhaBase: { nome: '001_initial.sql', sha256: hash, banco: 'raizes_do_nordeste_teste' } }],
  ['hash diferente', { args: [
    '--adotar-linha-base-001', `--sha256=${'0'.repeat(64)}`, '--evidencia=revisao-001',
    '--confirmar-reconciliacao-001'
  ] }]
]) {
  test(`adoção rejeita ${nome} sem registrar linha de base`, async () => {
    const resultado = await executar(null, {
      args: argsLinhaBase, arquivos: arquivosLinhaBase, registros: [], ...opcoes
    });
    assert.equal(resultado.processo.exitCode, 1);
    assert.equal(resultado.linhaBase, opcoes.linhaBase || null);
    assert.equal(resultado.eventos.some(([tipo, sql]) =>
      tipo === 'query' && sql.startsWith('INSERT INTO public.migrations_linha_base')), false);
    assert.ok(resultado.eventos.some(([tipo, sql]) => tipo === 'query' && sql === 'ROLLBACK'));
  });
}

test('executor reconhece linha de base e aplica 002 a 006 em ordem', async () => {
  const resultado = await executar(null, {
    arquivos: arquivosLinhaBase, registros: [],
    linhaBase: { nome: '001_initial.sql', sha256: hash, banco: 'raizes_do_nordeste_teste' }
  });
  assert.equal(resultado.processo.exitCode, 0);
  assert.deepEqual([...resultado.registros], arquivosLinhaBase.slice().sort().slice(1));
  assert.equal(resultado.eventos.some(([tipo, sql]) => tipo === 'query' && sql === 'SQL 001_initial.sql'), false);
});

test('executor não repete migrations já registradas após adoção', async () => {
  const resultado = await executar(null, {
    arquivos: arquivosLinhaBase, registros: arquivosLinhaBase.slice().sort().slice(1),
    linhaBase: { nome: '001_initial.sql', sha256: hash, banco: 'raizes_do_nordeste_teste' }
  });
  assert.equal(resultado.processo.exitCode, 0);
  assert.equal(resultado.eventos.some(([tipo, sql]) => tipo === 'query' && sql.startsWith('SQL ')), false);
  assert.equal(resultado.eventos.some(([tipo, sql]) =>
    tipo === 'query' && sql.startsWith('INSERT INTO public.migrations')), false);
});

test('executor interrompe se a 001 da linha de base foi alterada', async () => {
  const resultado = await executar(null, {
    arquivos: arquivosLinhaBase, registros: [],
    linhaBase: { nome: '001_initial.sql', sha256: '0'.repeat(64), banco: 'raizes_do_nordeste_teste' }
  });
  assert.equal(resultado.processo.exitCode, 1);
  assert.equal(resultado.registros.size, 0);
  assert.equal(resultado.eventos.some(([tipo, sql]) => tipo === 'query' && sql.startsWith('SQL ')), false);
});

test('executor interrompe se a 001 consta como executada e como linha de base', async () => {
  const resultado = await executar(null, {
    arquivos: arquivosLinhaBase, registros: ['001_initial.sql'],
    linhaBase: { nome: '001_initial.sql', sha256: hash, banco: 'raizes_do_nordeste_teste' }
  });
  assert.equal(resultado.processo.exitCode, 1);
  assert.equal(resultado.eventos.some(([tipo, sql]) => tipo === 'query' && sql.startsWith('SQL ')), false);
});

test('executor normal interrompe antes do bloqueio e das migrations em outro banco', async () => {
  const resultado = await executar(null, { banco: 'outro_banco' });
  assert.equal(resultado.processo.exitCode, 1);
  assert.equal(resultado.eventos.some(([tipo, sql]) =>
    tipo === 'query' && (sql.includes('pg_advisory_xact_lock') || sql.startsWith('SQL '))), false);
});

test('executor não tenta a 001 quando há tabelas existentes sem linha de base', async () => {
  const resultado = await executar(null, {
    arquivos: arquivosLinhaBase, registros: [], esquemaInicialExistente: true
  });
  assert.equal(resultado.processo.exitCode, 1);
  assert.equal(resultado.eventos.some(([tipo, sql]) => tipo === 'query' && sql.startsWith('SQL ')), false);
  assert.ok(resultado.eventos.some(([tipo, sql]) => tipo === 'query' && sql === 'ROLLBACK'));
});

function clienteEstrutura(alterar = () => {}) {
  const dados = structuredClone(esperado());
  dados.constraints['fidelidade.fidelidade_id_cliente_fkey'] = {
    definicao: null, validada: true, aplicada: true,
    referencia: {
      schema: 'public', tabela: 'clientes', origem: ['id_cliente'], destino: ['id_cliente'],
      atualizacao: 'a', exclusao: 'c', correspondencia: 's', adiavel: false, inicialmenteAdiada: false
    }
  };
  dados.sequencias['usuarios.id_usuario'] = {
    correta: true, tipo: 'bigint', inicio: '1', incremento: '1', minimo: '1',
    maximo: '9223372036854775807', cache: '1', ciclo: false
  };
  const prefixo = 'fidelidade.fidelidade_id_cliente_fkey';
  for (const [funcao, relacao, tipo] of [
    ['RI_FKey_check_ins', 'fidelidade', 5], ['RI_FKey_check_upd', 'fidelidade', 17],
    ['RI_FKey_cascade_del', 'clientes', 9], ['RI_FKey_noaction_upd', 'clientes', 17]
  ]) {
    dados.triggersInternos[`${prefixo}.${funcao}`] = {
      schema: 'public', relacao, schemaFuncao: 'pg_catalog', tipo,
      habilitado: true, adiavel: false, inicialmenteAdiado: false
    };
  }
  alterar(dados);
  const linhas = (grupo) => Object.entries(dados[grupo]).map(([chave, propriedades]) => {
    const [tabela, nome] = chave.split('.');
    return { tabela, nome, ...propriedades };
  });
  return {
    async query(sql) {
      if (sql.includes('SELECT c.relname AS nome, c.relkind AS tipo')) {
        return { rows: Object.entries(dados.tabelas).map(([nome, tipo]) => ({ nome, tipo })) };
      }
      if (sql.includes('a.attnotnull AS obrigatoria')) return { rows: linhas('colunas') };
      if (sql.includes('JOIN pg_catalog.pg_trigger g ON g.tgconstraint')) {
        return { rows: Object.entries(dados.triggersInternos).map(([chave, item]) => {
          const [tabela, nome, funcao] = chave.split('.');
          return {
            tabela, nome, funcao, schema: item.schema, relacao: item.relacao, schema_funcao: item.schemaFuncao,
            tipo: item.tipo, estado: typeof item.habilitado === 'string' ? item.habilitado : item.habilitado ? 'O' : 'D',
            adiavel: item.adiavel, inicialmente_adiado: item.inicialmenteAdiado
          };
        }) };
      }
      if (sql.includes('FROM pg_catalog.pg_constraint')) {
        return { rows: linhas('constraints').map((item) => {
          if (!item.referencia) return { ...item, tipo: 'c' };
          const r = item.referencia;
          return {
            ...item, tipo: 'f', schema_referenciado: r.schema, tabela_referenciada: r.tabela,
            origem: r.origem, destino: r.destino, atualizacao: r.atualizacao, exclusao: r.exclusao,
            correspondencia: r.correspondencia, adiavel: r.adiavel, inicialmente_adiada: r.inicialmenteAdiada
          };
        }) };
      }
      if (sql.includes('FROM pg_catalog.pg_index')) return { rows: linhas('indices') };
      if (sql.includes('pg_get_serial_sequence')) {
        return { rows: Object.entries(dados.sequencias).map(([chave, propriedades]) => {
          const [tabela, nome] = chave.split('.');
          return { tabela, nome, ...propriedades };
        }) };
      }
      if (sql.includes('FROM pg_catalog.pg_trigger')) return { rows: linhas('triggers') };
      throw new Error('Consulta estrutural inesperada');
    }
  };
}

const migrationReal = fs.readFileSync(path.join(raiz, 'migrations', '001_initial.sql'));

test('validador aceita a estrutura esperada, incluindo os dois IDs IDENTITY', async () => {
  await validarEstrutura001(clienteEstrutura(), migrationReal);
});

for (const [nome, alterar] of [
  ['tabela ausente', (s) => { delete s.tabelas.clientes; }],
  ['tipo de tabela', (s) => { s.tabelas.clientes = 'v'; }],
  ['coluna ausente', (s) => { delete s.colunas['clientes.nome']; }],
  ['coluna inesperada', (s) => { s.colunas['clientes.extra'] = s.colunas['clientes.nome']; }],
  ['tipo', (s) => { s.colunas['clientes.nome'].tipo = 'text'; }],
  ['nulidade', (s) => { s.colunas['clientes.nome'].obrigatoria = false; }],
  ['default', (s) => { s.colunas['fidelidade.consentimento'].padrao = 'true'; }],
  ['IDENTITY', (s) => { s.colunas['unidades.id_unidade'].identidade = ''; }],
  ['sequência', (s) => { s.sequencias['usuarios.id_usuario'].correta = false; }],
  ['chave estrangeira', (s) => { s.constraints['fidelidade.fidelidade_id_cliente_fkey'].referencia.adiavel = true; }],
  ['constraint não validada', (s) => { s.constraints['fidelidade.fidelidade_pontos_saldo_check'].validada = false; }],
  ['constraint não aplicada', (s) => { s.constraints['fidelidade.fidelidade_pontos_saldo_check'].aplicada = false; }],
  ['índice ausente', (s) => { delete s.indices['usuarios.usuarios_email_lower_uidx']; }],
  ['índice alterado', (s) => { s.indices['usuarios.usuarios_email_lower_uidx'].definicao += ' WHERE email IS NOT NULL'; }],
  ['índice inválido', (s) => { s.indices['usuarios.usuarios_email_lower_uidx'].valido = false; }],
  ['gatilho adicional', (s) => { s.triggers['clientes.gatilho'] = true; }]
]) {
  test(`validador rejeita divergência de ${nome}`, async () => {
    await assert.rejects(validarEstrutura001(clienteEstrutura(alterar), migrationReal), /Estrutura divergente/);
  });
}

test('validador rejeita migration alterada antes de consultar estrutura', async () => {
  await assert.rejects(validarEstrutura001(clienteEstrutura(), 'outra migration'), /Migration 001 diferente/);
});

const fkFidelidade = 'fidelidade.fidelidade_id_cliente_fkey';
const seqUsuario = 'usuarios.id_usuario';
const gatilhoFidelidade = `${fkFidelidade}.RI_FKey_cascade_del`;

for (const [nome, alterar] of [
  ['schema da tabela referenciada', (s) => { s.constraints[fkFidelidade].referencia.schema = 'outro'; }],
  ['tabela referenciada', (s) => { s.constraints[fkFidelidade].referencia.tabela = 'usuarios'; }],
  ['coluna de origem', (s) => { s.constraints[fkFidelidade].referencia.origem = ['id_fidelidade']; }],
  ['coluna referenciada', (s) => { s.constraints[fkFidelidade].referencia.destino = ['nome']; }],
  ['ação de exclusão', (s) => { s.constraints[fkFidelidade].referencia.exclusao = 'r'; }],
  ['ação de atualização', (s) => { s.constraints[fkFidelidade].referencia.atualizacao = 'c'; }],
  ['tipo MATCH', (s) => { s.constraints[fkFidelidade].referencia.correspondencia = 'f'; }],
  ['incremento da sequência', (s) => { s.sequencias[seqUsuario].incremento = '2'; }],
  ['limite mínimo da sequência', (s) => { s.sequencias[seqUsuario].minimo = '0'; }],
  ['limite máximo da sequência', (s) => { s.sequencias[seqUsuario].maximo = '100'; }],
  ['ciclo da sequência', (s) => { s.sequencias[seqUsuario].ciclo = true; }],
  ['tipo da sequência', (s) => { s.sequencias[seqUsuario].tipo = 'integer'; }],
  ['início da sequência', (s) => { s.sequencias[seqUsuario].inicio = '2'; }],
  ['cache da sequência', (s) => { s.sequencias[seqUsuario].cache = '2'; }],
  ['trigger interno desabilitado', (s) => { s.triggersInternos[gatilhoFidelidade].habilitado = false; }],
  ['trigger interno somente em réplica', (s) => { s.triggersInternos[gatilhoFidelidade].habilitado = 'R'; }],
  ['trigger interno ausente', (s) => { delete s.triggersInternos[gatilhoFidelidade]; }],
  ['tabela do trigger interno', (s) => { s.triggersInternos[gatilhoFidelidade].relacao = 'usuarios'; }],
  ['schema da função do trigger interno', (s) => { s.triggersInternos[gatilhoFidelidade].schemaFuncao = 'outro'; }],
  ['evento do trigger interno', (s) => { s.triggersInternos[gatilhoFidelidade].tipo = 17; }]
]) {
  test(`catálogo independente rejeita ${nome}`, async () => {
    await assert.rejects(validarEstrutura001(clienteEstrutura(alterar), migrationReal), /Estrutura divergente/);
  });
}

test('aceita trigger interno habilitado em todos os modos', async () => {
  await validarEstrutura001(clienteEstrutura((s) => {
    s.triggersInternos[gatilhoFidelidade].habilitado = 'A';
  }), migrationReal);
});

test('normaliza espaços de definições sem alterar literais', async () => {
  await validarEstrutura001(clienteEstrutura((s) => {
    s.constraints['produtos.produtos_preco_check'].definicao = 'CHECK   ( preco >= 0 :: numeric )';
    s.indices['pedidos.pedidos_unidade_idx'].definicao =
      'CREATE INDEX pedidos_unidade_idx ON public.pedidos USING btree ( id_unidade )';
  }), migrationReal);
  await assert.rejects(validarEstrutura001(clienteEstrutura((s) => {
    s.colunas['pedidos.status'].padrao = "'PENDENTE '::character varying";
  }), migrationReal), /Estrutura divergente/);
});

for (const [nome, alterarEstrutura] of [
  ['chave estrangeira', (s) => { s.constraints[fkFidelidade].referencia.schema = 'outro'; }],
  ['sequência', (s) => { s.sequencias[seqUsuario].incremento = '2'; }],
  ['trigger interno', (s) => { s.triggersInternos[gatilhoFidelidade].habilitado = false; }]
]) {
  test(`divergência de ${nome} impede registro da linha de base`, async () => {
    const hashReal = createHash('sha256').update(migrationReal).digest('hex');
    const resultado = await executar(null, {
      args: ['--adotar-linha-base-001', `--sha256=${hashReal}`, '--evidencia=revisao-001', '--confirmar-reconciliacao-001'],
      arquivos: arquivosLinhaBase, registros: [], validacaoReal: true, alterarEstrutura
    });
    assert.equal(resultado.processo.exitCode, 1);
    assert.equal(resultado.linhaBase, null);
    assert.equal(resultado.eventos.some(([tipo, sql]) =>
      tipo === 'query' && sql.startsWith('CREATE TABLE public.migrations_linha_base')), false);
    assert.equal(resultado.eventos.some(([tipo, sql]) =>
      tipo === 'query' && sql.startsWith('INSERT INTO public.migrations_linha_base')), false);
    assert.ok(resultado.eventos.some(([tipo, sql]) => tipo === 'query' && sql === 'ROLLBACK'));
  });
}

test('após adoção validada, execução posterior pula a 001', async () => {
  const hashReal = createHash('sha256').update(migrationReal).digest('hex');
  const adocao = await executar(null, {
    args: ['--adotar-linha-base-001', `--sha256=${hashReal}`, '--evidencia=revisao-001', '--confirmar-reconciliacao-001'],
    arquivos: arquivosLinhaBase, registros: [], validacaoReal: true
  });
  assert.equal(adocao.processo.exitCode, 0);
  const execucao = await executar(null, {
    arquivos: arquivosLinhaBase, registros: [], validacaoReal: true, linhaBase: adocao.linhaBase
  });
  assert.equal(execucao.processo.exitCode, 0);
  assert.equal(execucao.eventos.some(([tipo, sql]) => tipo === 'query' && Buffer.isBuffer(sql)), false);
  assert.deepEqual([...execucao.registros], arquivosLinhaBase.slice().sort().slice(1));
});
