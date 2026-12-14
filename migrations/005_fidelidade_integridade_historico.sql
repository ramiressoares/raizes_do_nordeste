ALTER TABLE public.movimentacoes_fidelidade
  ADD CONSTRAINT movimentacoes_fidelidade_novo_resgate_chave_check CHECK (
    tipo_movimentacao <> 'RESGATE'
    OR (
      chave_idempotencia IS NOT NULL
      AND chave_idempotencia ~ '[^[:space:]]'
      AND fidelidade_apos IS NOT NULL
    )
  ) NOT VALID;

CREATE FUNCTION public.proteger_movimentacoes_fidelidade()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'Movimentações de fidelidade não podem ser alteradas ou excluídas.'
    USING ERRCODE = '23514', CONSTRAINT = 'movimentacoes_fidelidade_preservacao';
END;
$$;

CREATE TRIGGER movimentacoes_fidelidade_preservacao
  BEFORE UPDATE OR DELETE ON public.movimentacoes_fidelidade
  FOR EACH ROW EXECUTE FUNCTION public.proteger_movimentacoes_fidelidade();
