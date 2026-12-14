const express = require('express');
const swaggerUi = require('swagger-ui-express');
const openapi = require('../config/openapi');
const clientesRoutes = require('./clientes.routes');
const produtosRoutes = require('./produtos.routes');
const authRoutes = require('./auth.routes');
const usuariosRoutes = require('./usuarios.routes');
const unidadesRoutes = require('./unidades.routes');
const pedidosRoutes = require('./pedidos.routes');
const estoqueRoutes = require('./estoque.routes');
const pagamentosRoutes = require('./pagamentos.routes');
const promocoesRoutes = require('./promocoes.routes');
const fidelidadeRoutes = require('./fidelidade.routes');
const { authenticate } = require('../middlewares/auth');
const { errorHandler } = require('../middlewares/errors');

const router = express.Router();

router.get('/api-docs.json', (req, res) => res.json(openapi));
router.use('/api-docs', swaggerUi.serve, swaggerUi.setup(openapi));

router.get('/health', (req, res) => {
    res.status(200).json({
        status: 'OK',
        mensagem: 'API Raízes do Nordeste funcionando!'
    });
});

router.post('/api/clientes/teste', authenticate, (req, res) => {
    const cliente = req.body;

    res.status(201).json({
        mensagem: 'Cliente recebido com sucesso!',
        dados: cliente
    });
}, errorHandler);

router.use('/api/clientes', clientesRoutes);
router.use('/api/produtos', produtosRoutes);
router.use('/api/auth', authRoutes);
router.use('/api/usuarios', usuariosRoutes);
router.use('/api/unidades', unidadesRoutes);
router.use('/api/pedidos', pedidosRoutes);
router.use('/api/estoque', estoqueRoutes);
router.use('/api/pagamentos', pagamentosRoutes);
router.use('/api/promocoes', promocoesRoutes);
router.use('/api/fidelidade', fidelidadeRoutes);

module.exports = router;
