const express = require('express');
const estoqueController = require('../controllers/estoque.controller');
const { authenticate, authorize } = require('../middlewares/auth');
const { errorHandler } = require('../middlewares/errors');

const router = express.Router();
const alterar = authorize('ADMINISTRADOR', 'GERENTE');

router.use(authenticate);
router.get('/', estoqueController.listar);
router.post('/', alterar, estoqueController.criar);
router.get('/:id', estoqueController.buscarPorId);
router.patch('/:id', alterar, estoqueController.ajustar);
router.get('/:id/movimentacoes', estoqueController.listarMovimentacoes);
router.post('/:id/movimentacoes', alterar, estoqueController.movimentar);
router.use(errorHandler);

module.exports = router;
