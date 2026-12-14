const express = require('express');
const produtosController = require('../controllers/produtos.controller');
const { authenticate, authorize } = require('../middlewares/auth');
const { errorHandler } = require('../middlewares/errors');

const router = express.Router();
const alterar = authorize('ADMINISTRADOR', 'GERENTE');

router.use(authenticate);
router.get('/', produtosController.listar);
router.get('/:id', produtosController.buscarPorId);
router.post('/', alterar, produtosController.criar);
router.put('/:id', alterar, produtosController.atualizar);
router.delete('/:id', alterar, produtosController.excluir);

router.use(errorHandler);

module.exports = router;
