# Status do projeto Raízes do Nordeste

Na etapa de encerramento não foram executados testes, não houve conexão ao PostgreSQL nem execução de migrations. A implantação permanece pendente. A migration 006 foi revisada nesta etapa e depende de validação em ambiente isolado; o estado atual do banco e a aplicação de qualquer migration não foram reconfirmados.

## 1. Tecnologias e arquitetura

- Node.js 22, CommonJS, Express 5 e PostgreSQL com `pg`.
- `zod` para validação, `bcryptjs` para senhas e `jsonwebtoken` para JWT; `dotenv` carrega configurações. Swagger UI está disponível em `/api-docs/`, com especificação em `/api-docs.json`.
- API em camadas: rotas → controllers → services → repositories. `src/config/db.js` oferece pool e transações; `src/middlewares` contém autenticação e tratamento de erros.
- `src/config/env.js` valida `DATABASE_URL`, `JWT_SECRET`, `JWT_EXPIRES_IN`, `PORT` e a taxa opcional de fidelidade. Apesar disso, `src/server.js` usa a porta 3000 fixa.
- A aplicação registra as rotas em `src/routes/index.js`. O middleware JWT protege as rotas de usuários, pedidos, clientes, estoque, pagamentos, promoções, fidelidade, produtos e unidades.

## 2. Estrutura atual

```text
raizes_do_nordeste-node/
  .env                      # configuração local; não incluir valores em documentos
  .env.example
  .gitignore
  package.json
  package-lock.json
  node_modules/
  docs/
    autenticacao-usuarios.md
    STATUS_PROJETO.md
  migrations/
    001_initial.sql
    002_promocoes_pedidos.sql
    003_fidelidade_movimentacoes.sql
    004_fidelidade_protecao_idempotencia.sql
    005_fidelidade_integridade_historico.sql
    006_pedidos_estoque.sql
  scripts/
    create-admin.js
    migrate.js
  src/
    app.js
    server.js
    config/                 # db.js, env.js, resources.js
    controllers/            # auth, clientes, estoque, fidelidade, pagamentos, pedidos, produtos, promocoes, resource, usuarios, unidades
    middlewares/            # auth.js, errors.js
    repositories/           # auth, clientes, estoque, fidelidade, pagamentos, pedidos, produtos, promocoes, resource, usuarios, unidades
    routes/                 # index, auth, clientes, estoque, fidelidade, pagamentos, pedidos, produtos, promocoes, resource, usuarios, unidades
    services/               # auth, clientes, estoque, fidelidade, pagamentos, pedidos, produtos, promocoes, resource, usuarios, unidades
    utils/                  # errors.js, validation.js
  test/
    auth-usuarios.test.js
    clientes.test.js
    estoque.test.js
    fidelidade.test.js
    fidelidade-migration.test.js
    migrate.test.js
    pagamentos.test.js
    pedidos.test.js
    pedidos-estoque.test.js
    promocoes-concorrencia-simulada.test.js
    promocoes-concorrencia.test.js
    promocoes.test.js
    unidades.test.js
```

## 3. Módulos existentes e seus arquivos

