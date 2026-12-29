# Roteiro de apresentação — Raízes do Nordeste

1. **Contexto:** apresente o sistema como uma API de gestão para uma rede de lanchonetes e explique a necessidade de reunir pedidos, estoque e relacionamento com clientes.
2. **Tecnologias e arquitetura:** mostre Node.js, Express e PostgreSQL; explique o fluxo entre rotas, controllers, services e repositories.
3. **Segurança:** explique login, JWT, perfis de acesso, escopo por unidade e proteção das senhas.
4. **Swagger:** em um ambiente já implantado e autorizado, inicie com `npm start` e abra `http://localhost:3000/api-docs/`. Mostre `GET /health`, o login e o botão **Authorize**.
5. **Operação:** apresente consultas de unidades, produtos e clientes. Explique a criação do pedido pendente, o pagamento integral aprovado antes da confirmação (exceto total R$ 0,00), a baixa única de estoque na confirmação e a devolução no cancelamento. Execute operações de escrita somente em ambiente isolado e autorizado.
6. **Fidelidade:** mostre consentimento, saldo, histórico e resgate. Explique a taxa de 0,1 ponto por real, a ausência de expiração e o uso de `Idempotency-Key`.
7. **Banco e implantação:** mostre os arquivos de migration e explique a linha de base 001 para preservar tabelas existentes. A 006 vincula movimentações ao pedido; cancelamentos legados não presumem devolução de estoque.
8. **Encerramento:** informe que pagamentos são simulados e que a implantação, a validação da versão atual e as permissões no PostgreSQL ainda dependem de ambiente isolado e autorização. Não afirme que migrations foram aplicadas sem confirmação.

Para detalhes de configuração e limitações, consulte [README.md](README.md) e [ENTREGA_ACADEMICA.md](ENTREGA_ACADEMICA.md).
