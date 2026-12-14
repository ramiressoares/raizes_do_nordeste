const express = require('express');
const pagamentosController = require('../controllers/pagamentos.controller');
const { authenticate, authorize } = require('../middlewares/auth');
const { errorHandler } = require('../middlewares/errors');

const router = express.Router();

router.use(authenticate);
router.get('/', pagamentosController.listar);
router.post('/', authorize('ADMINISTRADOR', 'GERENTE', 'ATENDENTE'), pagamentosController.criar);
router.get('/:id', pagamentosController.buscarPorId);
router.patch('/:id/estorno', authorize('ADMINISTRADOR', 'GERENTE'), pagamentosController.estornar);
router.use(errorHandler);

module.exports = router;
