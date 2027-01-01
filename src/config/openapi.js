const ref = (name) => ({ $ref: `#/components/schemas/${name}` });

const bigintPattern = `^(?:${[
  '[1-9][0-9]{0,17}',
  '[1-8][0-9]{18}',
  '9[01][0-9]{17}',
  '92[01][0-9]{16}',
  '922[0-2][0-9]{15}',
  '9223[0-2][0-9]{14}',
  '92233[0-6][0-9]{13}',
  '922337[01][0-9]{12}',
  '92233720[0-2][0-9]{10}',
  '922337203[0-5][0-9]{9}',
  '9223372036[0-7][0-9]{8}',
  '92233720368[0-4][0-9]{7}',
  '922337203685[0-3][0-9]{6}',
  '9223372036854[0-6][0-9]{5}',
  '92233720368547[0-6][0-9]{4}',
  '922337203685477[0-4][0-9]{3}',
  '9223372036854775[0-7][0-9]{2}',
  '922337203685477580[0-7]'
].join('|')})$`;

const bigintInput = {
  description: 'ID positivo; string decimal até 9223372036854775807 ou inteiro seguro.',
  oneOf: [
    { type: 'string', pattern: bigintPattern, maxLength: 19, example: '1' },
    { type: 'integer', minimum: 1, maximum: 9007199254740991, example: 1 }
  ]
};
const nullableBigintInput = {
  description: 'Nulo ou um ID positivo aceito pela API.',
  anyOf: [
    { type: 'string', pattern: bigintPattern, maxLength: 19, nullable: true, example: '1' },
    { type: 'integer', minimum: 1, maximum: 9007199254740991, nullable: true, example: 1 }
  ]
};
const bigintPath = {
  name: 'id',
  in: 'path',
  required: true,
  description: 'ID decimal positivo; máximo 9223372036854775807.',
  schema: { type: 'string', pattern: bigintPattern, maxLength: 19, example: '1' }
};
const idProdutoPath = {
  ...bigintPath,
  description: 'ID inteiro positivo de produto, até 2147483647.',
  schema: { type: 'integer', minimum: 1, maximum: 2147483647, example: 1 }
};
const pagina = [
  { name: 'pagina', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 100000, default: 1 } },
  { name: 'limite', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 100, default: 50 } }
];
const chaveResgate = {
  name: 'Idempotency-Key',
  in: 'header',
  required: true,
  description: 'Chave não vazia após trim, com até 128 caracteres. Reutilize-a somente para repetir o mesmo resgate.',
  schema: { type: 'string', minLength: 1, maxLength: 128, pattern: '\\S', example: 'resgate-exemplo-1' }
};
const moneyInput = {
  type: 'number',
  minimum: 0,
  maximum: 99999999.99,
  multipleOf: 0.01,
  example: 12.5
};
const moneyOutput = {
  description: 'Valor NUMERIC serializado pelo driver PostgreSQL como decimal em string.',
  type: 'string',
  pattern: '^\\d{1,8}(?:\\.\\d{1,2})?$',
  example: '12.50'
};
const dateTime = { type: 'string', format: 'date-time' };
const text = (maxLength, description = 'String não vazia após trim.') => ({
  type: 'string',
  minLength: 1,
  ...(maxLength && { maxLength }),
  description
});
const nullable = (schema) => ({ ...schema, nullable: true });

const jsonError = (description, code, message, schemaName = 'ErrorResponse') => ({
  description,
  content: {
    'application/json': {
      schema: ref(schemaName),
      example: schemaName === 'MessageErrorResponse'
        ? { mensagem: message }
        : { erro: { codigo: code, mensagem: message } }
    }
  }
});

const jsonErrorExamples = (description, examples, schemaName = 'ErrorResponse') => ({
  description,
  content: {
    'application/json': {
      schema: ref(schemaName),
      examples: Object.fromEntries(Object.entries(examples).map(([name, value]) => [name, { value }]))
    }
  }
});
const errorExample = (codigo, mensagem) => ({ erro: { codigo, mensagem } });
const acessoNegado = (description, tipos = ['perfil']) => jsonErrorExamples(description, {
  ...(tipos.includes('perfil') && {
    perfil: errorExample('ACESSO_NEGADO', 'Perfil sem permissão para esta operação.')
  }),
  ...(tipos.includes('unidade') && {
    unidade: errorExample('ACESSO_NEGADO', 'Operação permitida apenas na unidade do usuário.')
  })
});

function operacao(tag, summary, options = {}) {
  const {
    status = 200,
    body,
    bodySchema,
    parameters = [],
    publico = false,
    credenciais = false,
    erros = {},
    responseSchema,
    responseExample,
    responseDescription,
    responseContentType = 'application/json',
    description = ''
  } = options;
  const responses = {
    [status]: {
      description: responseDescription || (status === 201 ? 'Criado.' : status === 204 ? 'Operação concluída sem conteúdo.' : 'Operação concluída.'),
      ...(status !== 204 && responseSchema && {
        content: {
          [responseContentType]: {
            schema: responseSchema,
            ...(responseExample !== undefined && { example: responseExample })
          }
        }
      })
    }
  };

  if (!publico) {
    responses[401] = jsonError('Códigos: NAO_AUTENTICADO para token ausente e TOKEN_INVALIDO para token inválido, expirado ou usuário inativo.', 'NAO_AUTENTICADO', 'Informe um token Bearer válido.');
  } else if (credenciais) {
    responses[401] = jsonError('Credenciais inválidas.', 'CREDENCIAIS_INVALIDAS', 'E-mail ou senha inválidos.');
  }
  if (erros[400]) responses[400] = erros[400];
  if (body) {
    const parserDescription = 'JSON malformado é rejeitado pelo parser antes das rotas, com a resposta HTML padrão do Express, sem o envelope de erro da API.';
    responses[400] = {
      ...responses[400],
      description: responses[400] ? `${responses[400].description} ${parserDescription}` : parserDescription,
      content: { ...responses[400]?.content, 'text/html': { schema: { type: 'string' } } }
    };
  }
  if (erros[403]) responses[403] = typeof erros[403] === 'string' ? acessoNegado(erros[403]) : erros[403];
  if (erros[404]) responses[404] = erros[404];
  if (erros[409]) responses[409] = erros[409];
  if (body && !erros[413]) {
    responses[413] = {
      description: 'Corpo maior que o limite aceito pelo parser JSON; resposta HTML padrão do Express, sem o envelope de erro da API.',
      content: { 'text/html': { schema: { type: 'string' } } }
    };
  }
  if (erros[413]) responses[413] = erros[413];
  if (options.erroInterno !== false) {
    responses[500] = jsonError('Erro interno do servidor.', 'ERRO_INTERNO', 'Erro interno do servidor.');
  }

  return {
    tags: [tag],
    summary,
    ...(description && { description }),
    ...(publico && { security: [] }),
    ...(parameters.length && { parameters }),
    ...(body && {
      requestBody: {
        required: options.bodyRequired !== false,
        content: { 'application/json': { schema: bodySchema, example: body } }
      }
    }),
    responses
  };
}

