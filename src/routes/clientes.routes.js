const express = require('express');
const clientesController = require('../controllers/clientes.controller');
const { authenticate, authorize } = require('../middlewares/auth');
const { errorHandler } = require('../middlewares/errors');

const router = express.Router();
const alterar = authorize('ADMINISTRADOR', 'GERENTE', 'ATENDENTE');
const excluir = authorize('ADMINISTRADOR', 'GERENTE');

router.use(authenticate);
router.get('/', clientesController.listar);

router.get('/:id', clientesController.buscarPorId, errorHandler);

router.post('/', alterar, clientesController.criar);

router.put('/:id', alterar, clientesController.atualizar, errorHandler);

router.patch('/:id', alterar, clientesController.desativar);

router.delete('/:id', excluir, clientesController.excluir, errorHandler);

router.use(errorHandler);

module.exports = router;
