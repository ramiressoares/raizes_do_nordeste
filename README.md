# Raízes do Nordeste

API REST para gestão de clientes, produtos, unidades, pedidos, pagamentos simulados, estoque, promoções, usuários e fidelidade.

## Tecnologias e requisitos

- Node.js 22 e npm.
- PostgreSQL com o esquema compatível com as migrations do projeto.
- Express, `pg`, Zod, JWT e Swagger UI.

## Instalação e configuração

1. Instale as dependências com `npm install`.
2. Se ainda não houver `.env`, copie `.env.example` para `.env` e configure `DATABASE_URL`, `JWT_SECRET` e `JWT_EXPIRES_IN`. Preserve configurações existentes, use um segredo aleatório com pelo menos 32 caracteres e não publique credenciais.
3. Configure `FIDELIDADE_PONTOS_POR_REAL` se desejar ativar o acúmulo de pontos nos pagamentos.

O exemplo de `DATABASE_URL` é ilustrativo. O executor de migrations aceita somente o banco chamado `raizes_do_nordeste_teste`; não altere conexões existentes sem autorização. Esse banco já possui tabelas e dados: **não execute a migration 001 diretamente nele**. A implantação não foi confirmada nesta revisão. Consulte [STATUS_PROJETO.md](docs/STATUS_PROJETO.md) para linha de base, pré-requisitos, ordem e recuperação. Não recrie o banco nem as tabelas existentes.

## Estrutura e funcionalidades

- `src/routes`, `controllers`, `services` e `repositories`: API em camadas; `src/config` contém configuração e OpenAPI.
- `migrations`: estrutura e evoluções SQL; `scripts`: executor e criação inicial de administrador.
- `test`: testes automatizados; `docs`: status técnico e autenticação.
- Módulos: autenticação e usuários, unidades, clientes, produtos, pedidos, estoque, pagamentos simulados, promoções e fidelidade.
- A fidelidade exige consentimento para acumular e resgatar pontos; o resgate exige `Idempotency-Key`. Com taxa `0.1`, cada R$ 10,00 pagos equivalem a um ponto, considerando o arredondamento por pagamento.

## Pedidos e estoque

Pedidos são criados como `PENDENTE` sem baixa de estoque. Para confirmar um pedido com total acima de R$ 0,00, é necessário registrar antes um pagamento aprovado cujo valor seja exatamente igual ao total efetivo; total exatamente R$ 0,00 dispensa pagamento, e total negativo é rejeitado. Confirmar exige estoque suficiente e baixa os itens uma única vez, na mesma transação da mudança de status. Iniciar a preparação também exige pagamento aprovado pelo valor exato do pedido quando o total for positivo. Cancelar um pedido confirmado devolve as baixas vinculadas; cancelar um pedido pendente não movimenta estoque. A integração requer a migration `006_pedidos_estoque.sql`, ainda não aplicada nesta revisão.

Pedidos legados sem baixa integrada nem movimentações vinculadas podem ser cancelados sem devolver estoque automaticamente. Isso não prova que nunca houve baixa manual: revise esses casos antes da implantação. Pedidos integrados com histórico ausente ou divergente retornam 409. A migration não reconstrói histórico nem ajusta saldos.

A 006 foi preparada para execução após a linha de base 001 e as migrations pendentes 002–005. Antes de aplicá-la, verifique se uma versão anterior da 006 já foi registrada: o executor não confere o conteúdo das migrations posteriores à 001. Se já houver registro, interrompa e planeje uma adaptação separada; não altere o histórico para contornar o problema.

## Iniciar e autenticar

Após implantar e validar o esquema autorizado, execute `npm start`. A inicialização consulta o PostgreSQL, e a API escuta na porta **3000**, independentemente do valor de `PORT` no `.env`; a porta deve estar livre.

Faça login em `POST /api/auth/login` com um usuário ativo e envie o token retornado em `Authorization: Bearer <token>` nas rotas protegidas. Produtos e unidades também exigem JWT; as operações administrativas respeitam os perfis existentes. A criação inicial de administrador por `npm run admin` grava no banco e requer `ADMIN_NOME`, `ADMIN_EMAIL` e `ADMIN_SENHA`; execute-a somente com autorização e configuração adequada.

## Swagger/OpenAPI

Com a API em execução, acesse `http://localhost:3000/api-docs/`. A especificação JSON está em `http://localhost:3000/api-docs.json`. Use **Authorize** na interface para informar o JWT obtido no login.

## Testes

Execute `npm test`. Os testes habituais usam dependências simuladas. Os testes opcionais de integração de promoções e fidelidade fazem escritas e só são habilitados com suas variáveis específicas de URL e permissão; para garantir que permaneçam desativados no PowerShell:

```powershell
$env:PROMO_TEST_ALLOW_DB_WRITES = '0'
$env:FIDELIDADE_TEST_ALLOW_DB_WRITES = '0'
npm test
```

Uma validação com PostgreSQL real exige banco isolado e autorização; nunca execute os testes que gravam dados contra o banco existente.
