const express = require('express');
const controller = require('../controllers/promocoes.controller');
const { authenticate, authorize } = require('../middlewares/auth');
const { errorHandler } = require('../middlewares/errors');

const router = express.Router();
const alterar = authorize('ADMINISTRADOR', 'GERENTE');

router.use(authenticate);
router.get('/preco/:id_produto', controller.consultarPreco);
router.get('/', controller.listar);
router.post('/', alterar, controller.criar);
router.get('/:id', controller.buscarPorId);
router.put('/:id', alterar, controller.atualizar);
router.delete('/:id', alterar, controller.desativar);
router.get('/:id/produtos', controller.listarProdutos);
router.post('/:id/produtos', alterar, controller.associarProduto);
router.patch('/:id/produtos/:id_associacao', alterar, controller.alterarAssociacao);
router.use(errorHandler);

module.exports = router;
