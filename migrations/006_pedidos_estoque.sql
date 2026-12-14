ALTER TABLE public.pedidos
  ADD COLUMN estoque_integrado BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE public.movimentacoes_estoque
  ADD COLUMN id_pedido BIGINT REFERENCES public.pedidos(id_pedido) ON DELETE RESTRICT;

CREATE UNIQUE INDEX movimentacoes_estoque_pedido_tipo_uidx
  ON public.movimentacoes_estoque (id_pedido, id_estoque, tipo_movimentacao)
  WHERE id_pedido IS NOT NULL;
