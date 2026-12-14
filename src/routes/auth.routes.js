const { Router } = require('express');
const controller = require('../controllers/auth.controller');
const { errorHandler } = require('../middlewares/errors');

const router = Router();
router.post('/login', controller.login);
router.use(errorHandler);

module.exports = router;
