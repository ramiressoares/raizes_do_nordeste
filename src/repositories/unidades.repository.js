const { getPool } = require('../config/db');

const colunas = 'id_unidade, ativo, cep, cidade, cnpj, estado, logradouro, nome, numero, telefone';
const camposMutaveis = ['ativo', 'cep', 'cidade', 'cnpj', 'estado', 'logradouro', 'nome', 'numero', 'telefone'];

async function listar() {
  const result = await getPool().query(
    `SELECT ${colunas} FROM public.unidades ORDER BY id_unidade DESC`
  );
  return result.rows;
}

async function buscarPorId(id) {
  const result = await getPool().query(
    `SELECT ${colunas} FROM public.unidades WHERE id_unidade = $1`,
    [id]
  );
  return result.rows[0];
}

async function criar(unidade) {
  const campos = camposMutaveis.filter((campo) => unidade[campo] !== undefined);
  const placeholders = campos.map((_, index) => `$${index + 1}`).join(', ');
  const result = await getPool().query(
    `INSERT INTO public.unidades (id_unidade, ${campos.join(', ')})
     VALUES (nextval('public.unidades_id_unidade_seq'), ${placeholders})
     RETURNING ${colunas}`,
    campos.map((campo) => unidade[campo])
  );
  return result.rows[0];
}

async function atualizar(id, unidade) {
  const valores = camposMutaveis.map((campo) => unidade[campo]);
  const definicoes = camposMutaveis.map((campo, index) => `${campo} = $${index + 1}`).join(', ');
  const result = await getPool().query(
    `UPDATE public.unidades SET ${definicoes}
     WHERE id_unidade = $${camposMutaveis.length + 1}
     RETURNING ${colunas}`,
    [...valores, id]
  );
  return result.rows[0];
}

async function desativar(id) {
  const result = await getPool().query(
    `UPDATE public.unidades SET ativo = $1 WHERE id_unidade = $2 RETURNING ${colunas}`,
    [false, id]
  );
  return result.rows[0];
}

module.exports = { listar, buscarPorId, criar, atualizar, desativar };
