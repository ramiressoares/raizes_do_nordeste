const { z } = require('zod');
const pedidosRepository = require('../repositories/pedidos.repository');
const estoqueRepository = require('../repositories/estoque.repository');
const pagamentosRepository = require('../repositories/pagamentos.repository');
const promocoesRepository = require('../repositories/promocoes.repository');
const { transaction } = require('../config/db');
const { assertUnit } = require('../middlewares/auth');
const { bigintId, pagination, money } = require('../utils/validation');
const { AppError, notFound } = require('../utils/errors');

const statusPedido = z.enum([
  'PENDENTE',
  'CONFIRMADO',
  'EM_PREPARACAO',
  'PRONTO',
  'SAIU_PARA_ENTREGA',
  'ENTREGUE',
  'CANCELADO'
]);
const atualizacaoStatusSchema = z.strictObject({ status: statusPedido });
const pedidoCriacaoSchema = z.strictObject({
  id_cliente: bigintId.nullable().optional(),
  id_unidade: bigintId,
  canal_pedido: z.enum(['APP', 'WEB', 'TOTEM', 'BALCAO']),
  observacoes: z.string().nullable().optional(),
  itens: z.array(z.strictObject({
    id_produto: bigintId,
    quantidade: z.number().int().min(1).max(2147483647),
    preco_unitario: money
  })).min(1)
}).superRefine((pedido, ctx) => {
  const produtos = new Set();
  for (const [index, item] of pedido.itens.entries()) {
    if (produtos.has(item.id_produto)) {
      ctx.addIssue({ code: 'custom', path: ['itens', index, 'id_produto'], message: 'Produto duplicado no pedido.' });
    }
    produtos.add(item.id_produto);
  }
});

function valorDecimal(centavos) {
  return `${centavos / 100n}.${String(centavos % 100n).padStart(2, '0')}`;
}

function valorEmCentavos(valor) {
  if (typeof valor !== 'string' || !/^-?\d+(?:\.\d{1,2})?$/.test(valor)) {
    throw new AppError(409, 'TOTAL_PEDIDO_INVALIDO', 'O total do pedido é inválido.');
  }
  const negativo = valor.startsWith('-');
  const [reais, centavos = ''] = (negativo ? valor.slice(1) : valor).split('.');
  const total = BigInt(reais) * 100n + BigInt(centavos.padEnd(2, '0'));
  return negativo ? -total : total;
}

const transicoesPermitidas = {
  PENDENTE: ['CONFIRMADO', 'CANCELADO'],
  CONFIRMADO: ['EM_PREPARACAO', 'CANCELADO'],
  EM_PREPARACAO: ['PRONTO'],
  PRONTO: ['SAIU_PARA_ENTREGA'],
  SAIU_PARA_ENTREGA: ['ENTREGUE'],
  ENTREGUE: [],
  CANCELADO: []
};

function escopoUnidade(usuario) {
  if (usuario.perfil === 'ADMINISTRADOR') return null;
  assertUnit(usuario, usuario.id_unidade);
  return usuario.id_unidade;
}

function validarTransicao(statusAtual, proximoStatus) {
  if (!transicoesPermitidas[statusAtual]?.includes(proximoStatus)) {
    throw new AppError(409, 'TRANSICAO_STATUS_INVALIDA', `Transição de ${statusAtual} para ${proximoStatus} não permitida.`);
  }
}

async function listar(query, usuario) {
  const parametros = pagination.parse(query);
  return pedidosRepository.listar({
    ...parametros,
    id_unidade: escopoUnidade(usuario)
  });
}

async function criar(input, usuario) {
  const pedido = pedidoCriacaoSchema.parse(input);
  assertUnit(usuario, pedido.id_unidade);
  return transaction(async (client) => {
    const precos = await promocoesRepository.consultarPrecos(pedido.itens.map((item) => item.id_produto), client);
    const precosPorProduto = new Map(precos.map((preco) => [preco.id_produto, preco]));
    let total = 0n;
    const itens = pedido.itens.map((item) => {
      const preco = precosPorProduto.get(item.id_produto);
      if (!preco) {
        throw new AppError(409, 'CONFLITO', 'Produto do pedido não encontrado.');
      }
      const promocional = preco.id_promocao !== null;
      const precoOriginal = promocional ? preco.preco_original : item.preco_unitario;
      const precoFinal = promocional ? preco.preco_com_desconto : item.preco_unitario;
      const subtotal = BigInt(Math.round(Number(precoFinal) * 100)) * BigInt(item.quantidade);
      total += subtotal;
      return {
        ...item,
        preco_original: precoOriginal,
        percentual_desconto: promocional ? preco.valor_desconto : '0.00',
        preco_unitario: precoFinal,
        subtotal: valorDecimal(subtotal)
      };
    });
    if (total > 9999999999n) {
      throw new AppError(400, 'VALIDACAO', 'Valor total excede o limite permitido.');
    }
    const criado = await pedidosRepository.criar({
      ...pedido,
      id_cliente: pedido.id_cliente ?? null,
      observacoes: pedido.observacoes ?? null,
      valor_total: valorDecimal(total)
    }, client);
    const itensCriados = [];
    for (const item of itens) {
      itensCriados.push(await pedidosRepository.criarItem(criado.id_pedido, item, client));
    }
    return { ...criado, itens: itensCriados };
  });
}

async function buscarPorId(rawId, usuario) {
  const id = bigintId.parse(rawId);
  const pedido = await pedidosRepository.buscarPorId(id);
  if (!pedido) throw notFound('Pedido não encontrado.');
  assertUnit(usuario, pedido.id_unidade);
  const itens = await pedidosRepository.listarItens(id);
  return { ...pedido, itens };
}

