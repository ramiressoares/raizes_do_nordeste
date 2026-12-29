const id = (name = 'id') => ({
  name, in: 'path', required: true,
  description: 'Identificador positivo; pode ser enviado como string decimal.',
  schema: { type: 'string', example: '1' }
});
const idProduto = {
  ...id(),
  description: 'Identificador inteiro positivo de produto, até 2147483647.'
};
const paginacao = [
  { name: 'pagina', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 100000, default: 1 } },
  { name: 'limite', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 100, default: 50 } }
];
const chaveResgate = {
  name: 'Idempotency-Key', in: 'header', required: true,
  description: 'Chave única por resgate; reutilize-a na mesma solicitação. Após remover espaços nas extremidades, deve ter de 1 a 128 caracteres.',
  schema: { type: 'string', pattern: '\\S', example: 'resgate-exemplo-1' }
};

function operacao(tag, summary, options = {}) {
  const { status = 200, body, bodySchema, parameters = [], publico = false, credenciais = false, conflito = false, exemplos, description = '' } = options;
  const responses = {
    [status]: { description: status === 201 ? 'Criado.' : status === 204 ? 'Operação concluída sem conteúdo.' : 'Operação concluída.' },
    500: { description: 'Erro interno.' }
  };
  if (tag !== 'Sistema') responses[400] = { description: 'Dados ou parâmetros inválidos.' };
  if (!publico || credenciais) responses[401] = { description: publico ? 'Credenciais inválidas.' : 'Token ausente ou inválido.' };
  if (!publico) responses[403] = { description: 'Perfil ou unidade sem permissão, quando aplicável.' };
  if (parameters.some((parametro) => parametro.in === 'path')) responses[404] = { description: 'Registro não encontrado.' };
  if (conflito) responses[409] = { description: 'Conflito ou operação não permitida no estado atual.' };
  if (exemplos) responses[status].content = { 'application/json': { example: exemplos } };
  return {
    tags: [tag], summary, ...(description && { description }),
    ...(publico && { security: [] }),
    ...(parameters.length && { parameters }),
    ...(body && {
      requestBody: {
        required: true,
        content: { 'application/json': { schema: bodySchema || { type: 'object' }, example: body } }
      }
    }),
    responses
  };
}

const cliente = { nome: 'Cliente Exemplo', email: 'cliente@example.com', telefone: '81999990000' };
const produto = { nome: 'Produto Exemplo', descricao: 'Descrição', preco: 12.5, ativo: true };
const unidade = {
  ativo: true, cep: null, cidade: 'Recife', cnpj: null, estado: 'PE',
  logradouro: null, nome: 'Matriz', numero: null, telefone: null
};
const usuario = { nome: 'Usuário Exemplo', email: 'usuario@example.com', senha: 'senha-exemplo-123', id_unidade: '1', perfil: 'ATENDENTE', ativo: true };
const promocao = {
  nome_promocao: 'Promoção Exemplo', descricao: null, tipo_desconto: 'PERCENTUAL',
  valor_desconto: 10, data_inicio: '2026-01-01T00:00:00Z', data_fim: '2099-01-01T00:00:00Z', ativa: true
};
const pedido = {
  id_cliente: '1', id_unidade: '1', canal_pedido: 'WEB',
  itens: [{ id_produto: '1', quantidade: 1, preco_unitario: 12.5 }]
};

