const app = require('./app');
const { getPool } = require('./config/db');

const PORT = 3000;

async function startServer() {
  try {
    await getPool().query('SELECT 1');

    console.log('Banco de dados conectado com sucesso!');

    app.listen(PORT, () => {
      console.log(`Servidor rodando na porta ${PORT}`);
    });
  } catch (error) {
    console.error('Erro ao conectar ao banco:', error.message);
    process.exit(1);
  }
}

startServer();