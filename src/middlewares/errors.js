const { ZodError } = require('zod');
const { AppError } = require('../utils/errors');

function errorHandler(error, req, res, next) {
  if (error instanceof ZodError) {
    return res.status(400).json({
      erro: { codigo: 'VALIDACAO', mensagem: 'Dados inválidos.', detalhes: error.issues.map(({ path, message }) => ({ campo: path.join('.'), mensagem: message })) }
    });
  }
  if (error instanceof AppError) {
    return res.status(error.status).json({ erro: { codigo: error.code, mensagem: error.message, ...(error.details && { detalhes: error.details }) } });
  }
  if (error.type === 'entity.parse.failed') {
    return res.status(400).json({ erro: { codigo: 'JSON_INVALIDO', mensagem: 'Corpo JSON inválido.' } });
  }
  if (error.type === 'entity.too.large') {
    return res.status(413).json({ erro: { codigo: 'CORPO_MUITO_GRANDE', mensagem: 'Corpo da requisição muito grande.' } });
  }
  if (['23505', '23503', '23514'].includes(error.code)) {
    return res.status(409).json({ erro: { codigo: 'CONFLITO', mensagem: 'A operação viola uma restrição de dados ou relacionamento.' } });
  }
  console.error('Erro interno:', {
    message: error.message,
    code: error.code,
    query: error.query
  });
  return res.status(500).json({ erro: { codigo: 'ERRO_INTERNO', mensagem: 'Erro interno do servidor.' } });
}

module.exports = { errorHandler };
