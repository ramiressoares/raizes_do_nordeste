const express = require('express');
const pedidosController = require('../controllers/pedidos.controller');
const { authenticate, authorize } = require('../middlewares/auth');
const { errorHandler } = require('../middlewares/errors');

const router = express.Router();
const operar = authorize('ADMINISTRADOR', 'GERENTE', 'ATENDENTE');
const alterarStatus = authorize('ADMINISTRADOR', 'GERENTE', 'ATENDENTE', 'COZINHA');

router.use(authenticate);
router.get('/', pedidosController.listar);
router.post('/', operar, pedidosController.criar);
router.get('/:id', pedidosController.buscarPorId);
router.patch('/:id/status', (req, res, next) => {
  const autorizar = req.body && req.body.status === 'CANCELADO' ? operar : alterarStatus;
  return autorizar(req, res, next);
}, pedidosController.atualizarStatus);
router.delete('/:id', operar, pedidosController.cancelar);
router.use(errorHandler);

module.exports = router;