const clienteExemplo = {
  id_cliente: '1',
  nome: 'Cliente Exemplo',
  cpf: null,
  telefone: '81999990000',
  email: 'cliente@example.com',
  data_cadastro: '2026-01-01T12:00:00.000Z',
  ativo: true
};
const produtoExemplo = { id_produto: '1', nome: 'Produto Exemplo', descricao: 'Descrição', preco: '12.50', ativo: true };
const unidadeExemplo = {
  id_unidade: '1', ativo: true, cep: null, cidade: 'Recife', cnpj: null, estado: 'PE',
  logradouro: null, nome: 'Matriz', numero: null, telefone: null
};
const usuarioExemplo = {
  id_usuario: '1', nome: 'Usuário Exemplo', email: 'usuario@example.com',
  id_unidade: '1', perfil: 'ATENDENTE', ativo: true
};
const pedidoExemplo = {
  id_pedido: '1', canal_pedido: 'WEB', data_hora: '2026-01-01T12:00:00.000Z',
  observacoes: null, status: 'PENDENTE', valor_total: '12.50', id_cliente: '1', id_unidade: '1'
};
const itemPedidoExemplo = {
  id_item_pedido: '1', preco_unitario: '12.50', quantidade: 1, subtotal: '12.50',
  id_pedido: '1', id_produto: '1', preco_original: '12.50', percentual_desconto: '0.00'
};
const pagamentoExemplo = {
  id_pagamento: '1', id_pedido: '1', valor_pago: '12.50', forma_pagamento: 'PIX',
  status_pagamento: 'APROVADO', transacao_gateway: null, data_pagamento: '2026-01-01T12:00:00.000Z'
};
const estoqueExemplo = {
  id_estoque: '1', id_unidade: '1', id_produto: '1', quantidade_atual: 10,
  quantidade_minima: 5, data_atualizacao: '2026-01-01T12:00:00.000Z'
};
const movimentacaoEstoqueExemplo = {
  id_movimentacao: '1', id_estoque: '1', tipo_movimentacao: 'ENTRADA',
  quantidade: 5, motivo: 'Reposição', data_movimentacao: '2026-01-01T12:00:00.000Z'
};
const promocaoExemplo = {
  id_promocao: '1', nome_promocao: 'Promoção Exemplo', descricao: null,
  tipo_desconto: 'PERCENTUAL', valor_desconto: '10.00',
  data_inicio: '2026-01-01T00:00:00.000Z', data_fim: '2099-01-01T00:00:00.000Z', ativa: true
};
const associacaoExemplo = {
  id_promocao_produto: '1', id_promocao: '1', id_produto: '1',
  data_aplicacao: '2026-01-01T12:00:00.000Z', ativo: true
};
const fidelidadeExemplo = {
  id_fidelidade: '1', id_cliente: '1', pontos_saldo: 0, consentimento: false,
  data_consentimento: null, data_atualizacao: '2026-01-01T12:00:00.000Z'
};
const movimentacaoFidelidadeExemplo = {
  id_movimentacao_fidelidade: '1', id_fidelidade: '1', id_pagamento: null,
  id_usuario: '1', tipo_movimentacao: 'RESGATE', pontos: 1,
  data_movimentacao: '2026-01-01T12:00:00.000Z'
};

const errorEnvelope = {
  type: 'object',
  required: ['erro'],
  properties: {
    erro: {
      type: 'object',
      required: ['codigo', 'mensagem'],
      properties: {
        codigo: { type: 'string', example: 'VALIDACAO' },
        mensagem: { type: 'string', example: 'Dados inválidos.' },
        detalhes: {
          description: 'Quando fornecidos, os detalhes de validação são uma lista de campo e mensagem.',
          type: 'array',
          items: {
            type: 'object',
            required: ['campo', 'mensagem'],
            properties: { campo: { type: 'string' }, mensagem: { type: 'string' } }
          }
        }
      }
    }
  }
};
const messageError = {
  type: 'object',
  required: ['mensagem'],
  properties: { mensagem: { type: 'string' } }
};
const msg400 = (description = 'Dados ou parâmetros inválidos.') => jsonError(description, 'VALIDACAO', 'Dados inválidos.');
const msg404 = (message = 'Registro não encontrado.') => jsonError('Registro não encontrado.', 'NAO_ENCONTRADO', message);
const msg409 = (description, code = 'CONFLITO', message = 'A operação não pode ser concluída.') => jsonError(description, code, message);

