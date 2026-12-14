ALTER TABLE public.itens_pedido
  ADD COLUMN preco_original NUMERIC(10,2),
  ADD COLUMN percentual_desconto NUMERIC(5,2),
  ADD CONSTRAINT itens_pedido_historico_desconto_check CHECK (
    (preco_original IS NULL AND percentual_desconto IS NULL)
    OR (
      preco_original IS NOT NULL AND preco_original >= 0
      AND percentual_desconto IS NOT NULL AND percentual_desconto BETWEEN 0 AND 100
    )
  );

CREATE UNIQUE INDEX promocao_produto_ativo_uidx
  ON public.promocao_produto (id_promocao, id_produto)
  WHERE ativo = TRUE;
