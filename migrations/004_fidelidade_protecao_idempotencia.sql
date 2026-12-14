ALTER TABLE public.movimentacoes_fidelidade
  ADD COLUMN chave_idempotencia VARCHAR(128),
  ADD COLUMN fidelidade_apos JSONB,
  ADD CONSTRAINT movimentacoes_fidelidade_resgate_idempotente_check CHECK (
    (chave_idempotencia IS NULL AND fidelidade_apos IS NULL)
    OR (tipo_movimentacao = 'RESGATE' AND chave_idempotencia IS NOT NULL AND fidelidade_apos IS NOT NULL)
  );

CREATE UNIQUE INDEX movimentacoes_fidelidade_resgate_chave_uidx
  ON public.movimentacoes_fidelidade (id_fidelidade, chave_idempotencia)
  WHERE chave_idempotencia IS NOT NULL;

CREATE FUNCTION public.proteger_fidelidade_antes_exclusao()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.pontos_saldo > 0 OR EXISTS (
    SELECT 1 FROM public.movimentacoes_fidelidade
    WHERE id_fidelidade = OLD.id_fidelidade
  ) THEN
    RAISE EXCEPTION 'Fidelidade com saldo ou histórico deve ser preservada.'
      USING ERRCODE = '23503', CONSTRAINT = 'fidelidade_preservacao';
  END IF;
  RETURN OLD;
END;
$$;

CREATE TRIGGER fidelidade_preservacao_antes_exclusao
  BEFORE DELETE ON public.fidelidade
  FOR EACH ROW EXECUTE FUNCTION public.proteger_fidelidade_antes_exclusao();