module.exports = {
  openapi: '3.0.3',
  info: {
    title: 'API Raízes do Nordeste',
    version: '1.0.0',
    description: 'API REST para gestão de uma rede de lanchonetes. Pagamentos são simulados pela API; não há integração com gateway.'
  },
  servers: [{ url: '/' }],
  components: {
    securitySchemes: {
      bearerAuth: {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
        description: 'Use o JWT retornado por POST /api/auth/login. Não se aplica às rotas públicas.'
      }
    },
    schemas: {
      BigIntId: bigintInput,
      BigIntIdOrNull: nullableBigintInput,
      ErrorResponse: errorEnvelope,
      MessageErrorResponse: messageError,
      HealthResponse: {
        type: 'object', required: ['status', 'mensagem'],
        properties: { status: { type: 'string', enum: ['OK'] }, mensagem: { type: 'string' } }
      },
      LoginRequest: {
        type: 'object', additionalProperties: false, required: ['email', 'senha'],
        properties: {
          email: { type: 'string', format: 'email', maxLength: 255, description: 'Espaços externos são removidos e o valor é convertido para minúsculas.' },
          senha: { type: 'string', minLength: 1, maxLength: 72, description: 'Máximo de 72 bytes em UTF-8.' }
        }
      },
      LoginResponse: {
        type: 'object', required: ['token', 'usuario'],
        properties: {
          token: { type: 'string', description: 'JWT assinado.' },
          usuario: {
            type: 'object', required: ['id_usuario', 'nome', 'email', 'perfil', 'id_unidade'],
            properties: {
              id_usuario: { type: 'string', pattern: '^[1-9][0-9]{0,18}$' },
              nome: { type: 'string' }, email: { type: 'string', format: 'email' },
              perfil: { type: 'string', enum: ['ADMINISTRADOR', 'GERENTE', 'ATENDENTE', 'COZINHA'] },
              id_unidade: nullable({ type: 'string' })
            }
          }
        }
      },
      ClienteInput: {
        type: 'object', required: ['nome', 'email', 'telefone'],
        properties: {
          nome: text(), email: { type: 'string', format: 'email' },
          telefone: text()
        },
        description: 'O controller exige nome, email e telefone não vazios e email válido. Propriedades adicionais não são rejeitadas.'
      },
      Desativacao: {
        type: 'object', additionalProperties: false, required: ['ativo'],
        properties: { ativo: { type: 'boolean', enum: [false] } }
      },
      Cliente: {
        type: 'object', required: ['id_cliente', 'nome', 'cpf', 'telefone', 'email', 'data_cadastro', 'ativo'],
        properties: {
          id_cliente: { type: 'string' }, nome: { type: 'string' }, cpf: nullable({ type: 'string' }),
          telefone: nullable({ type: 'string' }), email: nullable({ type: 'string', format: 'email' }),
          data_cadastro: dateTime, ativo: { type: 'boolean' }
        }
      },
      ProdutoCreate: {
        type: 'object', additionalProperties: false, required: ['nome', 'preco'],
        properties: {
          nome: text(120), descricao: nullable(text()),
          preco: moneyInput, ativo: { type: 'boolean', default: true }
        }
      },
      ProdutoReplace: {
        type: 'object', additionalProperties: false, required: ['nome', 'descricao', 'preco', 'ativo'],
        properties: {
          nome: text(120), descricao: nullable(text()),
          preco: moneyInput, ativo: { type: 'boolean' }
        }
      },
      Produto: {
        type: 'object', required: ['id_produto', 'nome', 'descricao', 'preco', 'ativo'],
        properties: {
          id_produto: { type: 'string' }, nome: { type: 'string' }, descricao: nullable({ type: 'string' }),
          preco: moneyOutput, ativo: { type: 'boolean' }
        }
      },
      UnidadeCreate: {
        type: 'object', additionalProperties: false, required: ['ativo'],
        properties: {
          ativo: { type: 'boolean' },
          cep: nullable({ type: 'string', maxLength: 255 }), cidade: nullable({ type: 'string', maxLength: 255 }),
          cnpj: nullable({ type: 'string', maxLength: 255 }), estado: nullable({ type: 'string', maxLength: 255 }),
          logradouro: nullable({ type: 'string', maxLength: 255 }), nome: nullable({ type: 'string', maxLength: 255 }),
          numero: nullable({ type: 'string', maxLength: 255 }), telefone: nullable({ type: 'string', maxLength: 255 })
        }
      },
      UnidadeReplace: {
        type: 'object', additionalProperties: false,
        required: ['ativo', 'cep', 'cidade', 'cnpj', 'estado', 'logradouro', 'nome', 'numero', 'telefone'],
        properties: {
          ativo: { type: 'boolean' },
          cep: nullable({ type: 'string', maxLength: 255 }), cidade: nullable({ type: 'string', maxLength: 255 }),
          cnpj: nullable({ type: 'string', maxLength: 255 }), estado: nullable({ type: 'string', maxLength: 255 }),
          logradouro: nullable({ type: 'string', maxLength: 255 }), nome: nullable({ type: 'string', maxLength: 255 }),
          numero: nullable({ type: 'string', maxLength: 255 }), telefone: nullable({ type: 'string', maxLength: 255 })
        }
      },
      Unidade: {
        type: 'object', required: ['id_unidade', 'ativo', 'cep', 'cidade', 'cnpj', 'estado', 'logradouro', 'nome', 'numero', 'telefone'],
        properties: {
          id_unidade: { type: 'string' }, ativo: { type: 'boolean' },
          cep: nullable({ type: 'string' }), cidade: nullable({ type: 'string' }), cnpj: nullable({ type: 'string' }),
          estado: nullable({ type: 'string' }), logradouro: nullable({ type: 'string' }), nome: nullable({ type: 'string' }),
          numero: nullable({ type: 'string' }), telefone: nullable({ type: 'string' })
        }
      },
      UsuarioCreate: {
        type: 'object', additionalProperties: false,
        required: ['nome', 'email', 'senha', 'id_unidade', 'perfil', 'ativo'],
        properties: {
          nome: text(255), email: { type: 'string', format: 'email', maxLength: 255 },
          senha: { type: 'string', minLength: 10, maxLength: 72, description: 'Máximo de 72 bytes em UTF-8.' },
          id_unidade: ref('BigIntIdOrNull'),
          perfil: { type: 'string', enum: ['ADMINISTRADOR', 'GERENTE', 'ATENDENTE', 'COZINHA'] },
          ativo: { type: 'boolean' }
        },
        description: 'id_unidade pode ser null somente para ADMINISTRADOR.'
      },
      UsuarioReplace: {
        type: 'object', additionalProperties: false,
        required: ['nome', 'email', 'id_unidade', 'perfil', 'ativo'],
        properties: {
          nome: text(255), email: { type: 'string', format: 'email', maxLength: 255 },
          senha: { type: 'string', minLength: 10, maxLength: 72, description: 'Opcional; máximo de 72 bytes em UTF-8.' },
          id_unidade: ref('BigIntIdOrNull'),
          perfil: { type: 'string', enum: ['ADMINISTRADOR', 'GERENTE', 'ATENDENTE', 'COZINHA'] },
          ativo: { type: 'boolean' }
        },
        description: 'id_unidade pode ser null somente para ADMINISTRADOR.'
      },
      UsuarioPatch: {
        type: 'object', additionalProperties: false, minProperties: 1,
        properties: {
          nome: text(255), email: { type: 'string', format: 'email', maxLength: 255 },
          senha: { type: 'string', minLength: 10, maxLength: 72, description: 'Máximo de 72 bytes em UTF-8.' },
          id_unidade: ref('BigIntIdOrNull'),
          perfil: { type: 'string', enum: ['ADMINISTRADOR', 'GERENTE', 'ATENDENTE', 'COZINHA'] },
          ativo: { type: 'boolean' }
        },
        description: 'Objeto parcial não vazio; id_unidade pode ser null somente para ADMINISTRADOR. Não é permitido alterar o próprio perfil ou estado.'
      },
      Usuario: {
        type: 'object', required: ['id_usuario', 'nome', 'email', 'id_unidade', 'perfil', 'ativo'],
        properties: {
          id_usuario: { type: 'string' }, nome: { type: 'string' }, email: { type: 'string', format: 'email' },
          id_unidade: nullable({ type: 'string' }),
          perfil: { type: 'string', enum: ['ADMINISTRADOR', 'GERENTE', 'ATENDENTE', 'COZINHA'] },
          ativo: { type: 'boolean' }
        }
      },
      PedidoItemInput: {
        type: 'object', additionalProperties: false, required: ['id_produto', 'quantidade', 'preco_unitario'],
        properties: {
          id_produto: ref('BigIntId'),
          quantidade: { type: 'integer', minimum: 1, maximum: 2147483647 },
          preco_unitario: moneyInput
        }
      },
      PedidoCreate: {
        type: 'object', additionalProperties: false, required: ['id_unidade', 'canal_pedido', 'itens'],
        properties: {
          id_cliente: ref('BigIntIdOrNull'),
          id_unidade: ref('BigIntId'),
          canal_pedido: { type: 'string', enum: ['APP', 'WEB', 'TOTEM', 'BALCAO'] },
          observacoes: nullable({ type: 'string' }),
          itens: { type: 'array', minItems: 1, items: ref('PedidoItemInput') }
        },
        description: 'Cada produto deve ocorrer uma única vez na lista de itens.'
      },
      PedidoStatus: {
        type: 'object', additionalProperties: false, required: ['status'],
        properties: {
          status: {
            type: 'string',
            enum: ['PENDENTE', 'CONFIRMADO', 'EM_PREPARACAO', 'PRONTO', 'SAIU_PARA_ENTREGA', 'ENTREGUE', 'CANCELADO']
          }
        }
      },
      PedidoItem: {
        type: 'object',
        required: ['id_item_pedido', 'preco_unitario', 'quantidade', 'subtotal', 'id_pedido', 'id_produto', 'preco_original', 'percentual_desconto'],
        properties: {
          id_item_pedido: { type: 'string' }, preco_unitario: moneyOutput, quantidade: { type: 'integer' },
          subtotal: moneyOutput, id_pedido: { type: 'string' }, id_produto: { type: 'string' },
          preco_original: nullable(moneyOutput), percentual_desconto: nullable(moneyOutput)
        }
      },
      Pedido: {
        type: 'object', required: ['id_pedido', 'canal_pedido', 'data_hora', 'observacoes', 'status', 'valor_total', 'id_cliente', 'id_unidade'],
        properties: {
          id_pedido: { type: 'string' }, canal_pedido: { type: 'string', enum: ['APP', 'WEB', 'TOTEM', 'BALCAO'] },
          data_hora: dateTime, observacoes: nullable({ type: 'string' }),
          status: { type: 'string', enum: ['PENDENTE', 'CONFIRMADO', 'EM_PREPARACAO', 'PRONTO', 'SAIU_PARA_ENTREGA', 'ENTREGUE', 'CANCELADO'] },
          valor_total: moneyOutput, id_cliente: nullable({ type: 'string' }), id_unidade: { type: 'string' }
        }
      },
      PedidoDetalhe: {
        allOf: [
          ref('Pedido'),
          { type: 'object', required: ['itens'], properties: { itens: { type: 'array', items: ref('PedidoItem') } } }
        ]
      },
      PagamentoCreate: {
        type: 'object', additionalProperties: false, required: ['id_pedido', 'valor_pago', 'forma_pagamento'],
        properties: {
          id_pedido: ref('BigIntId'), valor_pago: moneyInput,
          forma_pagamento: { type: 'string', enum: ['DINHEIRO', 'CARTAO', 'PIX'] }
        }
      },
      FidelidadeAcumulo: {
        type: 'object', required: ['status', 'pontos'],
        properties: {
          status: { type: 'string', enum: ['SEM_CLIENTE', 'SEM_CONSENTIMENTO', 'TAXA_NAO_CONFIGURADA', 'SEM_PONTOS', 'ACUMULADO'] },
          pontos: { type: 'integer', minimum: 0 }
        }
      },
      Pagamento: {
        type: 'object', required: ['id_pagamento', 'id_pedido', 'valor_pago', 'forma_pagamento', 'status_pagamento', 'transacao_gateway', 'data_pagamento'],
        properties: {
          id_pagamento: { type: 'string' }, id_pedido: { type: 'string' }, valor_pago: moneyOutput,
          forma_pagamento: { type: 'string', enum: ['DINHEIRO', 'CARTAO', 'PIX'] },
          status_pagamento: { type: 'string', enum: ['APROVADO', 'ESTORNADO'] },
          transacao_gateway: nullable({ type: 'string' }), data_pagamento: dateTime
        }
      },
      PagamentoComFidelidade: {
        allOf: [ref('Pagamento'), { type: 'object', required: ['fidelidade'], properties: { fidelidade: ref('FidelidadeAcumulo') } }]
      },
      EstoqueCreate: {
        type: 'object', additionalProperties: false, required: ['id_unidade', 'id_produto'],
        properties: {
          id_unidade: ref('BigIntId'), id_produto: ref('BigIntId'),
          quantidade_minima: { type: 'integer', minimum: 0, maximum: 2147483647, default: 0 }
        }
      },
      EstoqueAdjustment: {
        type: 'object', additionalProperties: false, minProperties: 1,
        oneOf: [
          { required: ['quantidade_atual', 'motivo'] },
          { required: ['quantidade_minima'], not: { required: ['quantidade_atual'] } }
        ],
        properties: {
          quantidade_atual: { type: 'integer', minimum: 0, maximum: 2147483647 },
          quantidade_minima: { type: 'integer', minimum: 0, maximum: 2147483647 },
          motivo: text()
        },
        description: 'Informe quantidade_atual ou quantidade_minima. Se quantidade_atual for informada, motivo também é obrigatório.'
      },
      MovimentacaoEstoqueInput: {
        type: 'object', additionalProperties: false, required: ['tipo_movimentacao', 'quantidade', 'motivo'],
        properties: {
          tipo_movimentacao: { type: 'string', enum: ['ENTRADA', 'SAIDA'] },
          quantidade: { type: 'integer', minimum: 1, maximum: 2147483647 },
          motivo: text()
        }
      },
      Estoque: {
        type: 'object', required: ['id_estoque', 'id_unidade', 'id_produto', 'quantidade_atual', 'quantidade_minima', 'data_atualizacao'],
        properties: {
          id_estoque: { type: 'string' }, id_unidade: { type: 'string' }, id_produto: { type: 'string' },
          quantidade_atual: { type: 'integer' }, quantidade_minima: { type: 'integer' }, data_atualizacao: dateTime
        }
      },
      MovimentacaoEstoque: {
        type: 'object', required: ['id_movimentacao', 'id_estoque', 'tipo_movimentacao', 'quantidade', 'motivo', 'data_movimentacao'],
        properties: {
          id_movimentacao: { type: 'string' }, id_estoque: { type: 'string' },
          tipo_movimentacao: { type: 'string', enum: ['ENTRADA', 'SAIDA'] },
          quantidade: { type: 'integer' }, motivo: { type: 'string' }, data_movimentacao: dateTime
        }
      },
      MovimentacaoEstoqueResult: {
        type: 'object', required: ['estoque', 'movimentacao'],
        properties: { estoque: ref('Estoque'), movimentacao: ref('MovimentacaoEstoque') }
      },
      PromocaoCreate: {
        type: 'object', additionalProperties: false,
        required: ['nome_promocao', 'tipo_desconto', 'valor_desconto', 'data_inicio', 'data_fim'],
        properties: {
          nome_promocao: text(120), descricao: nullable({ type: 'string' }),
          tipo_desconto: { type: 'string', enum: ['PERCENTUAL'] },
          valor_desconto: { ...moneyInput, minimum: 0.01, maximum: 100 },
          data_inicio: { ...dateTime, description: 'Data ISO com offset; ano 0000 é rejeitado e a hora do offset não pode exceder 15.' },
          data_fim: { ...dateTime, description: 'Data ISO com offset; ano 0000 é rejeitado e a hora do offset não pode exceder 15.' },
          ativa: { type: 'boolean', default: true }
        }
      },
      PromocaoReplace: {
        type: 'object',
        additionalProperties: false,
        required: ['nome_promocao', 'descricao', 'tipo_desconto', 'valor_desconto', 'data_inicio', 'data_fim', 'ativa'],
        properties: {
          nome_promocao: text(120),
          descricao: nullable({ type: 'string' }),
          tipo_desconto: { type: 'string', enum: ['PERCENTUAL'] },
          valor_desconto: { ...moneyInput, minimum: 0.01, maximum: 100 },
          data_inicio: { ...dateTime, description: 'Data ISO com offset; ano 0000 é rejeitado e a hora do offset não pode exceder 15.' },
          data_fim: { ...dateTime, description: 'Data ISO com offset; ano 0000 é rejeitado e a hora do offset não pode exceder 15.' },
          ativa: { type: 'boolean', default: true }
        }
      },
      Promocao: {
        type: 'object', required: ['id_promocao', 'nome_promocao', 'descricao', 'tipo_desconto', 'valor_desconto', 'data_inicio', 'data_fim', 'ativa'],
        properties: {
          id_promocao: { type: 'string' }, nome_promocao: { type: 'string' }, descricao: nullable({ type: 'string' }),
          tipo_desconto: { type: 'string', enum: ['PERCENTUAL'] }, valor_desconto: moneyOutput,
          data_inicio: dateTime, data_fim: dateTime, ativa: { type: 'boolean' }
        }
      },
      PrecoPromocional: {
        type: 'object', required: ['id_produto', 'preco_original', 'id_promocao', 'valor_desconto', 'preco_com_desconto'],
        properties: {
          id_produto: { type: 'string' }, preco_original: moneyOutput, id_promocao: nullable({ type: 'string' }),
          valor_desconto: nullable(moneyOutput), preco_com_desconto: moneyOutput
        }
      },
      AssociacaoCreate: {
        type: 'object', additionalProperties: false, required: ['id_produto'],
        properties: { id_produto: ref('BigIntId') }
      },
      AssociacaoUpdate: {
        type: 'object', additionalProperties: false, required: ['ativo'],
        properties: { ativo: { type: 'boolean' } }
      },
      Associacao: {
        type: 'object', required: ['id_promocao_produto', 'id_promocao', 'id_produto', 'data_aplicacao', 'ativo'],
        properties: {
          id_promocao_produto: { type: 'string' }, id_promocao: { type: 'string' }, id_produto: { type: 'string' },
          data_aplicacao: dateTime, ativo: { type: 'boolean' }
        }
      },
      Consentimento: {
        type: 'object', additionalProperties: false, required: ['consentimento'],
        properties: { consentimento: { type: 'boolean' } }
      },
      ResgateCreate: {
        type: 'object', additionalProperties: false, required: ['pontos'],
        properties: { pontos: { type: 'integer', minimum: 1, maximum: 2147483647 } }
      },
      Fidelidade: {
        type: 'object', required: ['id_fidelidade', 'id_cliente', 'pontos_saldo', 'consentimento', 'data_consentimento', 'data_atualizacao'],
        properties: {
          id_fidelidade: { type: 'string' }, id_cliente: { type: 'string' },
          pontos_saldo: { type: 'integer', minimum: 0 }, consentimento: { type: 'boolean' },
          data_consentimento: nullable(dateTime), data_atualizacao: dateTime
        }
      },
      MovimentacaoFidelidade: {
        type: 'object', required: ['id_movimentacao_fidelidade', 'id_fidelidade', 'id_pagamento', 'id_usuario', 'tipo_movimentacao', 'pontos', 'data_movimentacao'],
        properties: {
          id_movimentacao_fidelidade: { type: 'string' }, id_fidelidade: { type: 'string' },
          id_pagamento: nullable({ type: 'string' }), id_usuario: { type: 'string' },
          tipo_movimentacao: { type: 'string', enum: ['ACUMULO', 'RESGATE', 'ESTORNO'] },
          pontos: { type: 'integer', minimum: 1 }, data_movimentacao: dateTime
        }
      },
      ResgateResult: {
        type: 'object', required: ['fidelidade', 'movimentacao'],
        properties: { fidelidade: ref('Fidelidade'), movimentacao: ref('MovimentacaoFidelidade') }
      },
      TestEchoResponse: {
        type: 'object', required: ['mensagem'],
        properties: { mensagem: { type: 'string' }, dados: {} }
      }
    }
  },
  security: [{ bearerAuth: [] }],
  paths: {
    '/health': {
      get: operacao('Sistema', 'Verificar disponibilidade', {
        publico: true, erroInterno: false,
        responseSchema: ref('HealthResponse'),
        responseExample: { status: 'OK', mensagem: 'API Raízes do Nordeste funcionando!' }
      })
    },
    '/api-docs.json': {
      get: operacao('Documentação', 'Obter especificação OpenAPI', {
        publico: true, erroInterno: false,
        responseSchema: { type: 'object', description: 'Documento OpenAPI 3.0.3 publicado pela aplicação.' }
      })
    },
    '/api-docs': {
      get: operacao('Documentação', 'Abrir interface Swagger UI', {
        publico: true, erroInterno: false,
        responseContentType: 'text/html',
        responseSchema: { type: 'string', description: 'Documento HTML da interface Swagger UI.' },
        responseDescription: 'Interface Swagger UI.'
      })
    },
    '/api/auth/login': {
      post: operacao('Autenticação', 'Autenticar usuário', {
        publico: true, credenciais: true, body: { email: 'usuario@example.com', senha: 'senha-exemplo-123' },
        bodySchema: ref('LoginRequest'),
        responseSchema: ref('LoginResponse'),
        responseExample: {
          token: '<JWT>',
          usuario: { id_usuario: '1', nome: 'Usuário Exemplo', email: 'usuario@example.com', perfil: 'ADMINISTRADOR', id_unidade: null }
        },
        erros: { 400: msg400('Email ou senha fora do formato aceito.') },
        description: 'Rota pública. O token retornado é exigido pelas rotas protegidas.'
      })
    },
    '/api/clientes/teste': {
      post: operacao('Clientes', 'Retornar dados de teste recebidos', {
        status: 201, body: { nome: 'Exemplo' }, bodySchema: {}, bodyRequired: false,
        responseSchema: ref('TestEchoResponse'),
        responseExample: { mensagem: 'Cliente recebido com sucesso!', dados: { nome: 'Exemplo' } },
        erros: { 400: { description: 'O parser JSON rejeita corpos malformados antes de chamar o controller.' } },
        description: 'Exige autenticação Bearer, sem restrição de perfil. Recebe os dados enviados sem validação de domínio.'
      })
    },
    '/api/clientes': {
      get: operacao('Clientes', 'Listar clientes', {
        responseSchema: { type: 'array', items: ref('Cliente') },
        responseExample: [clienteExemplo]
      }),
      post: operacao('Clientes', 'Cadastrar cliente', {
        status: 201, body: { nome: 'Cliente Exemplo', email: 'cliente@example.com', telefone: '81999990000' },
        bodySchema: ref('ClienteInput'), responseSchema: ref('Cliente'), responseExample: clienteExemplo,
        erros: {
          400: jsonErrorExamples('Campos obrigatórios ausentes ou email inválido.', {
            campos: { mensagem: 'Nome, email e telefone são obrigatórios.' },
            email: { mensagem: 'Email inválido.' }
          }, 'MessageErrorResponse'),
          403: 'Perfil sem permissão.',
          409: jsonError('Email já cadastrado.', 'CONFLITO', 'E-mail já cadastrado.', 'MessageErrorResponse')
        },
        description: 'Administrador, gerente ou atendente.'
      })
    },
    '/api/clientes/{id}': {
      get: operacao('Clientes', 'Consultar cliente', {
        parameters: [bigintPath], responseSchema: ref('Cliente'), responseExample: clienteExemplo,
        erros: {
          400: jsonError('ID inválido.', '', 'ID inválido.', 'MessageErrorResponse'),
          404: jsonError('Cliente não encontrado.', '', 'Cliente não encontrado.', 'MessageErrorResponse')
        }
      }),
      put: operacao('Clientes', 'Atualizar cliente', {
        parameters: [bigintPath], body: { nome: 'Cliente Exemplo', email: 'cliente@example.com', telefone: '81999990000' },
        bodySchema: ref('ClienteInput'), responseSchema: ref('Cliente'), responseExample: clienteExemplo,
        erros: {
          400: jsonErrorExamples('ID inválido ou dados inválidos.', {
            id: { mensagem: 'ID inválido.' },
            campos: { mensagem: 'Nome, email e telefone são obrigatórios.' },
            email: { mensagem: 'Email inválido.' }
          }, 'MessageErrorResponse'),
          403: 'Perfil sem permissão.',
          404: msg404('Cliente não encontrado.'),
          409: msg409('Email já cadastrado.', 'CONFLITO', 'E-mail já cadastrado.')
        },
        description: 'Administrador, gerente ou atendente.'
      }),
      patch: operacao('Clientes', 'Desativar cliente', {
        parameters: [bigintPath], body: { ativo: false }, bodySchema: ref('Desativacao'),
        responseSchema: ref('Cliente'), responseExample: { ...clienteExemplo, ativo: false },
        erros: { 400: msg400(), 403: 'Perfil sem permissão.', 404: msg404('Cliente não encontrado.') },
        description: 'Administrador, gerente ou atendente.'
      }),
      delete: operacao('Clientes', 'Excluir cliente elegível', {
        parameters: [bigintPath], status: 204,
        erros: {
          400: jsonError('ID inválido.', '', 'ID inválido.', 'MessageErrorResponse'),
          403: 'Administrador ou gerente.',
          404: msg404('Cliente não encontrado.'),
          409: msg409('Cliente com vínculos, histórico ou saldo de fidelidade não pode ser excluído.', 'CLIENTE_COM_VINCULOS', 'Cliente possui vínculos, histórico ou saldo de fidelidade; utilize a desativação.')
        },
        description: 'Administrador ou gerente. Clientes com vínculos/histórico/saldo não podem ser excluídos.'
      })
    },
    '/api/produtos': {
      get: operacao('Produtos', 'Listar produtos', {
        responseSchema: { type: 'array', items: ref('Produto') }, responseExample: [produtoExemplo]
      }),
      post: operacao('Produtos', 'Cadastrar produto', {
        status: 201, body: { nome: 'Produto Exemplo', descricao: 'Descrição', preco: 12.5, ativo: true },
        bodySchema: ref('ProdutoCreate'), responseSchema: ref('Produto'), responseExample: produtoExemplo,
        erros: { 400: msg400(), 403: 'Administrador ou gerente.' },
        description: 'Administrador ou gerente.'
      })
    },
    '/api/produtos/{id}': {
      get: operacao('Produtos', 'Consultar produto', {
        parameters: [idProdutoPath], responseSchema: ref('Produto'), responseExample: produtoExemplo,
        erros: { 400: msg400(), 404: msg404('Produto não encontrado.') }
      }),
      put: operacao('Produtos', 'Substituir produto', {
        parameters: [idProdutoPath],
        body: { nome: 'Produto Exemplo', descricao: 'Descrição', preco: 12.5, ativo: true },
        bodySchema: ref('ProdutoReplace'), responseSchema: ref('Produto'), responseExample: produtoExemplo,
        erros: { 400: msg400(), 403: 'Administrador ou gerente.', 404: msg404('Produto não encontrado.') },
        description: 'Administrador ou gerente.'
      }),
      delete: operacao('Produtos', 'Excluir produto', {
        parameters: [idProdutoPath], status: 204,
        erros: {
          400: msg400(), 403: 'Administrador ou gerente.', 404: msg404('Produto não encontrado.'),
          409: msg409('Produto referenciado por outros registros.', 'CONFLITO', 'A operação viola uma restrição de dados ou relacionamento.')
        },
        description: 'Administrador ou gerente.'
      })
    },
    '/api/unidades': {
      get: operacao('Unidades', 'Listar unidades', {
        responseSchema: { type: 'array', items: ref('Unidade') }, responseExample: [unidadeExemplo]
      }),
      post: operacao('Unidades', 'Cadastrar unidade', {
        status: 201, body: { ativo: true, nome: 'Matriz' }, bodySchema: ref('UnidadeCreate'),
        responseSchema: ref('Unidade'), responseExample: unidadeExemplo,
        erros: { 400: msg400(), 403: 'Somente administrador.' },
        description: 'Somente administrador.'
      })
    },
    '/api/unidades/{id}': {
      get: operacao('Unidades', 'Consultar unidade', {
        parameters: [bigintPath], responseSchema: ref('Unidade'), responseExample: unidadeExemplo,
        erros: { 400: msg400(), 404: msg404('Unidade não encontrada.') }
      }),
      put: operacao('Unidades', 'Substituir unidade', {
        parameters: [bigintPath],
        body: {
          ativo: true, cep: null, cidade: 'Recife', cnpj: null, estado: 'PE',
          logradouro: null, nome: 'Matriz', numero: null, telefone: null
        },
        bodySchema: ref('UnidadeReplace'), responseSchema: ref('Unidade'), responseExample: unidadeExemplo,
        erros: { 400: msg400(), 403: 'Somente administrador.', 404: msg404('Unidade não encontrada.') },
        description: 'Somente administrador.'
      }),
      patch: operacao('Unidades', 'Desativar unidade', {
        parameters: [bigintPath], body: { ativo: false }, bodySchema: ref('Desativacao'),
        responseSchema: ref('Unidade'), responseExample: { ...unidadeExemplo, ativo: false },
        erros: { 400: msg400(), 403: 'Somente administrador.', 404: msg404('Unidade não encontrada.') },
        description: 'Somente administrador.'
      })
    },
    '/api/usuarios': {
      get: operacao('Usuários', 'Listar usuários', {
        parameters: pagina, responseSchema: { type: 'array', items: ref('Usuario') },
        responseExample: [usuarioExemplo], erros: { 400: msg400(), 403: 'Somente administrador.' },
        description: 'Somente administrador.'
      }),
      post: operacao('Usuários', 'Cadastrar usuário', {
        status: 201, body: {
          nome: 'Usuário Exemplo', email: 'usuario@example.com', senha: 'senha-exemplo-123',
          id_unidade: '1', perfil: 'ATENDENTE', ativo: true
        },
        bodySchema: ref('UsuarioCreate'), responseSchema: ref('Usuario'), responseExample: usuarioExemplo,
        erros: {
          400: msg400(), 403: 'Somente administrador.',
          409: msg409('Email já cadastrado.', 'CONFLITO', 'E-mail já cadastrado.')
        },
        description: 'Somente administrador.'
      })
    },
    '/api/usuarios/{id}': {
      get: operacao('Usuários', 'Consultar usuário', {
        parameters: [bigintPath], responseSchema: ref('Usuario'), responseExample: usuarioExemplo,
        erros: { 400: msg400(), 403: 'Somente administrador.', 404: msg404('Usuário não encontrado.') },
        description: 'Somente administrador.'
      }),
      put: operacao('Usuários', 'Substituir usuário', {
        parameters: [bigintPath],
        body: {
          nome: 'Usuário Exemplo', email: 'usuario@example.com', senha: 'senha-exemplo-123',
          id_unidade: '1', perfil: 'ATENDENTE', ativo: true
        },
        bodySchema: ref('UsuarioReplace'), responseSchema: ref('Usuario'), responseExample: usuarioExemplo,
        erros: {
          400: msg400('Dados inválidos (VALIDACAO) ou tentativa de alterar o próprio perfil/estado (OPERACAO_INVALIDA).'),
          403: 'Somente administrador.', 404: msg404('Usuário não encontrado.'),
          409: msg409('Email já cadastrado.', 'CONFLITO', 'E-mail já cadastrado.')
        },
        description: 'Somente administrador; senha é opcional.'
      }),
      patch: operacao('Usuários', 'Atualizar usuário', {
        parameters: [bigintPath], body: { ativo: false }, bodySchema: ref('UsuarioPatch'),
        responseSchema: ref('Usuario'), responseExample: { ...usuarioExemplo, ativo: false },
        erros: {
          400: msg400('Dados inválidos (VALIDACAO) ou tentativa de alterar o próprio perfil/estado (OPERACAO_INVALIDA).'),
          403: 'Somente administrador.', 404: msg404('Usuário não encontrado.'),
          409: msg409('Email já cadastrado.', 'CONFLITO', 'E-mail já cadastrado.')
        },
        description: 'Somente administrador. Não é permitido alterar o próprio perfil ou estado.'
      }),
      delete: operacao('Usuários', 'Desativar usuário', {
        parameters: [bigintPath], status: 204,
        erros: {
          400: jsonErrorExamples('ID inválido ou tentativa de desativar o próprio usuário.', {
            validacao: errorExample('VALIDACAO', 'Dados inválidos.'),
            operacao: errorExample('OPERACAO_INVALIDA', 'Não é permitido alterar seu próprio perfil ou estado.')
          }),
          403: 'Somente administrador.', 404: msg404('Usuário não encontrado.')
        },
        description: 'Somente administrador.'
      })
    },
    '/api/pedidos': {
      get: operacao('Pedidos', 'Listar pedidos', {
        parameters: pagina, responseSchema: { type: 'array', items: ref('Pedido') },
        responseExample: [pedidoExemplo],
        erros: { 400: msg400(), 403: acessoNegado('A unidade do usuário não permite consultar esses pedidos.', ['unidade']) },
        description: 'Pedidos restritos à unidade do usuário, exceto para administrador.'
      }),
      post: operacao('Pedidos', 'Criar pedido com itens', {
        status: 201, body: {
          id_cliente: '1', id_unidade: '1', canal_pedido: 'WEB',
          itens: [{ id_produto: '1', quantidade: 1, preco_unitario: 12.5 }]
        },
        bodySchema: ref('PedidoCreate'), responseSchema: ref('PedidoDetalhe'),
        responseExample: { ...pedidoExemplo, itens: [itemPedidoExemplo] },
        erros: {
          400: jsonErrorExamples('Dados inválidos ou total acima do limite.', {
            validacao: errorExample('VALIDACAO', 'Dados inválidos.'),
            total: errorExample('VALIDACAO', 'Valor total excede o limite permitido.')
          }),
          403: acessoNegado('Perfil não autorizado ou unidade diferente da unidade do usuário.', ['perfil', 'unidade']),
          409: jsonErrorExamples('CONFLITO: produto/unidade/cliente inexistente ou restrição de integridade.', {
            produto: errorExample('CONFLITO', 'Produto do pedido não encontrado.'),
            integridade: errorExample('CONFLITO', 'A operação viola uma restrição de dados ou relacionamento.')
          })
        },
        description: 'Administrador, gerente ou atendente; respeita a unidade do usuário. Cada produto deve aparecer uma vez nos itens.'
      })
    },
    '/api/pedidos/{id}': {
      get: operacao('Pedidos', 'Consultar pedido e itens', {
        parameters: [bigintPath], responseSchema: ref('PedidoDetalhe'),
        responseExample: { ...pedidoExemplo, itens: [itemPedidoExemplo] },
        erros: { 400: msg400(), 403: acessoNegado('Pedido fora da unidade do usuário.', ['unidade']), 404: msg404('Pedido não encontrado.') }
      }),
      delete: operacao('Pedidos', 'Cancelar pedido', {
        parameters: [bigintPath], responseSchema: ref('Pedido'), responseExample: { ...pedidoExemplo, status: 'CANCELADO' },
        erros: {
          400: msg400(), 403: acessoNegado('Perfil ou unidade sem permissão.', ['perfil', 'unidade']), 404: msg404('Pedido não encontrado.'),
          409: msg409('Códigos possíveis: TRANSICAO_STATUS_INVALIDA, PAGAMENTO_APROVADO, HISTORICO_ESTOQUE_INDISPONIVEL, HISTORICO_ESTOQUE_INVALIDO, PEDIDO_SEM_ITENS, ESTOQUE_INSUFICIENTE, QUANTIDADE_INVALIDA.', 'PAGAMENTO_APROVADO', 'Estorne o pagamento antes de cancelar o pedido.')
        },
        description: 'Administrador, gerente ou atendente; respeita a unidade. Pagamento aprovado deve ser estornado antes do cancelamento. Baixas integradas são devolvidas; histórico legado sem vínculo não é devolvido automaticamente.'
      })
    },
    '/api/pedidos/{id}/status': {
      patch: operacao('Pedidos', 'Alterar status do pedido', {
        parameters: [bigintPath], body: { status: 'CONFIRMADO' }, bodySchema: ref('PedidoStatus'),
        responseSchema: ref('Pedido'), responseExample: { ...pedidoExemplo, status: 'CONFIRMADO' },
        erros: {
          400: msg400(), 403: acessoNegado('Perfil ou unidade sem permissão.', ['perfil', 'unidade']),
          404: msg404('Pedido não encontrado.'),
          409: msg409(
            'Códigos possíveis: TRANSICAO_STATUS_INVALIDA, TOTAL_PEDIDO_INVALIDO, PAGAMENTO_NAO_APROVADO, PAGAMENTO_APROVADO, HISTORICO_ESTOQUE_INDISPONIVEL, HISTORICO_ESTOQUE_INVALIDO, PEDIDO_SEM_ITENS, ESTOQUE_INSUFICIENTE, QUANTIDADE_INVALIDA.',
            'PAGAMENTO_NAO_APROVADO',
            'O pedido exige pagamento integral aprovado antes desta transição.'
          )
        },
        description: 'Administrador, gerente, atendente ou cozinha; CANCELADO é restrito a administrador, gerente ou atendente. Para total positivo, CONFIRMADO e EM_PREPARACAO exigem pagamento aprovado integral; total zero dispensa pagamento. A transição para CONFIRMADO baixa estoque. Cancelamento devolve somente baixas integradas.'
      })
    },
    '/api/pagamentos': {
      get: operacao('Pagamentos', 'Listar pagamentos', {
        parameters: pagina, responseSchema: { type: 'array', items: ref('Pagamento') },
        responseExample: [pagamentoExemplo],
        erros: { 400: msg400(), 403: acessoNegado('Pagamento fora da unidade do usuário.', ['unidade']) },
        description: 'Pagamentos limitados à unidade do usuário, exceto para administrador.'
      }),
      post: operacao('Pagamentos', 'Registrar pagamento simulado', {
        status: 201, body: { id_pedido: '1', valor_pago: 12.5, forma_pagamento: 'PIX' },
        bodySchema: ref('PagamentoCreate'), responseSchema: ref('PagamentoComFidelidade'),
        responseExample: { ...pagamentoExemplo, fidelidade: { status: 'SEM_CONSENTIMENTO', pontos: 0 } },
        erros: {
          400: msg400(), 403: acessoNegado('Perfil ou unidade sem permissão.', ['perfil', 'unidade']),
          404: msg404('Pedido não encontrado.'),
          409: msg409('Códigos possíveis: STATUS_PEDIDO_INVALIDO, VALOR_PAGAMENTO_INVALIDO, LIMITE_PONTOS ou CONFLITO de integridade.', 'VALOR_PAGAMENTO_INVALIDO', 'O valor pago deve ser igual ao total do pedido.')
        },
        description: 'Administrador, gerente ou atendente; respeita a unidade do pedido. Pagamento integral simulado, sem integração com gateway. A resposta informa o resultado de fidelidade; o acúmulo depende de cliente, consentimento e taxa configurada.'
      })
    },
    '/api/pagamentos/{id}': {
      get: operacao('Pagamentos', 'Consultar pagamento', {
        parameters: [bigintPath], responseSchema: ref('Pagamento'), responseExample: pagamentoExemplo,
        erros: { 400: msg400(), 403: acessoNegado('Pagamento fora da unidade do usuário.', ['unidade']), 404: msg404('Pagamento não encontrado.') }
      })
    },
    '/api/pagamentos/{id}/estorno': {
      patch: operacao('Pagamentos', 'Estornar pagamento simulado', {
        parameters: [bigintPath], responseSchema: ref('Pagamento'),
        responseExample: { ...pagamentoExemplo, status_pagamento: 'ESTORNADO' },
        erros: {
          400: msg400(), 403: acessoNegado('Administrador ou gerente; respeita a unidade.', ['perfil', 'unidade']),
          404: msg404('Pagamento não encontrado.'),
          409: msg409('Códigos possíveis: STATUS_PEDIDO_INVALIDO, PAGAMENTO_ALTERADO, STATUS_PAGAMENTO_INVALIDO, SALDO_INSUFICIENTE.', 'STATUS_PAGAMENTO_INVALIDO', 'Somente pagamentos aprovados podem ser estornados.')
        },
        description: 'Administrador ou gerente; respeita a unidade e o estado do pedido. Operação simulada, sem gateway.'
      })
    },
    '/api/estoque': {
      get: operacao('Estoque', 'Listar estoques', {
        parameters: pagina, responseSchema: { type: 'array', items: ref('Estoque') },
        responseExample: [estoqueExemplo],
        erros: { 400: msg400(), 403: acessoNegado('Estoque fora da unidade do usuário.', ['unidade']) },
        description: 'Estoques limitados à unidade do usuário, exceto para administrador.'
      }),
      post: operacao('Estoque', 'Criar estoque', {
        status: 201, body: { id_unidade: '1', id_produto: '1', quantidade_minima: 5 },
        bodySchema: ref('EstoqueCreate'), responseSchema: ref('Estoque'), responseExample: estoqueExemplo,
        erros: {
          400: msg400(), 403: acessoNegado('Administrador ou gerente; respeita a unidade.', ['perfil', 'unidade']),
          409: msg409('Estoque já existente para a combinação unidade/produto ou referência inválida.', 'CONFLITO', 'A operação viola uma restrição de dados ou relacionamento.')
        },
        description: 'Administrador ou gerente; respeita a unidade.'
      })
    },
    '/api/estoque/{id}': {
      get: operacao('Estoque', 'Consultar estoque', {
        parameters: [bigintPath], responseSchema: ref('Estoque'), responseExample: estoqueExemplo,
        erros: { 400: msg400(), 403: acessoNegado('Estoque fora da unidade do usuário.', ['unidade']), 404: msg404('Estoque não encontrado.') }
      }),
      patch: operacao('Estoque', 'Ajustar estoque', {
        parameters: [bigintPath], body: { quantidade_atual: 10, motivo: 'Contagem' },
        bodySchema: ref('EstoqueAdjustment'), responseSchema: ref('Estoque'), responseExample: estoqueExemplo,
        erros: { 400: msg400(), 403: acessoNegado('Administrador ou gerente; respeita a unidade.', ['perfil', 'unidade']), 404: msg404('Estoque não encontrado.') },
        description: 'Administrador ou gerente; respeita a unidade. Alterar quantidade atual registra movimentação.'
      })
    },
    '/api/estoque/{id}/movimentacoes': {
      get: operacao('Estoque', 'Listar movimentações', {
        parameters: [bigintPath, ...pagina],
        responseSchema: { type: 'array', items: ref('MovimentacaoEstoque') },
        responseExample: [movimentacaoEstoqueExemplo],
        erros: { 400: msg400(), 403: acessoNegado('Estoque fora da unidade do usuário.', ['unidade']), 404: msg404('Estoque não encontrado.') }
      }),
      post: operacao('Estoque', 'Registrar movimentação', {
        parameters: [bigintPath], status: 201,
        body: { tipo_movimentacao: 'ENTRADA', quantidade: 5, motivo: 'Reposição' },
        bodySchema: ref('MovimentacaoEstoqueInput'), responseSchema: ref('MovimentacaoEstoqueResult'),
        responseExample: { estoque: estoqueExemplo, movimentacao: movimentacaoEstoqueExemplo },
        erros: {
          400: msg400(), 403: acessoNegado('Administrador ou gerente; respeita a unidade.', ['perfil', 'unidade']),
          404: msg404('Estoque não encontrado.'),
          409: msg409('A movimentação resulta em quantidade fora dos limites do estoque.', 'QUANTIDADE_INVALIDA', 'A movimentação resulta em quantidade fora dos limites do estoque.')
        },
        description: 'Administrador ou gerente; respeita a unidade.'
      })
    },
    '/api/promocoes': {
      get: operacao('Promoções', 'Listar promoções', {
        parameters: pagina, responseSchema: { type: 'array', items: ref('Promocao') },
        responseExample: [promocaoExemplo], erros: { 400: msg400('Paginação inválida.') }
      }),
      post: operacao('Promoções', 'Cadastrar promoção', {
        status: 201, body: {
          nome_promocao: 'Promoção Exemplo', descricao: null, tipo_desconto: 'PERCENTUAL',
          valor_desconto: 10, data_inicio: '2026-01-01T00:00:00Z', data_fim: '2099-01-01T00:00:00Z', ativa: true
        },
        bodySchema: ref('PromocaoCreate'), responseSchema: ref('Promocao'), responseExample: promocaoExemplo,
        erros: { 400: msg400(), 403: 'Administrador ou gerente.', 409: msg409('Restrição de dados da promoção.', 'CONFLITO', 'A operação viola uma restrição de dados ou relacionamento.') },
        description: 'Administrador ou gerente. data_fim deve ser posterior a data_inicio.'
      })
    },
    '/api/promocoes/{id}': {
      get: operacao('Promoções', 'Consultar promoção', {
        parameters: [bigintPath], responseSchema: ref('Promocao'), responseExample: promocaoExemplo,
        erros: { 400: msg400(), 404: msg404('Promoção não encontrada.') }
      }),
      put: operacao('Promoções', 'Substituir promoção', {
        parameters: [bigintPath],
        body: {
          nome_promocao: 'Promoção Exemplo', descricao: null, tipo_desconto: 'PERCENTUAL',
          valor_desconto: 10, data_inicio: '2026-01-01T00:00:00Z', data_fim: '2099-01-01T00:00:00Z', ativa: true
        },
        bodySchema: ref('PromocaoReplace'), responseSchema: ref('Promocao'), responseExample: promocaoExemplo,
        erros: {
          400: msg400(), 403: 'Administrador ou gerente.', 404: msg404('Promoção não encontrada.'),
          409: msg409('A restrição data_fim > data_inicio foi violada.', 'CONFLITO', 'A operação viola uma restrição de dados ou relacionamento.')
        },
        description: 'Administrador ou gerente. data_fim deve ser posterior a data_inicio.'
      }),
      delete: operacao('Promoções', 'Desativar promoção', {
        parameters: [bigintPath], responseSchema: ref('Promocao'),
        responseExample: { ...promocaoExemplo, ativa: false },
        erros: { 400: msg400(), 403: 'Administrador ou gerente.', 404: msg404('Promoção não encontrada.') },
        description: 'Administrador ou gerente. Desativa a promoção e retorna o registro atualizado.'
      })
    },
    '/api/promocoes/preco/{id_produto}': {
      get: operacao('Promoções', 'Consultar preço promocional', {
        parameters: [{ ...bigintPath, name: 'id_produto' }],
        responseSchema: ref('PrecoPromocional'),
        responseExample: { id_produto: '1', preco_original: '12.50', id_promocao: null, valor_desconto: null, preco_com_desconto: '12.50' },
        erros: { 400: msg400(), 404: msg404('Produto não encontrado.') }
      })
    },
    '/api/promocoes/{id}/produtos': {
      get: operacao('Promoções', 'Listar produtos associados', {
        parameters: [bigintPath, ...pagina],
        responseSchema: { type: 'array', items: ref('Associacao') }, responseExample: [associacaoExemplo],
        erros: { 400: msg400(), 404: msg404('Promoção não encontrada.') }
      }),
      post: operacao('Promoções', 'Associar produto', {
        parameters: [bigintPath], status: 201, body: { id_produto: '1' },
        bodySchema: ref('AssociacaoCreate'), responseSchema: ref('Associacao'), responseExample: associacaoExemplo,
        erros: {
          400: msg400(), 403: 'Administrador ou gerente.',
          404: msg404('Promoção não encontrada.'),
          409: jsonErrorExamples('Produto já associado ativamente ou referência inválida.', {
            associacao: errorExample('ASSOCIACAO_EXISTENTE', 'O produto já possui associação ativa com esta promoção.'),
            integridade: errorExample('CONFLITO', 'A operação viola uma restrição de dados ou relacionamento.')
          })
        },
        description: 'Administrador ou gerente.'
      })
    },
    '/api/promocoes/{id}/produtos/{id_associacao}': {
      patch: operacao('Promoções', 'Alterar associação', {
        parameters: [bigintPath, { ...bigintPath, name: 'id_associacao' }],
        body: { ativo: false }, bodySchema: ref('AssociacaoUpdate'),
        responseSchema: ref('Associacao'), responseExample: { ...associacaoExemplo, ativo: false },
        erros: {
          400: msg400(), 403: 'Administrador ou gerente.',
          404: jsonErrorExamples('Promoção ou associação não encontrada.', {
            promocao: errorExample('NAO_ENCONTRADO', 'Promoção não encontrada.'),
            associacao: errorExample('NAO_ENCONTRADO', 'Associação não encontrada.')
          }),
          409: msg409('Já existe outra associação ativa para o mesmo produto.', 'ASSOCIACAO_EXISTENTE', 'O produto já possui associação ativa com esta promoção.')
        },
        description: 'Administrador ou gerente.'
      })
    },
    '/api/fidelidade/{id_cliente}': {
      get: operacao('Fidelidade', 'Consultar saldo e consentimento', {
        parameters: [{ ...bigintPath, name: 'id_cliente' }],
        responseSchema: ref('Fidelidade'), responseExample: fidelidadeExemplo,
        erros: { 400: msg400(), 404: msg404('Cadastro de fidelidade não encontrado.') }
      })
    },
    '/api/fidelidade/{id_cliente}/movimentacoes': {
      get: operacao('Fidelidade', 'Listar movimentações', {
        parameters: [{ ...bigintPath, name: 'id_cliente' }, ...pagina],
        responseSchema: { type: 'array', items: ref('MovimentacaoFidelidade') },
        responseExample: [movimentacaoFidelidadeExemplo],
        erros: { 400: msg400(), 404: msg404('Cadastro de fidelidade não encontrado.') }
      })
    },
    '/api/fidelidade/{id_cliente}/consentimento': {
      patch: operacao('Fidelidade', 'Alterar consentimento', {
        parameters: [{ ...bigintPath, name: 'id_cliente' }],
        body: { consentimento: true }, bodySchema: ref('Consentimento'),
        responseSchema: ref('Fidelidade'), responseExample: { ...fidelidadeExemplo, consentimento: true, data_consentimento: '2026-01-01T12:00:00.000Z' },
        erros: { 400: msg400(), 403: 'Administrador, gerente ou atendente.', 404: msg404('Cliente não encontrado.') },
        description: 'Administrador, gerente ou atendente. Envie false para retirar o consentimento.'
      })
    },
    '/api/fidelidade/{id_cliente}/resgates': {
      post: operacao('Fidelidade', 'Resgatar pontos', {
        parameters: [{ ...bigintPath, name: 'id_cliente' }, chaveResgate],
        status: 201, body: { pontos: 1 }, bodySchema: ref('ResgateCreate'),
        responseSchema: ref('ResgateResult'),
        responseExample: {
          fidelidade: { ...fidelidadeExemplo, pontos_saldo: 9 },
          movimentacao: { ...movimentacaoFidelidadeExemplo, pontos: 1 }
        },
        erros: {
          400: msg400(), 403: 'Administrador, gerente ou atendente.',
          404: msg404('Cadastro de fidelidade não encontrado.'),
          409: msg409('Códigos possíveis: CHAVE_IDEMPOTENCIA_CONFLITANTE, CONSENTIMENTO_NECESSARIO, SALDO_INSUFICIENTE.', 'CONSENTIMENTO_NECESSARIO', 'O cliente não autorizou o programa de fidelidade.')
        },
        description: 'Administrador, gerente ou atendente. Exige consentimento e saldo suficiente. Repetir a mesma chave e quantidade retorna o resultado original; quantidade diferente retorna CHAVE_IDEMPOTENCIA_CONFLITANTE.'
      })
    }
  }
};
