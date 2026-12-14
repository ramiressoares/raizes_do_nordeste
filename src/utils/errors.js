class AppError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

function notFound(message = 'Registro não encontrado.') {
  return new AppError(404, 'NAO_ENCONTRADO', message);
}

module.exports = { AppError, notFound };
