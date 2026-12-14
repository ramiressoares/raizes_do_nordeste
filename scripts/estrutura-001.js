const { createHash } = require('node:crypto');

const hashMigration = 'f7625831bfec4f7beb4b5864c92fdc53baf25a3e7db98e09ae25b8e38909a8a6';
const id = () => ['bigint', true, 'd', null];
const coluna = (tipo, obrigatoria = false, padrao = null) => [tipo, obrigatoria, '', padrao];
const texto = (tamanho, obrigatoria = false, padrao = null) =>
  coluna(`character varying(${tamanho})`, obrigatoria, padrao);
const bigint = (obrigatoria = false) => coluna('bigint', obrigatoria);
const inteiro = (obrigatoria = false, padrao = null) => coluna('integer', obrigatoria, padrao);
const data = (obrigatoria = false, padrao = null) => coluna('timestamp with time zone', obrigatoria, padrao);
const ativo = () => coluna('boolean', true, 'true');
const valor = () => coluna('numeric(10,2)', true);

// Representação revisada da 001, com IDENTITY adotado para unidades e usuários.
const colunas = {
  unidades: {
    id_unidade: id(), nome: texto(255), cnpj: texto(255), telefone: texto(255),
    logradouro: texto(255), numero: texto(255), cidade: texto(255), estado: texto(255),
    cep: texto(255), ativo: ativo()
  },
  usuarios: {
    id_usuario: id(), id_unidade: bigint(), nome: texto(255, true), email: texto(255, true),
    senha_hash: coluna('text', true), perfil: texto(20, true), ativo: ativo(), data_cadastro: data(true, 'now()')
  },
  clientes: {
    id_cliente: id(), nome: texto(120, true), cpf: texto(14), telefone: texto(30),
    email: texto(255), data_cadastro: data(true, 'now()'), ativo: ativo()
  },
  produtos: {
    id_produto: id(), nome: texto(120, true), descricao: coluna('text'),
    preco: valor(), categoria: texto(120), ativo: ativo()
  },
  pedidos: {
    id_pedido: id(), id_cliente: bigint(), id_unidade: bigint(true), data_hora: data(true, 'now()'),
    status: texto(20, true, "'PENDENTE'::character varying"), canal_pedido: texto(10, true),
    valor_total: valor(), observacoes: coluna('text')
  },
  itens_pedido: {
    id_item_pedido: id(), id_pedido: bigint(true), id_produto: bigint(true),
    quantidade: inteiro(true), preco_unitario: valor(), subtotal: valor()
  },
  pagamentos: {
    id_pagamento: id(), id_pedido: bigint(true), valor_pago: valor(),
    forma_pagamento: texto(20, true), status_pagamento: texto(20, true, "'APROVADO'::character varying"),
    transacao_gateway: coluna('text'), data_pagamento: data(true, 'now()')
  },
  estoque: {
    id_estoque: id(), id_unidade: bigint(true), id_produto: bigint(true),
    quantidade_atual: inteiro(true, '0'), quantidade_minima: inteiro(true, '0'), data_atualizacao: data(true, 'now()')
  },
  movimentacoes_estoque: {
    id_movimentacao: id(), id_estoque: bigint(true), tipo_movimentacao: texto(10, true),
    quantidade: inteiro(true), motivo: coluna('text', true), data_movimentacao: data(true, 'now()')
  },
  fidelidade: {
    id_fidelidade: id(), id_cliente: bigint(true), pontos_saldo: inteiro(true, '0'),
    data_atualizacao: data(true, 'now()'), consentimento: coluna('boolean', true, 'false'), data_consentimento: data()
  },
  promocoes: {
    id_promocao: id(), nome_promocao: texto(120, true), descricao: coluna('text'),
    tipo_desconto: texto(20, true), valor_desconto: coluna('numeric(5,2)', true),
    data_inicio: data(true), data_fim: data(true), ativa: ativo()
  },
  promocao_produto: {
    id_promocao_produto: id(), id_promocao: bigint(true), id_produto: bigint(true),
    data_aplicacao: data(true, 'now()'), ativo: ativo()
  }
};