| Módulo | Arquivos | Estado observado |
|---|---|---|
| Clientes | `src/routes/clientes.routes.js`, `src/controllers/clientes.controller.js`, `src/services/clientes.service.js`, `src/repositories/clientes.repository.js` | CRUD e PATCH de desativação registrados em `/api/clientes`; exige JWT. |
| Produtos | `src/routes/produtos.routes.js`, `src/controllers/produtos.controller.js`, `src/services/produtos.service.js`, `src/repositories/produtos.repository.js` | CRUD registrado em `/api/produtos`. |
| Autenticação | `src/routes/auth.routes.js`, `src/controllers/auth.controller.js`, `src/services/auth.service.js`, `src/repositories/auth.repository.js`, `src/middlewares/auth.js` | Login registrado em `/api/auth/login`. |
| Usuários | `src/routes/usuarios.routes.js`, `src/controllers/usuarios.controller.js`, `src/services/usuarios.service.js`, `src/repositories/usuarios.repository.js` | Rotas registradas em `/api/usuarios`. |
| Unidades | `src/routes/unidades.routes.js`, `src/controllers/unidades.controller.js`, `src/services/unidades.service.js`, `src/repositories/unidades.repository.js` | GET, POST, PUT e PATCH de desativação registrados em `/api/unidades`; não há remoção física. |
| Pedidos (parcial) | `src/routes/pedidos.routes.js`, `src/controllers/pedidos.controller.js`, `src/services/pedidos.service.js`, `src/repositories/pedidos.repository.js` | POST, GET de lista/detalhe, PATCH de status e DELETE lógico registrados em `/api/pedidos`; exige JWT e restringe pedidos à unidade do usuário. |
| Estoque | `src/routes/estoque.routes.js`, `src/controllers/estoque.controller.js`, `src/services/estoque.service.js`, `src/repositories/estoque.repository.js` | Cadastro, consulta, ajuste e movimentações em `/api/estoque`; integração com pedidos implementada, dependente da migration 006. |
| Pagamentos | `src/routes/pagamentos.routes.js`, `src/controllers/pagamentos.controller.js`, `src/services/pagamentos.service.js`, `src/repositories/pagamentos.repository.js` | Registro, consulta e estorno simulado em `/api/pagamentos`; exige JWT e respeita a unidade do pedido. |
| Promoções | `src/routes/promocoes.routes.js`, `src/controllers/promocoes.controller.js`, `src/services/promocoes.service.js`, `src/repositories/promocoes.repository.js` | Cadastro, consulta, atualização, desativação, associação de produtos e consulta de preço promocional em `/api/promocoes`. |
| Fidelidade | `src/routes/fidelidade.routes.js`, `src/controllers/fidelidade.controller.js`, `src/services/fidelidade.service.js`, `src/repositories/fidelidade.repository.js` | Saldo, consentimento, histórico e resgate; acúmulo e estorno vinculados a pagamentos. Depende das migrations 003 a 005. |
| Recursos genéricos | `src/config/resources.js`, `src/routes/resource.routes.js`, `src/controllers/resource.controller.js`, `src/services/resource.service.js`, `src/repositories/resource.repository.js` | Código existente, **não registrado** em `src/routes/index.js`. Não equivale a módulos disponíveis na API. |

O código genérico utiliza premissas antigas, como perfil `ADMIN`, coluna `id` e `unidade_id`, diferentes do diagnóstico do banco real. Não ativá-lo sem revisar esquema, autenticação e comportamento. Sua operação de remoção é física.

## 4. Funcionalidades implementadas no código