async function movimentarEstoquePedido(pedido, tipo, client) {
  const movimentacoes = await estoqueRepository.listarMovimentacoesPedido(pedido.id_pedido, client);
  if (tipo === 'ENTRADA' && movimentacoes.length === 0) {
    throw new AppError(409, 'HISTORICO_ESTOQUE_INDISPONIVEL', 'Não há baixa vinculada ao pedido; revise o estoque antes do cancelamento.');
  }
  if (tipo === 'SAIDA' && movimentacoes.length > 0) {
    throw new AppError(409, 'HISTORICO_ESTOQUE_INVALIDO', 'O pedido já possui movimentações de estoque.');
  }
  const itens = await pedidosRepository.listarItens(pedido.id_pedido, client);
  if (itens.length === 0) {
    throw new AppError(409, 'PEDIDO_SEM_ITENS', 'O pedido não possui itens para movimentar o estoque.');
  }
  const estoques = await estoqueRepository.bloquearPorProdutos(
    pedido.id_unidade, itens.map((item) => item.id_produto), client
  );
  const porProduto = new Map(estoques.map((estoque) => [estoque.id_produto, estoque]));
  if (tipo === 'ENTRADA') {
    const saidas = new Map(movimentacoes.map((movimentacao) => [movimentacao.id_produto, movimentacao]));
    if (movimentacoes.length !== itens.length || saidas.size !== itens.length
        || movimentacoes.some((m) => m.tipo_movimentacao !== 'SAIDA' || m.id_unidade !== pedido.id_unidade)
        || itens.some((item) => {
          const saida = saidas.get(item.id_produto);
          const estoque = porProduto.get(item.id_produto);
          return !saida || !estoque || saida.quantidade !== item.quantidade || saida.id_estoque !== estoque.id_estoque;
        })) {
      throw new AppError(409, 'HISTORICO_ESTOQUE_INVALIDO', 'As movimentações de estoque não correspondem aos itens do pedido.');
    }
  }
  for (const item of itens) {
    const estoque = porProduto.get(item.id_produto);
    if (!estoque) {
      throw new AppError(409, 'ESTOQUE_INSUFICIENTE', 'Não há estoque cadastrado para todos os produtos do pedido.');
    }
    const quantidadeAtual = estoque.quantidade_atual + (tipo === 'SAIDA' ? -item.quantidade : item.quantidade);
    if (quantidadeAtual < 0) throw new AppError(409, 'ESTOQUE_INSUFICIENTE', 'Estoque insuficiente para confirmar o pedido.');
    if (quantidadeAtual > 2147483647) {
      throw new AppError(409, 'QUANTIDADE_INVALIDA', 'A devolução excede o limite do estoque.');
    }
    await estoqueRepository.atualizar(estoque.id_estoque, quantidadeAtual, estoque.quantidade_minima, client);
    await estoqueRepository.criarMovimentacaoPedido(estoque.id_estoque, pedido.id_pedido, {
      tipo_movimentacao: tipo, quantidade: item.quantidade,
      motivo: `${tipo === 'SAIDA' ? 'Confirmação' : 'Cancelamento'} do pedido ${pedido.id_pedido}`
    }, client);
  }
}

async function alterarStatus(rawId, rawStatus, usuario) {
  const id = bigintId.parse(rawId);
  const { status } = atualizacaoStatusSchema.parse(rawStatus);

  return transaction(async (client) => {
    const pedido = await pedidosRepository.buscarPorId(id, client, true, true);
    if (!pedido) throw notFound('Pedido não encontrado.');
    assertUnit(usuario, pedido.id_unidade);
    validarTransicao(pedido.status, status);
    if (status === 'CONFIRMADO' || status === 'EM_PREPARACAO') {
      const total = valorEmCentavos(pedido.valor_total);
      if (total < 0n) {
        throw new AppError(409, 'TOTAL_PEDIDO_INVALIDO', 'O total do pedido não pode ser negativo.');
      }
      if (total > 0n && !await pagamentosRepository.existeAprovado(id, client, pedido.valor_total)) {
        throw new AppError(409, 'PAGAMENTO_NAO_APROVADO', 'O pedido exige pagamento integral aprovado antes desta transição.');
      }
    }
    if (status === 'CANCELADO' && await pagamentosRepository.existeAprovado(id, client)) {
      throw new AppError(409, 'PAGAMENTO_APROVADO', 'Estorne o pagamento antes de cancelar o pedido.');
    }
    if (['CONFIRMADO', 'CANCELADO'].includes(status)
        && (typeof pedido.estoque_integrado !== 'boolean'
          || (pedido.status === 'PENDENTE' && pedido.estoque_integrado))) {
      throw new AppError(409, 'HISTORICO_ESTOQUE_INVALIDO', 'O controle de estoque do pedido está inconsistente.');
    }
    if (status === 'CONFIRMADO') await movimentarEstoquePedido(pedido, 'SAIDA', client);
    if (status === 'CANCELADO') {
      if (pedido.status === 'CONFIRMADO' && pedido.estoque_integrado) {
        await movimentarEstoquePedido(pedido, 'ENTRADA', client);
      } else if ((await estoqueRepository.listarMovimentacoesPedido(id, client)).length > 0) {
        throw new AppError(409, 'HISTORICO_ESTOQUE_INVALIDO', 'Pedido sem baixa integrada possui movimentações de estoque vinculadas.');
      }
    }
    return pedidosRepository.atualizarStatus(id, status, client);
  });
}

async function cancelar(rawId, usuario) {
  return alterarStatus(rawId, { status: 'CANCELADO' }, usuario);
}

module.exports = { listar, criar, buscarPorId, alterarStatus, cancelar };