module.exports = {
  openapi: '3.0.3',
  info: { title: 'API Raízes do Nordeste', version: '1.0.0', description: 'API REST para gestão de uma rede de lanchonetes.' },
  servers: [{ url: '/' }],
  components: {
    securitySchemes: { bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' } }
  },
  security: [{ bearerAuth: [] }],
  paths: {
    '/health': {
      get: operacao('Sistema', 'Verificar disponibilidade', {
        publico: true, exemplos: { status: 'OK', mensagem: 'API Raízes do Nordeste funcionando!' }
      })
    },
    '/api/auth/login': {
      post: operacao('Autenticação', 'Autenticar usuário', {
        publico: true, credenciais: true, body: { email: 'usuario@example.com', senha: 'senha-exemplo-123' },
        exemplos: { token: '<JWT>', usuario: { id_usuario: '1', nome: 'Usuário Exemplo', email: 'usuario@example.com', perfil: 'ADMINISTRADOR', id_unidade: null } }
      })
    },
    '/api/clientes/teste': {
      post: operacao('Clientes', 'Retornar dados de teste recebidos', { status: 201, body: { nome: 'Exemplo' } })
    },
    '/api/clientes': {
      get: operacao('Clientes', 'Listar clientes'),
      post: operacao('Clientes', 'Cadastrar cliente', { status: 201, body: cliente, conflito: true, description: 'Administrador, gerente ou atendente.' })
    },
    '/api/clientes/{id}': {
      get: operacao('Clientes', 'Consultar cliente', { parameters: [id()] }),
      put: operacao('Clientes', 'Atualizar cliente', { parameters: [id()], body: cliente, conflito: true, description: 'Administrador, gerente ou atendente.' }),
      patch: operacao('Clientes', 'Desativar cliente', { parameters: [id()], body: { ativo: false }, description: 'Administrador, gerente ou atendente.' }),
      delete: operacao('Clientes', 'Excluir cliente elegível', { parameters: [id()], status: 204, conflito: true, description: 'Administrador ou gerente. Histórico ou saldo de fidelidade impede exclusão após a migration 004.' })
    },
    '/api/produtos': {
      get: operacao('Produtos', 'Listar produtos'),
      post: operacao('Produtos', 'Cadastrar produto', { status: 201, body: produto, description: 'Administrador ou gerente.' })
    },
    '/api/produtos/{id}': {
      get: operacao('Produtos', 'Consultar produto', { parameters: [idProduto] }),
      put: operacao('Produtos', 'Substituir produto', { parameters: [idProduto], body: produto, description: 'Administrador ou gerente.' }),
      delete: operacao('Produtos', 'Excluir produto', { parameters: [idProduto], status: 204, conflito: true, description: 'Administrador ou gerente.' })
    },
    '/api/unidades': {
      get: operacao('Unidades', 'Listar unidades'),
      post: operacao('Unidades', 'Cadastrar unidade', { status: 201, body: { ativo: true, nome: 'Matriz' }, description: 'Somente administrador.' })
    },
    '/api/unidades/{id}': {
      get: operacao('Unidades', 'Consultar unidade', { parameters: [id()] }),
      put: operacao('Unidades', 'Substituir unidade', { parameters: [id()], body: unidade, description: 'Somente administrador.' }),
      patch: operacao('Unidades', 'Desativar unidade', { parameters: [id()], body: { ativo: false }, description: 'Somente administrador.' })
    },
    '/api/usuarios': {
      get: operacao('Usuários', 'Listar usuários', { parameters: paginacao, description: 'Somente administrador.' }),
      post: operacao('Usuários', 'Cadastrar usuário', { status: 201, body: usuario, conflito: true, description: 'Somente administrador.' })
    },
    '/api/usuarios/{id}': {
      get: operacao('Usuários', 'Consultar usuário', { parameters: [id()], description: 'Somente administrador.' }),
      put: operacao('Usuários', 'Substituir usuário', { parameters: [id()], body: usuario, description: 'Somente administrador; senha é opcional.' }),
      patch: operacao('Usuários', 'Atualizar usuário', { parameters: [id()], body: { ativo: false }, description: 'Somente administrador.' }),
      delete: operacao('Usuários', 'Desativar usuário', { parameters: [id()], status: 204, description: 'Somente administrador.' })
    },
    '/api/pedidos': {
      get: operacao('Pedidos', 'Listar pedidos', { parameters: paginacao, description: 'Restrito à unidade do usuário, exceto administrador.' }),
      post: operacao('Pedidos', 'Criar pedido com itens', { status: 201, body: pedido, conflito: true, description: 'Administrador, gerente ou atendente; respeita a unidade.' })
    },
    '/api/pedidos/{id}': {
      get: operacao('Pedidos', 'Consultar pedido e itens', { parameters: [id()] }),
      delete: operacao('Pedidos', 'Cancelar pedido', {
        parameters: [id()], conflito: true,
        description: 'Administrador, gerente ou atendente; respeita a unidade. Devolve a baixa vinculada de pedidos integrados. Pedidos legados sem baixa vinculada são cancelados sem devolução automática; revise eventuais baixas manuais. Histórico integrado ausente ou divergente retorna 409. Requer a migration 006.'
      })
    },
    '/api/pedidos/{id}/status': {
      patch: operacao('Pedidos', 'Alterar status do pedido', {
        parameters: [id()], body: { status: 'CONFIRMADO' }, conflito: true,
        description: 'Administrador, gerente, atendente ou cozinha; cancelamento não é permitido para cozinha. Para total positivo, confirmar ou iniciar preparação exige pagamento aprovado cujo valor seja exatamente igual ao total do pedido; total exatamente zero dispensa pagamento. Total negativo, pagamento parcial ou ausência de pagamento aprovado retorna 409. Ao confirmar, baixa os itens do estoque da unidade e retorna 409 se o saldo for insuficiente. Ao cancelar, devolve baixas integradas; pedidos legados sem vínculo não geram devolução automática. Histórico integrado ausente ou divergente retorna 409. Requer a migration 006.'
      })
    },
    '/api/pagamentos': {
      get: operacao('Pagamentos', 'Listar pagamentos', { parameters: paginacao }),
      post: operacao('Pagamentos', 'Registrar pagamento simulado', {
        status: 201, body: { id_pedido: '1', valor_pago: 12.5, forma_pagamento: 'PIX' }, conflito: true,
        description: 'Administrador, gerente ou atendente; valor deve corresponder exatamente ao total do pedido. O pagamento é aprovado integralmente ou rejeitado. A resposta inclui o status e os pontos de fidelidade; sem taxa configurada ou consentimento não há acúmulo.'
      })
    },
    '/api/pagamentos/{id}': {
      get: operacao('Pagamentos', 'Consultar pagamento', { parameters: [id()] })
    },
    '/api/pagamentos/{id}/estorno': {
      patch: operacao('Pagamentos', 'Estornar pagamento simulado', { parameters: [id()], conflito: true, description: 'Administrador ou gerente; respeita a unidade e o estado do pedido.' })
    },
    '/api/estoque': {
      get: operacao('Estoque', 'Listar estoques', { parameters: paginacao }),
      post: operacao('Estoque', 'Criar estoque', {
        status: 201, body: { id_unidade: '1', id_produto: '1', quantidade_minima: 5 }, description: 'Administrador ou gerente.'
      })
    },
    '/api/estoque/{id}': {
      get: operacao('Estoque', 'Consultar estoque', { parameters: [id()] }),
      patch: operacao('Estoque', 'Ajustar estoque', {
        parameters: [id()], body: { quantidade_atual: 10, motivo: 'Contagem' }, description: 'Administrador ou gerente.'
      })
    },
    '/api/estoque/{id}/movimentacoes': {
      get: operacao('Estoque', 'Listar movimentações', { parameters: [id(), ...paginacao] }),
      post: operacao('Estoque', 'Registrar movimentação', {
        parameters: [id()], status: 201, body: { tipo_movimentacao: 'ENTRADA', quantidade: 5, motivo: 'Reposição' },
        description: 'Administrador ou gerente.'
      })
    },
    '/api/promocoes': {
      get: operacao('Promoções', 'Listar promoções', { parameters: paginacao }),
      post: operacao('Promoções', 'Cadastrar promoção', { status: 201, body: promocao, description: 'Administrador ou gerente.' })
    },
    '/api/promocoes/{id}': {
      get: operacao('Promoções', 'Consultar promoção', { parameters: [id()] }),
      put: operacao('Promoções', 'Substituir promoção', { parameters: [id()], body: promocao, description: 'Administrador ou gerente.' }),
      delete: operacao('Promoções', 'Desativar promoção', { parameters: [id()], description: 'Administrador ou gerente.' })
    },
    '/api/promocoes/preco/{id_produto}': {
      get: operacao('Promoções', 'Consultar preço promocional', { parameters: [id('id_produto')] })
    },
    '/api/promocoes/{id}/produtos': {
      get: operacao('Promoções', 'Listar produtos associados', { parameters: [id(), ...paginacao] }),
      post: operacao('Promoções', 'Associar produto', {
        parameters: [id()], status: 201, body: { id_produto: '1' }, conflito: true, description: 'Administrador ou gerente.'
      })
    },
    '/api/promocoes/{id}/produtos/{id_associacao}': {
      patch: operacao('Promoções', 'Alterar associação', {
        parameters: [id(), id('id_associacao')], body: { ativo: false }, conflito: true, description: 'Administrador ou gerente.'
      })
    },
    '/api/fidelidade/{id_cliente}': {
      get: operacao('Fidelidade', 'Consultar saldo e consentimento', { parameters: [id('id_cliente')] })
    },
    '/api/fidelidade/{id_cliente}/movimentacoes': {
      get: operacao('Fidelidade', 'Listar movimentações', { parameters: [id('id_cliente'), ...paginacao] })
    },
    '/api/fidelidade/{id_cliente}/consentimento': {
      patch: operacao('Fidelidade', 'Alterar consentimento', {
        parameters: [id('id_cliente')], body: { consentimento: true },
        bodySchema: { type: 'object', additionalProperties: false, required: ['consentimento'], properties: { consentimento: { type: 'boolean' } } },
        description: 'Administrador, gerente ou atendente. Envie false para retirar o consentimento.'
      })
    },
    '/api/fidelidade/{id_cliente}/resgates': {
      post: operacao('Fidelidade', 'Resgatar pontos', {
        parameters: [id('id_cliente'), chaveResgate], status: 201, body: { pontos: 1 }, conflito: true,
        bodySchema: { type: 'object', additionalProperties: false, required: ['pontos'], properties: { pontos: { type: 'integer', minimum: 1, maximum: 2147483647 } } },
        description: 'Administrador, gerente ou atendente. Exige consentimento e saldo suficiente. Uma repetição com a mesma chave e quantidade retorna o resultado original; quantidade diferente retorna 409.'
      })
    }
  }
};
