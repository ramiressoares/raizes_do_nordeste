const express = require('express');
const controller = require('../controllers/fidelidade.controller');
const { authenticate, authorize } = require('../middlewares/auth');
const { errorHandler } = require('../middlewares/errors');

const router = express.Router();
const alterar = authorize('ADMINISTRADOR', 'GERENTE', 'ATENDENTE');

router.use(authenticate);
router.get('/:id_cliente', controller.consultar);
router.get('/:id_cliente/movimentacoes', controller.listarMovimentacoes);
router.patch('/:id_cliente/consentimento', alterar, controller.consentir);
router.post('/:id_cliente/resgates', alterar, controller.resgatar);
router.use(errorHandler);

module.exports = router;