- **Clientes:** GET de lista e por ID, POST, PUT e DELETE físico já existiam. Todas as rotas de clientes exigem JWT. Administrador, gerente e atendente podem criar, editar e desativar; apenas administrador e gerente podem excluir. `PATCH /api/clientes/:id` com `{"ativo": false}` desativa logicamente e retorna o cliente. Após a migration 004, DELETE retorna 409 e orienta a desativação se houver movimentações ou saldo positivo de fidelidade, inclusive saldo legado sem movimentações. Cliente sem saldo e sem histórico continua elegível para exclusão, sujeita às demais referências. Clientes são globais para usuários autenticados; a relação com unidades ocorre somente através de pedidos.
- **Produtos:** GET de lista e por ID, POST, PUT e DELETE. Consultas exigem JWT; alterações exigem administrador ou gerente. Não existe rota separada de cardápio público.
- **Autenticação:** valida email/senha, verifica usuário ativo, compara hash bcrypt e emite JWT. O middleware valida Bearer, assinatura, expiração e usuário ativo.
- **Usuários:** GET de lista e por ID, POST, PUT, PATCH e DELETE lógico. Rotas exigem JWT e perfil `ADMINISTRADOR`. Senhas são armazenadas com bcrypt e não retornadas.
- **PUT de usuários:** exige nome, email, unidade, perfil e estado; senha é opcional e, se omitida, permanece a anterior. DELETE define `ativo = false`; não remove a linha.
- **Unidades:** GET de lista e por ID, POST, PUT e PATCH com `{"ativo": false}` para desativação lógica. Consultas exigem JWT; alterações exigem administrador. A criação obtém `id_unidade` de `public.unidades_id_unidade_seq`; nenhum endpoint remove a linha.
- **Pedidos (parcial):** GET lista e detalhe incluindo itens; PATCH valida as transições aprovadas e DELETE altera para `CANCELADO`, sem exclusão física. Administrador, gerente e atendente podem criar e cancelar; cozinha também pode alterar status, exceto para cancelar. Alterações de status usam transação e as rotas exigem autenticação e respeitam a unidade do usuário.
- **Criação de pedidos:** `POST /api/pedidos` recebe `id_unidade`, `canal_pedido` (`APP`, `WEB`, `TOTEM` ou `BALCAO`) e `itens`, cada um com `id_produto`, `quantidade` inteira positiva e `preco_unitario` não negativo com até duas casas decimais. `id_cliente` e `observacoes` são opcionais ou nulos. IDs aceitam números inteiros seguros ou strings decimais positivas no intervalo `bigint`. Exige ao menos um item e não aceita produtos repetidos. Para produto com promoção vigente, calcula o preço com desconto a partir do catálogo, ignorando o preço enviado; caso contrário, mantém o preço enviado. Grava em cada item o `preco_original`, `percentual_desconto` e `preco_unitario` final, e calcula os subtotais e o total final, respeitando `NUMERIC(10,2)`. A consulta de preços, o pedido e os itens utilizam a mesma transação. Itens anteriores à migration têm histórico desconhecido (`null`); novos itens sem promoção têm percentual zero. A migration 002 precisa ser aplicada antes de usar a versão atual de criação e detalhe de pedidos. A criação não valida o estado ativo dos cadastros.
- **Estoque:** todas as rotas exigem JWT; usuários consultam somente sua unidade e administradores consultam todas. Alterações são permitidas a gerentes da unidade e administradores. `GET /api/estoque` lista registros com paginação `pagina`/`limite`; `GET /api/estoque/:id` consulta um registro. `POST /api/estoque` recebe `id_unidade`, `id_produto` e opcionalmente `quantidade_minima`, criando saldo zero. `PATCH /api/estoque/:id` aceita `quantidade_minima` e/ou `quantidade_atual`; alterar quantidade exige `motivo` e registra a diferença como entrada ou saída. `GET /api/estoque/:id/movimentacoes` consulta o histórico paginado e `POST` nessa mesma rota recebe `tipo_movimentacao` (`ENTRADA` ou `SAIDA`), `quantidade` positiva e `motivo`. Mudanças de saldo e histórico são transacionais, com bloqueio do estoque e sem permitir saldo negativo.
- **Pedidos e estoque:** pedidos são criados como `PENDENTE` sem baixa. Nas transições para `CONFIRMADO` e `EM_PREPARACAO`, total positivo exige pagamento aprovado com valor exatamente igual ao total efetivo; total exatamente zero dispensa pagamento e total negativo é rejeitado. Na confirmação, o pedido é bloqueado e os estoques da unidade são bloqueados por ordem de produto. Saldo ausente ou insuficiente retorna 409; a baixa, o registro de saída, o marcador `estoque_integrado` e o status são gravados na mesma transação. O cancelamento de pedido integrado devolve as saídas vinculadas e registra entradas; histórico integrado ausente ou divergente bloqueia a operação. Pedido pendente ou legado sem baixa integrada e sem movimentações vinculadas pode ser cancelado sem devolução automática. Transições repetidas são rejeitadas. A migration 006 adiciona o marcador com valor inicial `false`, vínculo opcional ao pedido e índice único por pedido, estoque e tipo; não ajusta saldos nem reconstrói movimentações. O marcador não demonstra se houve baixa manual anterior: revise pedidos legados antes da implantação. A implementação revisada não foi validada em PostgreSQL.
- **Pagamentos simulados:** `GET /api/pagamentos` lista com `pagina` e `limite`, e `GET /api/pagamentos/:id` consulta um pagamento. Usuários autenticados consultam somente a unidade do pedido; administradores consultam todas. `POST /api/pagamentos` recebe `id_pedido`, `valor_pago` e `forma_pagamento` (`DINHEIRO`, `CARTAO` ou `PIX`); administradores, gerentes e atendentes podem registrar o valor integral, inclusive zero, para pedidos `PENDENTE` ou `CONFIRMADO`. `PATCH /api/pagamentos/:id/estorno` permite a administradores e gerentes estornar pagamento `APROVADO` enquanto o pedido estiver em um desses estados. O cancelamento do pedido é bloqueado enquanto houver pagamento aprovado. O banco só permite um pagamento por pedido, inclusive após estorno. `APROVADO` e `ESTORNADO` são apenas estados internos: não há cobrança ou devolução real por gateway.
- **Promoções globais:** todos os usuários autenticados consultam; administradores e gerentes alteram. `GET /api/promocoes` e `GET /api/promocoes/:id` consultam, `POST /api/promocoes` cadastra, `PUT /api/promocoes/:id` substitui e `DELETE /api/promocoes/:id` desativa sem excluir. O cadastro recebe `nome_promocao`, `tipo_desconto: "PERCENTUAL"`, `valor_desconto` maior que zero e até 100, `data_inicio`, `data_fim` e, opcionalmente, `descricao` e `ativa`; o PUT exige todos esses campos. As datas são ISO 8601 com fuso e o fim deve ser posterior ao início. `GET /api/promocoes/:id/produtos` lista associações; `POST` nessa rota recebe `id_produto`; `PATCH /api/promocoes/:id/produtos/:id_associacao` recebe `ativo` para desativar ou reativar. A aplicação impede associações ativas duplicadas da mesma promoção/produto. `GET /api/promocoes/preco/:id_produto` retorna o preço do catálogo, a promoção vigente de maior percentual e o preço calculado; considera início inclusivo, fim exclusivo, sem acúmulo e arredondamento ao centavo mais próximo com empate para cima. Em empate de percentual, retorna a promoção de menor ID. O pedido aplica as mesmas regras ao ser criado, mas não armazena o ID da promoção.
- **Fidelidade:** `GET /api/fidelidade/:id_cliente` consulta o saldo e o consentimento; `GET /api/fidelidade/:id_cliente/movimentacoes` lista o histórico com `pagina` e `limite`. `PATCH /api/fidelidade/:id_cliente/consentimento` recebe `{"consentimento": true}` ou `false`, criando o cadastro quando necessário. `POST /api/fidelidade/:id_cliente/resgates` recebe `{"pontos": 1}` e exige o cabeçalho `Idempotency-Key` não vazio, com até 128 caracteres após remoção de espaços nas extremidades. O consumidor deve gerar uma chave por operação e reutilizá-la nas tentativas do mesmo cliente: mesma chave e quantidade retornam a resposta original com status 201, mesmo após alterações do saldo ou consentimento; quantidade diferente retorna 409. Chaves distintas representam operações distintas; a chave é mantida sem prazo de expiração. Sem chave válida, a API retorna 400. Todos os usuários autenticados consultam; administradores, gerentes e atendentes podem alterar consentimento e resgatar, globalmente, como no cadastro de clientes. Não há autenticação direta de clientes.
- O pagamento aprovado acumula pontos apenas para cliente com consentimento, usando `FIDELIDADE_PONTOS_POR_REAL`, decimal positivo opcional e sem valor padrão. A base é o valor final pago; o resultado é arredondado para baixo, sem vencimento. O retorno do cadastro de pagamento inclui `fidelidade.status` e `fidelidade.pontos`: `ACUMULADO`, `SEM_PONTOS`, `SEM_CLIENTE`, `SEM_CONSENTIMENTO` ou `TAXA_NAO_CONFIGURADA`. Sem taxa ou consentimento, não há crédito retroativo. O histórico e o saldo são transacionais; o índice da migration 003 impede mais de um acúmulo por pagamento. No estorno do pagamento, os pontos são revertidos mesmo após retirada do consentimento; saldo insuficiente bloqueia o estorno. O resgate exige consentimento e saldo suficiente.
- A migration 003 é necessária para o histórico. A 004 adiciona proteção por gatilho contra exclusão da fidelidade com histórico ou saldo positivo, chave única de resgate por cadastro e retrato da fidelidade retornada no resgate. A 005 exige chave não vazia e retrato para novos resgates e impede alterações ou exclusões de movimentações, inclusive em cascata. A restrição é `NOT VALID` para preservar movimentações antigas, mas é aplicada às novas inserções; o gatilho impede atualizações das linhas antigas. Movimentações anteriores sem chave não podem ser identificadas retroativamente para repetição. O estado atual das migrations no banco não foi verificado.