const pk = (campo) => `PRIMARY KEY (${campo})`;
const fk = (campo, tabela, chave, exclusao) =>
  `FOREIGN KEY (${campo}) REFERENCES ${tabela}(${chave}) ON DELETE ${exclusao}`;
const lista = (campo, valores) =>
  `CHECK (${campo}::text = ANY (ARRAY[${valores.map((v) => `'${v}'::character varying`).join(', ')}]::text[]))`;
const constraints = {
  unidades: { unidades_pkey: pk('id_unidade') },
  usuarios: {
    usuarios_pkey: pk('id_usuario'),
    usuarios_id_unidade_fkey: fk('id_unidade', 'unidades', 'id_unidade', 'RESTRICT'),
    usuarios_perfil_check: lista('perfil', ['ADMINISTRADOR', 'GERENTE', 'ATENDENTE', 'COZINHA']),
    usuarios_check: "CHECK (perfil::text = 'ADMINISTRADOR'::text OR id_unidade IS NOT NULL)"
  },
  clientes: { clientes_pkey: pk('id_cliente') },
  produtos: { produtos_pkey: pk('id_produto'), produtos_preco_check: 'CHECK (preco >= 0::numeric)' },
  pedidos: {
    pedidos_pkey: pk('id_pedido'),
    pedidos_id_cliente_fkey: fk('id_cliente', 'clientes', 'id_cliente', 'RESTRICT'),
    pedidos_id_unidade_fkey: fk('id_unidade', 'unidades', 'id_unidade', 'RESTRICT'),
    pedidos_status_check: lista('status', ['PENDENTE', 'CONFIRMADO', 'EM_PREPARACAO', 'PRONTO', 'SAIU_PARA_ENTREGA', 'ENTREGUE', 'CANCELADO']),
    pedidos_canal_pedido_check: lista('canal_pedido', ['APP', 'WEB', 'TOTEM', 'BALCAO']),
    pedidos_valor_total_check: 'CHECK (valor_total >= 0::numeric)'
  },
  itens_pedido: {
    itens_pedido_pkey: pk('id_item_pedido'),
    itens_pedido_id_pedido_fkey: fk('id_pedido', 'pedidos', 'id_pedido', 'CASCADE'),
    itens_pedido_id_produto_fkey: fk('id_produto', 'produtos', 'id_produto', 'RESTRICT'),
    itens_pedido_id_pedido_id_produto_key: 'UNIQUE (id_pedido, id_produto)',
    itens_pedido_quantidade_check: 'CHECK (quantidade > 0)',
    itens_pedido_preco_unitario_check: 'CHECK (preco_unitario >= 0::numeric)',
    itens_pedido_subtotal_check: 'CHECK (subtotal >= 0::numeric)'
  },
  pagamentos: {
    pagamentos_pkey: pk('id_pagamento'),
    pagamentos_id_pedido_fkey: fk('id_pedido', 'pedidos', 'id_pedido', 'RESTRICT'),
    pagamentos_id_pedido_key: 'UNIQUE (id_pedido)',
    pagamentos_valor_pago_check: 'CHECK (valor_pago >= 0::numeric)',
    pagamentos_forma_pagamento_check: lista('forma_pagamento', ['DINHEIRO', 'CARTAO', 'PIX']),
    pagamentos_status_pagamento_check: lista('status_pagamento', ['APROVADO', 'ESTORNADO'])
  },
  estoque: {
    estoque_pkey: pk('id_estoque'),
    estoque_id_unidade_fkey: fk('id_unidade', 'unidades', 'id_unidade', 'RESTRICT'),
    estoque_id_produto_fkey: fk('id_produto', 'produtos', 'id_produto', 'RESTRICT'),
    estoque_id_unidade_id_produto_key: 'UNIQUE (id_unidade, id_produto)',
    estoque_quantidade_atual_check: 'CHECK (quantidade_atual >= 0)',
    estoque_quantidade_minima_check: 'CHECK (quantidade_minima >= 0)'
  },
  movimentacoes_estoque: {
    movimentacoes_estoque_pkey: pk('id_movimentacao'),
    movimentacoes_estoque_id_estoque_fkey: fk('id_estoque', 'estoque', 'id_estoque', 'RESTRICT'),
    movimentacoes_estoque_tipo_movimentacao_check: lista('tipo_movimentacao', ['ENTRADA', 'SAIDA']),
    movimentacoes_estoque_quantidade_check: 'CHECK (quantidade > 0)'
  },
  fidelidade: {
    fidelidade_pkey: pk('id_fidelidade'),
    fidelidade_id_cliente_fkey: fk('id_cliente', 'clientes', 'id_cliente', 'CASCADE'),
    fidelidade_id_cliente_key: 'UNIQUE (id_cliente)',
    fidelidade_pontos_saldo_check: 'CHECK (pontos_saldo >= 0)'
  },
  promocoes: {
    promocoes_pkey: pk('id_promocao'),
    promocoes_tipo_desconto_check: "CHECK (tipo_desconto::text = 'PERCENTUAL'::text)",
    promocoes_valor_desconto_check: 'CHECK (valor_desconto > 0::numeric AND valor_desconto <= 100::numeric)',
    promocoes_check: 'CHECK (data_fim > data_inicio)'
  },
  promocao_produto: {
    promocao_produto_pkey: pk('id_promocao_produto'),
    promocao_produto_id_promocao_fkey: fk('id_promocao', 'promocoes', 'id_promocao', 'CASCADE'),
    promocao_produto_id_produto_fkey: fk('id_produto', 'produtos', 'id_produto', 'RESTRICT')
  }
};

