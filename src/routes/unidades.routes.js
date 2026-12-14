const express = require('express');
const unidadesController = require('../controllers/unidades.controller');
const { authenticate, authorize } = require('../middlewares/auth');
const { errorHandler } = require('../middlewares/errors');

const router = express.Router();
const alterar = authorize('ADMINISTRADOR');

router.use(authenticate);
router.get('/', unidadesController.listar);
router.get('/:id', unidadesController.buscarPorId);
router.post('/', alterar, unidadesController.criar);
router.put('/:id', alterar, unidadesController.atualizar);
router.patch('/:id', alterar, unidadesController.desativar);

router.use(errorHandler);

module.exports = router;