### Implantação de fidelidade

#### Preparação da linha de base 001

O executor oferece um modo explícito de adoção da 001, separado da execução de migrations. Tanto a adoção quanto a execução normal são restritas ao banco efetivo chamado `raizes_do_nordeste_teste`. A adoção registra em `public.migrations_linha_base` o nome e SHA-256 da 001, referência da evidência, usuário do PostgreSQL e data da adoção. A 001 **não** é inserida como executada em `public.migrations`. O executor normal reconhece o registro separado, verifica seu hash e aplica em ordem os demais arquivos pendentes. Também recusa executar a 001 sem linha de base se qualquer tabela inicial já existir. Se houver alterações no arquivo 001, registro conflitante ou histórico visível em outro schema, ele interrompe.

O comando de adoção compara as 12 tabelas com o modelo revisado em `scripts/estrutura-001.js`: colunas, tipos, nulidade, defaults, `IDENTITY`, constraints, índices e ausência de triggers adicionais. As chaves estrangeiras são conferidas por schema, tabela, colunas e ações nos catálogos; seus triggers internos esperados devem existir e estar habilitados para o modo normal. Para cada sequência associada a um ID, verifica o nome, vínculo, tipo, início, incremento, limites, cache e ausência de ciclo. A 001 original define IDs sem `IDENTITY` para unidades e usuários, com sequências separadas; o modelo de reconciliação exige `IDENTITY BY DEFAULT` para ambos, divergência que precisa ser aceita expressamente. O modelo é vinculado ao SHA-256 da versão revisada da 001.

