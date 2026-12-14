# Autenticação e usuários

## Rotas

- `POST /api/auth/login`: recebe `email` e `senha`; retorna `token` e dados básicos do usuário.
- `GET /api/usuarios`: lista usuários; aceita `pagina` e `limite` (padrões: 1 e 50, limite máximo: 100).
- `GET /api/usuarios/:id`: consulta um usuário.
- `POST /api/usuarios`: recebe `nome`, `email`, `senha`, `id_unidade`, `perfil` e `ativo`.
- `PUT /api/usuarios/:id`: substitui `nome`, `email`, `id_unidade`, `perfil` e `ativo`, todos obrigatórios. `senha` é opcional; se omitida, a senha atual é mantida.
- `PATCH /api/usuarios/:id`: atualiza um ou mais desses campos; para desativar, use `{"ativo": false}`.
- `DELETE /api/usuarios/:id`: desativa o usuário sem removê-lo; retorna 204, inclusive se já estiver inativo.

As rotas de usuários exigem `Authorization: Bearer <token>` e perfil `ADMINISTRADOR`. Perfis aceitos: `ADMINISTRADOR`, `GERENTE`, `ATENDENTE` e `COZINHA`. Somente administradores podem ter `id_unidade` nulo. IDs podem ser strings decimais positivas no intervalo `bigint` do PostgreSQL ou números inteiros seguros. Um administrador não pode alterar seu próprio perfil ou estado.

Senhas devem ter ao menos 10 caracteres e no máximo 72 bytes UTF-8. São armazenadas com bcrypt e nunca são retornadas. O login usa `JWT_SECRET` e `JWT_EXPIRES_IN` já configurados. Um token é recusado quando o usuário é desativado; a troca de senha não revoga tokens já emitidos, que permanecem válidos até a expiração.

## Administrador inicial

O comando existente `npm run admin` lê `ADMIN_NOME`, `ADMIN_EMAIL` e `ADMIN_SENHA` do ambiente e cria o primeiro administrador se ainda não houver um. Não informe senhas em arquivos de código ou no histórico de comandos. A execução requer permissões no banco.

## Limitações do banco atual

- A conexão precisa de `SELECT`, `INSERT` e `UPDATE` em `public.usuarios` e `USAGE` em `public.usuarios_id_usuario_seq`; essas permissões não são concedidas pela aplicação.
- O cadastro e a atualização serializam verificações de e-mail entre operações deste módulo. Sem índice único de `lower(email)` no banco, outras aplicações podem criar duplicatas. O login recusa e-mails que já estejam duplicados.
- As rotas de clientes exigem autenticação; as de produtos não foram protegidas por este módulo.
