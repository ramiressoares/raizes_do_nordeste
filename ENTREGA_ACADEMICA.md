# Entrega acadêmica — Raízes do Nordeste

## Apresentação e objetivo

O Raízes do Nordeste é um backend de gestão para uma rede de lanchonetes. A API centraliza cadastros, pedidos, estoque, pagamentos simulados, promoções e fidelidade em diferentes unidades.

## Problema

Operações dispersas dificultam o acompanhamento dos pedidos, dos estoques e do relacionamento com clientes. O sistema organiza essas informações e aplica regras de negócio comuns às unidades.

## Tecnologias

- Node.js 22, Express 5 e PostgreSQL.
- `pg` para acesso ao banco, Zod para validação, bcryptjs para senhas e JWT para autenticação.
- Swagger UI e OpenAPI para apresentar os endpoints.

## Arquitetura e organização

A aplicação segue o fluxo **rotas → controllers → services → repositories → PostgreSQL**. Os middlewares tratam autenticação, autorização e erros. Operações que precisam ser atômicas compartilham uma transação de banco.

- `src/`: aplicação, configurações e camadas da API.
- `migrations/`: estrutura inicial e evoluções propostas.
- `scripts/`: executor de migrations e criação inicial de administrador.
- `test/`: testes automatizados.
- `docs/`: estado técnico, procedimento de implantação e autenticação.

## Módulos e funcionalidades

- **Autenticação e usuários:** login com JWT e administração de usuários.
- **Unidades, clientes e produtos:** consultas e operações de cadastro conforme o perfil.
- **Pedidos:** criação com itens, consulta, transições de status e cancelamento.
- **Estoque:** saldos por unidade e produto, ajustes e histórico de movimentações.
- **Pagamentos:** registro e estorno simulados.
- **Promoções:** descontos percentuais, produtos associados e consulta de preço.
- **Fidelidade:** consentimento, saldo, histórico, acúmulo e resgate de pontos.

## Regras de negócio

- Pedidos são criados pendentes e sem baixa de estoque. Para confirmar um pedido com total positivo, exige-se pagamento aprovado cujo valor seja exatamente igual ao total efetivo; total exatamente zero dispensa pagamento e total negativo é rejeitado. A confirmação baixa o estoque na mesma transação, e iniciar a preparação também exige esse pagamento aprovado para pedidos positivos. O cancelamento de pedido integrado devolve as baixas vinculadas.
- Pedidos antigos sem baixa integrada e sem movimentações vinculadas podem ser cancelados sem devolução automática; possíveis baixas manuais precisam de revisão.
- A fidelidade é opcional e exige consentimento para acumular e resgatar. Os pontos não expiram.
- A taxa `FIDELIDADE_PONTOS_POR_REAL=0.1` representa um ponto a cada R$ 10,00 pagos, com arredondamento para baixo por pagamento.
- O resgate exige `Idempotency-Key`: repetir a mesma chave e quantidade retorna o resultado original, sem novo desconto.
- Saldo ou histórico de fidelidade impede a exclusão física do cliente quando as proteções necessárias estiverem implantadas; a desativação é alternativa.
- Um pagamento aprovado precisa ser estornado antes do cancelamento do pedido. A cobrança e a devolução por gateway não são reais.

## Segurança e acesso

As senhas são armazenadas como hashes bcrypt. O login fornece JWT; as rotas protegidas exigem `Authorization: Bearer <token>`. Os perfis `ADMINISTRADOR`, `GERENTE`, `ATENDENTE` e `COZINHA` têm permissões diferentes, e operações pertinentes respeitam a unidade do usuário. Credenciais devem permanecer fora dos arquivos compartilhados.

## Banco de dados e migrations

O PostgreSQL persiste os dados. A 001 define a estrutura inicial; a 002 acrescenta histórico de desconto e índice de promoções; a 003 cria o histórico de fidelidade; as 004 e 005 acrescentam proteções de fidelidade; a 006 prepara o vínculo de pedidos ao estoque.

O banco de teste existente já possui tabelas e dados: **não reaplique a 001**. A adoção da linha de base e a sequência 002–006 exigem análise, backup restaurável, ambiente isolado e autorização. O executor aplica todos os arquivos pendentes e é restrito ao banco chamado `raizes_do_nordeste_teste`.

A 006 foi revisada nesta etapa e não foi executada. Como o executor não verifica checksum das migrations posteriores à 001, uma 006 anteriormente registrada exige análise e adaptação separada. Nenhuma implantação foi confirmada nesta etapa. O procedimento e as limitações estão em [STATUS_PROJETO.md](docs/STATUS_PROJETO.md).

## Como executar

Após preparar um PostgreSQL autorizado e compatível com as migrations:

1. Instale Node.js 22 e execute `npm install` na pasta do projeto.
2. Se ainda não houver `.env`, copie `.env.example` para `.env`. Configure de forma segura `DATABASE_URL`, `JWT_SECRET` com pelo menos 32 caracteres, `JWT_EXPIRES_IN` e, se necessário, `FIDELIDADE_PONTOS_POR_REAL`.
3. Execute `npm start`. A inicialização consulta o PostgreSQL; a porta 3000 deve estar livre.

Não execute `npm run migrate` nem `npm run admin` sem a preparação e a autorização adequadas: ambos alteram o banco.

## Swagger e demonstração

Com a API em execução, abra `http://localhost:3000/api-docs/`. A especificação está em `http://localhost:3000/api-docs.json`. Faça login em `POST /api/auth/login` com um usuário ativo e use **Authorize** para informar o JWT. Apresente as consultas e os contratos; operações que gravam dados devem ser demonstradas apenas em ambiente isolado e autorizado.

## Limitações e pendências

- A implantação, as permissões e o estado atual do PostgreSQL não foram confirmados nesta etapa.
- A versão atual da integração de estoque e a migration 006 ainda exigem validação em PostgreSQL isolado, incluindo concorrência e rollback.
- Não houve testes nesta etapa; os resultados anteriores não comprovam a versão alterada.
- Pedidos antigos podem ter baixas manuais sem vínculo; é necessária reconciliação antes da implantação.
- O pagamento é simulado; não há gateway real, pagamentos parciais múltiplos ou novo pagamento após estorno.
- O executor de migrations aceita apenas o nome de banco de teste configurado no código. A API não possui cardápio público nem autenticação direta do cliente.