Diferenças, inclusive objetos adicionais nas tabelas, interrompem a adoção. Espaços nas definições são normalizados sem alterar literais, mas outras representações equivalentes podem ser recusadas entre versões; nesse caso, interromper e revisar, sem contornar a verificação. **A implementação só foi testada com catálogos simulados; não foi validada no PostgreSQL real.** Não verifica o valor atual das sequências em relação aos IDs, permissões, collation, conteúdo ou integridade dos dados, backup, `session_replication_role` dos escritores nem isolamento deles. O modo recusa uma linha de base já existente ou histórico `public.migrations` não vazio; não altera tabelas de negócio ou sequências. O bloqueio consultivo não impede alterações de outros programas.

Antes de adotar, um responsável deve:

1. Confirmar destino completo e `search_path`, autorizações, ausência de histórico conflitante e comparar integralmente o esquema com a 001, aceitando expressamente a divergência de `IDENTITY`. Revisar os objetos novamente na janela de execução.
2. Preservar uma referência auditável à aprovação e ao hash SHA-256 **do arquivo revisado**, sem credenciais ou dados pessoais. Validar o backup por restauração e testar o procedimento em servidor PostgreSQL isolado e autorizado, com banco de mesmo nome.
3. Verificar dados relevantes, inclusive duplicatas que impediriam o índice da 002; coordenar os consumidores, suspender escritores e drenar transações. Manter a janela protegida contra alterações externas durante a adoção e a implantação.

Após aprovação explícita e somente no ambiente autorizado, o procedimento futuro é:

```powershell
# Comparar o hash exibido com o hash aprovado no registro de revisão.
Get-FileHash .\migrations\001_initial.sql -Algorithm SHA256
$hashAprovado = '<sha256-do-arquivo-revisado>'
node --env-file=.env scripts\migrate.js --adotar-linha-base-001 "--sha256=$hashAprovado" --evidencia=APROVACAO-001 --confirmar-reconciliacao-001
```

Substitua `APROVACAO-001` pela referência real da evidência aprovada, usando letras, números ou `._:/-`. **Esse comando grava a linha de base; não o execute antes da autorização.** Confirme o resultado e o registro antes de qualquer passo seguinte. Em caso de commit incerto, mantenha as escritas bloqueadas e verifique o registro antes de repetir. Uma tentativa repetida é recusada; não altere o registro para contornar a verificação. Restrinja permissões de alteração desse controle à função de migração.

Em etapa posterior e separadamente autorizada, revisar novamente a lista completa de arquivos pendentes e executar `npm run migrate`. Esse comando aplica **todas** as migrations pendentes, incluindo a 006, não apenas 002–005. A transação e o registro evitam repetição entre executores cooperantes, mas não garantem que dados ou esquema externos continuem compatíveis. Se a implantação falhar, siga o procedimento de recuperação abaixo e não presuma que o commit falhou.

#### Migration 006 e pedidos legados

A 006 depende das tabelas `public.pedidos`, `public.estoque` e `public.movimentacoes_estoque` da 001. Ela acrescenta `pedidos.estoque_integrado`, a chave opcional `movimentacoes_estoque.id_pedido` e o índice único parcial por pedido, estoque e tipo. O executor ordena os arquivos pelo nome: após uma linha de base 001 aprovada, a implantação planejada segue 002, 003, 004, 005 e 006. O código atual de pedidos também utiliza os campos da 002.