const indicesExtras = {
  usuarios_email_lower_uidx: ['usuarios', true, 'lower((email)::text)'],
  clientes_email_lower_uidx: ['clientes', true, 'lower((email)::text)'],
  pedidos_unidade_idx: ['pedidos', false, 'id_unidade'],
  itens_pedido_pedido_idx: ['itens_pedido', false, 'id_pedido'],
  movimentacoes_estoque_estoque_idx: ['movimentacoes_estoque', false, 'id_estoque']
};

function indice(tabela, nome, unico, campos) {
  return `CREATE ${unico ? 'UNIQUE ' : ''}INDEX ${nome} ON public.${tabela} USING btree (${campos})`;
}

function normalizarSql(sql) {
  if (sql === null) return null;
  return sql.replace(/'(?:''|[^'])*'|"(?:""|[^"])*"|[^'"]+/g, (parte) => {
    if (parte[0] === "'" || parte[0] === '"') return parte;
    return parte.replace(/\s+/g, ' ').replace(/\s*([(),])\s*/g, '$1').replace(/\s*::\s*/g, '::');
  }).trim();
}

function referencia(campo, tabela, chave, exclusao) {
  return {
    schema: 'public', tabela, origem: [campo], destino: [chave],
    atualizacao: 'a', exclusao: exclusao === 'CASCADE' ? 'c' : 'r',
    correspondencia: 's', adiavel: false, inicialmenteAdiada: false
  };
}

