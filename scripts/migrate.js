const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { closePool, getPool } = require('../src/config/db');
const { validarEstrutura001, tabelasIniciais } = require('./estrutura-001');

const inicial = '001_initial.sql';
const bancoLinhaBase = 'raizes_do_nordeste_teste';

function argumentos(args) {
  if (args.length === 0) return null;
  const [acao, hash, evidencia, confirmacao] = args;
  if (args.length !== 4 || acao !== '--adotar-linha-base-001'
      || !/^--sha256=[a-fA-F0-9]{64}$/.test(hash)
      || !/^--evidencia=[a-zA-Z0-9._:/-]{1,200}$/.test(evidencia)
      || confirmacao !== '--confirmar-reconciliacao-001') {
    throw new Error('Argumentos inválidos para adoção da linha de base; consulte docs/STATUS_PROJETO.md.');
  }
  return { hash: hash.slice('--sha256='.length).toLowerCase(), evidencia: evidencia.slice('--evidencia='.length) };
}

async function hashInicial(directory) {
  const conteudo = await fs.readFile(path.join(directory, inicial));
  return createHash('sha256').update(conteudo).digest('hex');
}

async function verificarHistoricoVisivel(client) {
  const { rows } = await client.query(
    `SELECT to_regclass('public.migrations') IS NOT NULL AS publico,
            to_regclass('migrations') IS NOT NULL AS visivel,
            to_regclass('migrations') = to_regclass('public.migrations') AS mesmo`
  );
  if (rows[0].visivel && !rows[0].mesmo) {
    throw new Error('A tabela migrations visível não é public.migrations; revise o search_path.');
  }
  return rows[0].publico;
}

async function obterLinhaBase(client) {
  const existe = await client.query("SELECT to_regclass('public.migrations_linha_base') IS NOT NULL AS existe");
  if (!existe.rows[0].existe) return null;
  const resultado = await client.query('SELECT nome, sha256, banco FROM public.migrations_linha_base');
  if (resultado.rows.length !== 1 || resultado.rows[0].nome !== inicial) {
    throw new Error('Registro de linha de base inválido; interrompa e investigue.');
  }
  return resultado.rows[0];
}

async function adotarLinhaBase(client, directory, opcoes) {
  const conteudo = await fs.readFile(path.join(directory, inicial));
  if (createHash('sha256').update(conteudo).digest('hex') !== opcoes.hash) {
    throw new Error('O SHA-256 informado não corresponde à migration 001.');
  }
  if (await obterLinhaBase(client)) throw new Error('Já existe uma linha de base; confira o registro antes de continuar.');
  if (await verificarHistoricoVisivel(client)) {
    const registros = await client.query('SELECT EXISTS (SELECT 1 FROM public.migrations) AS existe');
    if (registros.rows[0].existe) throw new Error('O histórico de migrations não está vazio; reconcilie-o manualmente.');
  }
  await validarEstrutura001(client, conteudo);
  await client.query(
    `CREATE TABLE public.migrations_linha_base (
       nome TEXT PRIMARY KEY CHECK (nome = '001_initial.sql'),
       sha256 TEXT NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
       banco TEXT NOT NULL CHECK (banco = 'raizes_do_nordeste_teste'),
       evidencia TEXT NOT NULL,
       adotada_por TEXT NOT NULL DEFAULT CURRENT_USER,
       adotada_em TIMESTAMPTZ NOT NULL DEFAULT NOW()
     )`
  );
  await client.query(
    'INSERT INTO public.migrations_linha_base (nome, sha256, banco, evidencia) VALUES ($1, $2, $3, $4)',
    [inicial, opcoes.hash, bancoLinhaBase, opcoes.evidencia]
  );
}

async function transaction(callback) {
  const client = await getPool().connect();
  let iniciada = false;
  let erroAoLiberar;
  try {
    await client.query('BEGIN');
    iniciada = true;
    const result = await callback(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    if (iniciada) {
      try {
        await client.query('ROLLBACK');
      } catch (erroRollback) {
        erroAoLiberar = erroRollback;
        console.error('Falha ao reverter migrations:', erroRollback.message);
      }
    } else {
      erroAoLiberar = error;
    }
    throw error;
  } finally {
    client.release(erroAoLiberar);
  }
}

async function main() {
  const opcoes = argumentos(process.argv.slice(2));
  const directory = path.join(__dirname, '..', 'migrations');
  const files = (await fs.readdir(directory)).filter((file) => /^\d+.*\.sql$/.test(file)).sort();
  if (opcoes && !files.includes(inicial)) throw new Error('Migration 001 não encontrada.');
  const aplicadas = await transaction(async (client) => {
    const novas = [];
    const banco = await client.query('SELECT current_database() AS nome');
    if (banco.rows[0].nome !== bancoLinhaBase) throw new Error('Banco incompatível com o executor de migrations.');
    await client.query("SELECT pg_advisory_xact_lock(hashtext('raizes_migrations'))");
    if (opcoes) {
      await adotarLinhaBase(client, directory, opcoes);
      return novas;
    }
    await verificarHistoricoVisivel(client);
    const linhaBase = await obterLinhaBase(client);
    if (linhaBase) {
      if (linhaBase.banco !== bancoLinhaBase
          || !files.includes(inicial) || await hashInicial(directory) !== linhaBase.sha256) {
        throw new Error('Linha de base incompatível com o banco ou com a migration 001 atual.');
      }
    }
    await client.query('CREATE TABLE IF NOT EXISTS public.migrations (nome TEXT PRIMARY KEY, executada_em TIMESTAMPTZ NOT NULL DEFAULT NOW())');
    for (const file of files) {
      const applied = await client.query('SELECT 1 FROM public.migrations WHERE nome = $1', [file]);
      if (file === inicial && linhaBase) {
        if (applied.rowCount) throw new Error('A migration 001 está registrada como executada e como linha de base.');
        continue;
      }
      if (applied.rowCount) continue;
      if (file === inicial) {
        const existentes = await client.query(
          `SELECT EXISTS (
             SELECT 1 FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
             WHERE n.nspname = 'public' AND c.relname = ANY($1::text[])
           ) AS existe`, [tabelasIniciais]
        );
        if (existentes.rows[0].existe) {
          throw new Error('A migration 001 não pode ser executada sobre tabelas existentes; reconcilie a linha de base.');
        }
      }
      await client.query(await fs.readFile(path.join(directory, file), 'utf8'));
      await client.query('INSERT INTO public.migrations (nome) VALUES ($1)', [file]);
      novas.push(file);
    }
    return novas;
  });
  if (opcoes) {
    console.log('Linha de base 001 adotada; nenhuma migration foi executada.');
    return;
  }
  for (const file of aplicadas) console.log(`Migration aplicada: ${file}`);
  console.log('Banco de dados atualizado.');
}

main().catch((error) => {
  console.error('Falha ao executar migrations:', error.message);
  process.exitCode = 1;
}).finally(() => closePool().catch((error) => {
  console.error('Falha ao encerrar conexão:', error.message);
  process.exitCode = 1;
}));