Esta versão da 006 não foi executada nesta etapa. Antes de usá-la, confirme se há registro de uma versão anterior com esse nome: o executor não usa checksum para ela. Se já estiver registrada, não a reaplique nem altere o registro; pare e planeje uma migration de adaptação separada. Verifique a estrutura, permissões, locks e backup e ensaie a sequência em PostgreSQL isolado. Suspenda e drene escritores, inclusive confirmações e cancelamentos, durante a implantação coordenada em todas as instâncias. Baixas feitas manualmente antes da integração não são identificadas ou devolvidas automaticamente; devem ser reconciliadas com evidências antes de liberar esses fluxos.

#### Transição operacional

1. Preparar a atualização dos consumidores para enviar e persistir uma chave única por operação, reutilizando-a nas tentativas. Não iniciar os resgates atualizados enquanto a API antiga os receber: ela ignora a chave.
2. No início da janela de transição, bloquear os resgates da API antiga e interromper, em todas as instâncias e outros escritores, novas escritas de fidelidade; bloquear também os caminhos de pagamentos e estornos que alteram fidelidade. Manter esses bloqueios durante a distribuição dos consumidores e de toda a transição.
3. Drenar todas as requisições e transações em andamento. Reconciliar operações com resultado desconhecido usando os registros disponíveis antes de permitir novas tentativas; não repetir cegamente resgates processados pela API antiga.
4. Em ambiente isolado e autorizado, validar as migrations e testes, planejar backup e, mediante autorização, aplicar as migrations pendentes na ordem numérica, incluindo 003, 004 e 005. O executor `npm run migrate` aplica **todas** as migrations pendentes; revisar previamente a lista e o ambiente. Nenhuma migration foi executada nesta alteração.
5. Publicar a nova API em todas as instâncias, mantendo bloqueadas as escritas normais. Verificar as proteções e o fluxo completo de resgate em ambiente autorizado antes de restabelecer as escritas. O contrato antigo sem chave passa a ser rejeitado; não há idempotência retroativa.

#### Recuperação em caso de falha

1. Manter bloqueadas as escritas de fidelidade, incluindo resgates e os pagamentos e estornos que alteram pontos; não retomar a API antiga para processar resgates.
2. Em conexão autorizada, verificar quais migrations foram efetivamente confirmadas na tabela `migrations` e conferir o esquema e os dados correspondentes. Falha de comunicação durante o commit pode deixar seu resultado desconhecido; não presumir sucesso nem rollback com base apenas nos logs.
3. Identificar e reconciliar pagamentos, estornos e resgates com resultado desconhecido antes de permitir novas tentativas. Resgates anteriores à idempotência não devem ser repetidos cegamente.
4. Após resolver a falha e confirmar o estado do banco, aplicar somente o que estiver pendente pelo executor de migrations, mediante autorização. Validar o esquema, as permissões e os fluxos de fidelidade antes de retomar o serviço e liberar as escritas.

Usar uma função de banco para a aplicação separada da proprietária das tabelas e da função de migração. Antes de liberar o tráfego, um administrador deve verificar as permissões efetivas, inclusive herdadas e concedidas a `PUBLIC`, e limitar a função da aplicação às operações necessárias: leitura e inserção de movimentações e acesso necessário às demais tabelas e sequências. Ela não deve ser proprietária nem ter privilégios para alterar estruturas, desabilitar gatilhos ou esvaziar tabelas. Gatilhos não impedem que proprietários ou superusuários alterem essas proteções; a configuração real de funções e permissões não foi verificada.
- **Outros:** `GET /health`, rota de teste `POST /api/clientes/teste`, tratamento de erros e validações compartilhadas. `scripts/create-admin.js` prepara o administrador inicial, sujeito às permissões do banco.

Consulte [autenticação e usuários](autenticacao-usuarios.md) para detalhes de uso e limitações.

## 5. Funcionalidades pendentes