function esperado() {
  const resultado = { tabelas: {}, colunas: {}, constraints: {}, indices: {}, sequencias: {}, triggers: {}, triggersInternos: {} };
  for (const [tabela, campos] of Object.entries(colunas)) {
    resultado.tabelas[tabela] = 'r';
    for (const [nome, [tipo, obrigatoria, identidade, padrao]] of Object.entries(campos)) {
      resultado.colunas[`${tabela}.${nome}`] = { tipo, obrigatoria, identidade, padrao: normalizarSql(padrao), gerada: '' };
      if (identidade) resultado.sequencias[`${tabela}.${nome}`] = {
        correta: true, tipo: 'bigint', inicio: '1', incremento: '1', minimo: '1',
        maximo: '9223372036854775807', cache: '1', ciclo: false
      };
    }
  }
  for (const [tabela, itens] of Object.entries(constraints)) {
    for (const [nome, definicao] of Object.entries(itens)) {
      const estrangeira = definicao.match(/^FOREIGN KEY \((\w+)\) REFERENCES (\w+)\((\w+)\) ON DELETE (CASCADE|RESTRICT)$/);
      if (estrangeira) {
        const [, campo, destino, chave, exclusao] = estrangeira;
        resultado.constraints[`${tabela}.${nome}`] = {
          definicao: null, validada: true, aplicada: true, referencia: referencia(campo, destino, chave, exclusao)
        };
        for (const [funcao, relacao, tipo] of [
          ['RI_FKey_check_ins', tabela, 5],
          ['RI_FKey_check_upd', tabela, 17],
          [`RI_FKey_${exclusao === 'CASCADE' ? 'cascade' : 'restrict'}_del`, destino, 9],
          ['RI_FKey_noaction_upd', destino, 17]
        ]) {
          resultado.triggersInternos[`${tabela}.${nome}.${funcao}`] = {
            schema: 'public', relacao, schemaFuncao: 'pg_catalog', tipo,
            habilitado: true, adiavel: false, inicialmenteAdiado: false
          };
        }
      } else {
        resultado.constraints[`${tabela}.${nome}`] = {
          definicao: normalizarSql(definicao), validada: true, aplicada: true
        };
      }
      const campos = definicao.match(/^(?:PRIMARY KEY|UNIQUE) \((.*)\)$/);
      if (campos) resultado.indices[`${tabela}.${nome}`] = {
        definicao: normalizarSql(indice(tabela, nome, true, campos[1])), valido: true, pronto: true
      };
    }
  }
  for (const [nome, [tabela, unico, campos]] of Object.entries(indicesExtras)) {
    resultado.indices[`${tabela}.${nome}`] = {
      definicao: normalizarSql(indice(tabela, nome, unico, campos)), valido: true, pronto: true
    };
  }
  return resultado;
}

function comparar(actual, modelo = esperado()) {
  const diferencas = [];
  for (const grupo of Object.keys(modelo)) {
    for (const chave of new Set([...Object.keys(modelo[grupo]), ...Object.keys(actual[grupo])])) {
      if (!(chave in modelo[grupo])) diferencas.push(`${grupo}.${chave}: inesperado`);
      else if (!(chave in actual[grupo])) diferencas.push(`${grupo}.${chave}: ausente`);
      else if (JSON.stringify(modelo[grupo][chave]) !== JSON.stringify(actual[grupo][chave])) {
        diferencas.push(`${grupo}.${chave}: divergente`);
      }
    }
  }
  return diferencas;
}

