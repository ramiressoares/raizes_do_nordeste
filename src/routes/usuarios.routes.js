const { Router } = require('express');
const controller = require('../controllers/usuarios.controller');
const { authenticate, authorize } = require('../middlewares/auth');
const { errorHandler } = require('../middlewares/errors');

const router = Router();
router.use(authenticate, authorize('ADMINISTRADOR'));
router.get('/', controller.listar);
router.get('/:id', controller.buscarPorId);
router.post('/', controller.criar);
router.put('/:id', controller.substituir);
router.patch('/:id', controller.atualizar);
router.delete('/:id', controller.desativar);
router.use(errorHandler);

module.exports = router;