| Módulo | Pendências |
|---|---|
| Autenticação e usuários | Teste integrado com PostgreSQL; unicidade de email garantida para todos os escritores; avaliar revogação de tokens após troca de senha. O script de administrador não foi validado com o banco real nesta sessão. |
| Clientes e produtos | Testes integrados em banco isolado e autorizado permanecem pendentes. O DELETE de clientes continua físico para clientes elegíveis e pode ser impedido por pedidos vinculados. A proteção de fidelidade depende da migration 004. |
| Unidades | Testes integrados em banco isolado e autorizado; confirmar permissões da tabela e da sequência. Os testes atuais usam pool simulado. |
| Pedidos e itens | PUT e gerenciamento posterior de itens pendentes; o esquema diagnosticado não liga pedido a usuário. Validar criação, integração com estoque e concorrência em PostgreSQL isolado. |
| Pagamentos | Testes integrados e de concorrência em PostgreSQL isolado e autorizado; integração real com gateway não está implementada. O esquema não permite pagamentos parciais múltiplos nem novo pagamento após estorno. |
| Estoque e movimentações | Testar e implantar a migration 006 em ambiente autorizado; validar integração e concorrência em PostgreSQL isolado e reconciliar pedidos confirmados legados. |
| Fidelidade | Validar e aplicar as migrations pendentes até 005 em ambiente autorizado; conferir funções e permissões efetivas e realizar testes integrados e de concorrência em PostgreSQL isolado. Confirmar no ambiente de implantação a taxa definida de `0.1` ponto por real. Não há vencimento nem acesso direto autenticado pelo cliente. |
| Promoções | Aplicação da migration 002 em ambiente autorizado e teste de concorrência em PostgreSQL isolado permanecem pendentes. O histórico armazena valores, mas não o ID da promoção. Até a aplicação do índice da migration, a proteção contra duplicidades serializa somente as alterações feitas por esta aplicação. |

Transições aprovadas para pedidos: `PENDENTE` → `CONFIRMADO` ou `CANCELADO`; `CONFIRMADO` → `EM_PREPARACAO` ou `CANCELADO`; `EM_PREPARACAO` → `PRONTO`; `PRONTO` → `SAIU_PARA_ENTREGA`; `SAIU_PARA_ENTREGA` → `ENTREGUE`. Cancelamento só é permitido em `PENDENTE` ou `CONFIRMADO`; `ENTREGUE` e `CANCELADO` são terminais, sem retrocessos ou saltos de etapa.

Para fidelidade, não há conversão de pontos em dinheiro. Pontos já resgatados podem impedir o estorno se o saldo restante for insuficiente.

## 6. Validação

- Nenhum teste foi executado na etapa de encerramento. Antes das alterações desta etapa, a última suíte simulada teve 134 aprovações e dois testes de PostgreSQL ignorados; esse resultado não valida a versão atual.
- Os testes disponíveis simulam autenticação, permissões, pedidos, estoque, pagamentos, promoções, fidelidade e o executor. Não comprovam SQL, locks, transações, permissões ou concorrência no PostgreSQL real.
- Após autorização, a versão atual e as migrations devem ser validadas em PostgreSQL isolado. Os testes opcionais de promoções e fidelidade executam escritas e não devem ser apontados ao banco compartilhado; rollback não desfaz necessariamente o avanço de sequências.

## 7. Banco e implantação

O banco de teste informado possui tabelas e dados que devem ser preservados. Os diagnósticos anteriores não comprovam seu estado atual: confirme destino, histórico, esquema e permissões antes de qualquer implantação. A 001 não deve ser reaplicada ao banco existente.

A migration 002 cria um índice único parcial de promoções; duplicatas ativas impedem sua criação e o índice pode bloquear escritas. As migrations 003–005 preparam o histórico e as proteções de fidelidade. A 006 prepara o vínculo de pedidos ao estoque. A aplicação atual de qualquer uma delas não foi confirmada.

## 8. Ordem recomendada

1. Preparar backup com restauração testada e PostgreSQL isolado e autorizado, com permissões revisadas.
2. Ensaiar a linha de base e as migrations pendentes, incluindo a 006, sem reaplicar a 001 ao banco existente.
3. Testar fluxos e concorrência no banco isolado e reconciliar pedidos confirmados anteriores à integração de estoque.
4. Planejar janela sem escritores e implantação coordenada; confirmar esquema e resultados antes de liberar o uso.

## 9. Próximo passo exato

Validar a migration 006 e a integração de pedidos e estoque em PostgreSQL isolado e autorizado; não executar migrations no banco existente antes de concluir as verificações e a preparação descritas acima.