async function validarEstrutura001(client, conteudo) {
  if (createHash('sha256').update(conteudo).digest('hex') !== hashMigration) {
    throw new Error('Migration 001 diferente da versão usada na validação estrutural.');
  }
  const tabelas = Object.keys(colunas);
  const actual = { tabelas: {}, colunas: {}, constraints: {}, indices: {}, sequencias: {}, triggers: {}, triggersInternos: {} };
  const existentes = await client.query(
    `SELECT c.relname AS nome, c.relkind AS tipo FROM pg_catalog.pg_class c
     JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'public' AND c.relname = ANY($1::text[])`, [tabelas]
  );
  for (const row of existentes.rows) actual.tabelas[row.nome] = row.tipo;
  const campos = await client.query(
    `SELECT c.relname AS tabela, a.attname AS nome, format_type(a.atttypid, a.atttypmod) AS tipo,
            a.attnotnull AS obrigatoria, a.attidentity AS identidade, a.attgenerated AS gerada,
            pg_get_expr(d.adbin, d.adrelid) AS padrao
     FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
     JOIN pg_catalog.pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
     LEFT JOIN pg_catalog.pg_attrdef d ON d.adrelid = c.oid AND d.adnum = a.attnum
     WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') AND c.relname = ANY($1::text[])`, [tabelas]
  );
  for (const row of campos.rows) {
    actual.colunas[`${row.tabela}.${row.nome}`] = {
      tipo: row.tipo, obrigatoria: row.obrigatoria, identidade: row.identidade,
      padrao: normalizarSql(row.padrao), gerada: row.gerada
    };
  }
  const restricoes = await client.query(
    `SELECT t.relname AS tabela, c.conname AS nome, c.convalidated AS validada,
            COALESCE((to_jsonb(c)->>'conenforced')::boolean, true) AS aplicada,
            c.contype AS tipo, pg_get_constraintdef(c.oid, true) AS definicao,
            nr.nspname AS schema_referenciado, r.relname AS tabela_referenciada,
            ARRAY(SELECT a.attname::text FROM unnest(c.conkey) WITH ORDINALITY AS k(num, ordem)
                  JOIN pg_catalog.pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = k.num
                  ORDER BY k.ordem) AS origem,
            ARRAY(SELECT a.attname::text FROM unnest(c.confkey) WITH ORDINALITY AS k(num, ordem)
                  JOIN pg_catalog.pg_attribute a ON a.attrelid = c.confrelid AND a.attnum = k.num
                  ORDER BY k.ordem) AS destino,
            c.confupdtype AS atualizacao, c.confdeltype AS exclusao, c.confmatchtype AS correspondencia,
            c.condeferrable AS adiavel, c.condeferred AS inicialmente_adiada
     FROM pg_catalog.pg_constraint c JOIN pg_catalog.pg_class t ON t.oid = c.conrelid
     JOIN pg_catalog.pg_namespace n ON n.oid = t.relnamespace
     LEFT JOIN pg_catalog.pg_class r ON r.oid = c.confrelid
     LEFT JOIN pg_catalog.pg_namespace nr ON nr.oid = r.relnamespace
     WHERE n.nspname = 'public' AND t.relname = ANY($1::text[]) AND c.contype IN ('p', 'f', 'u', 'c', 'x')`, [tabelas]
  );
  for (const row of restricoes.rows) {
    const item = {
      definicao: row.tipo === 'f' ? null : normalizarSql(row.definicao),
      validada: row.validada, aplicada: row.aplicada
    };
    if (row.tipo === 'f') item.referencia = {
      schema: row.schema_referenciado, tabela: row.tabela_referenciada, origem: row.origem, destino: row.destino,
      atualizacao: row.atualizacao, exclusao: row.exclusao, correspondencia: row.correspondencia,
      adiavel: row.adiavel, inicialmenteAdiada: row.inicialmente_adiada
    };
    actual.constraints[`${row.tabela}.${row.nome}`] = item;
  }
  const indices = await client.query(
    `SELECT t.relname AS tabela, i.relname AS nome, x.indisvalid AS valido, x.indisready AS pronto,
            pg_get_indexdef(i.oid) AS definicao
     FROM pg_catalog.pg_index x JOIN pg_catalog.pg_class t ON t.oid = x.indrelid
     JOIN pg_catalog.pg_namespace n ON n.oid = t.relnamespace
     JOIN pg_catalog.pg_class i ON i.oid = x.indexrelid
     WHERE n.nspname = 'public' AND t.relname = ANY($1::text[])`, [tabelas]
  );
  for (const row of indices.rows) {
    actual.indices[`${row.tabela}.${row.nome}`] = { definicao: normalizarSql(row.definicao), valido: row.valido, pronto: row.pronto };
  }
  const sequencias = await client.query(
    `SELECT c.relname AS tabela, a.attname AS nome,
            pg_get_serial_sequence(format('%I.%I', n.nspname, c.relname), a.attname)::regclass =
              to_regclass('public.' || c.relname || '_' || a.attname || '_seq') AS correta,
            format_type(s.seqtypid, NULL) AS tipo, s.seqstart::text AS inicio,
            s.seqincrement::text AS incremento, s.seqmin::text AS minimo, s.seqmax::text AS maximo,
            s.seqcache::text AS cache, s.seqcycle AS ciclo
     FROM pg_catalog.pg_attribute a JOIN pg_catalog.pg_class c ON c.oid = a.attrelid
     JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
     LEFT JOIN pg_catalog.pg_sequence s
       ON s.seqrelid = pg_get_serial_sequence(format('%I.%I', n.nspname, c.relname), a.attname)::regclass
     WHERE n.nspname = 'public' AND c.relname = ANY($1::text[]) AND a.attidentity <> ''`, [tabelas]
  );
  for (const row of sequencias.rows) actual.sequencias[`${row.tabela}.${row.nome}`] = {
    correta: row.correta, tipo: row.tipo, inicio: row.inicio, incremento: row.incremento,
    minimo: row.minimo, maximo: row.maximo, cache: row.cache, ciclo: row.ciclo
  };
  const gatilhos = await client.query(
    `SELECT t.relname AS tabela, g.tgname AS nome FROM pg_catalog.pg_trigger g
     JOIN pg_catalog.pg_class t ON t.oid = g.tgrelid
     JOIN pg_catalog.pg_namespace n ON n.oid = t.relnamespace
     WHERE n.nspname = 'public' AND t.relname = ANY($1::text[]) AND NOT g.tgisinternal`, [tabelas]
  );
  for (const row of gatilhos.rows) actual.triggers[`${row.tabela}.${row.nome}`] = true;
  const internos = await client.query(
    `SELECT t.relname AS tabela, c.conname AS nome, p.proname AS funcao,
            nt.nspname AS schema, rt.relname AS relacao, np.nspname AS schema_funcao,
            g.tgtype AS tipo, g.tgenabled AS estado, g.tgdeferrable AS adiavel,
            g.tginitdeferred AS inicialmente_adiado
     FROM pg_catalog.pg_constraint c
     JOIN pg_catalog.pg_class t ON t.oid = c.conrelid
     JOIN pg_catalog.pg_namespace n ON n.oid = t.relnamespace
     JOIN pg_catalog.pg_trigger g ON g.tgconstraint = c.oid AND g.tgisinternal
     JOIN pg_catalog.pg_class rt ON rt.oid = g.tgrelid
     JOIN pg_catalog.pg_namespace nt ON nt.oid = rt.relnamespace
     JOIN pg_catalog.pg_proc p ON p.oid = g.tgfoid
     JOIN pg_catalog.pg_namespace np ON np.oid = p.pronamespace
     WHERE n.nspname = 'public' AND t.relname = ANY($1::text[]) AND c.contype = 'f'`, [tabelas]
  );
  for (const row of internos.rows) {
    const chave = `${row.tabela}.${row.nome}.${row.funcao}`;
    if (chave in actual.triggersInternos) throw new Error(`Trigger interno duplicado: ${chave}`);
    actual.triggersInternos[chave] = {
      schema: row.schema, relacao: row.relacao, schemaFuncao: row.schema_funcao, tipo: row.tipo,
      habilitado: row.estado === 'O' || row.estado === 'A',
      adiavel: row.adiavel, inicialmenteAdiado: row.inicialmente_adiado
    };
  }
  const diferencas = comparar(actual);
  if (diferencas.length) throw new Error(`Estrutura divergente da linha de base: ${diferencas.join('; ')}`);
}

module.exports = { validarEstrutura001, comparar, esperado, hashMigration, tabelasIniciais: Object.keys(colunas) };
