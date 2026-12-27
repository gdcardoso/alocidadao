-- Backoffice (A322, crítica 72): os alertas e a Visão geral usavam limites fixos ("na triagem há
-- mais de 3 dias", "aguardando revisão há mais de 1 dia"), e o painel da prefeitura usa o prazo da
-- etapa (`currentDueAtSql` na API). Suporte e prefeitura falavam de números diferentes. Esta
-- função conta, por prefeitura, as ocorrências com o prazo atual vencido, pela mesma regra, e
-- devolve o prazo mais antigo, para "15 atrasadas, a mais atrasada há 52 dias".

CREATE FUNCTION platform_tenant_deadlines()
  RETURNS TABLE (
    tenant_id uuid,
    late_count integer,
    oldest_due_at timestamptz
  )
  LANGUAGE plpgsql STABLE SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
  #variable_conflict use_column
  BEGIN
    PERFORM platform_require_staff('platform_tenant_deadlines');

    RETURN QUERY
    WITH due AS (
      SELECT
        o.tenant_id,
        -- Mesma regra de `currentDueAtSql`: na etapa de campo com atividade, o prazo combinado;
        -- senão, o prazo da etapa; sem fluxo aberto e em atendimento, o da atividade.
        coalesce(
          (
            SELECT CASE
              WHEN ws.step_type = 'field' AND wo.due_at IS NOT NULL THEN wo.due_at
              ELSE ow.step_due_at
            END
            FROM occurrence_workflows ow
            JOIN workflow_steps ws ON ws.id = ow.current_step_id
            LEFT JOIN LATERAL (
              SELECT w.due_at FROM work_orders w
              WHERE w.tenant_id = o.tenant_id AND w.occurrence_id = o.id
                AND w.status IN ('assigned', 'in_execution', 'awaiting_review', 'rework_requested', 'impeded')
              ORDER BY w.created_at DESC, w.id DESC
              LIMIT 1
            ) wo ON true
            WHERE ow.tenant_id = o.tenant_id AND ow.occurrence_id = o.id AND ow.closed_at IS NULL
            LIMIT 1
          ),
          CASE WHEN o.status = 'in_progress' THEN (
            SELECT w.due_at FROM work_orders w
            WHERE w.tenant_id = o.tenant_id AND w.occurrence_id = o.id
              AND w.status IN ('assigned', 'in_execution', 'awaiting_review', 'rework_requested', 'impeded')
            ORDER BY w.created_at DESC, w.id DESC
            LIMIT 1
          ) END
        ) AS due_at
      FROM occurrences o
      WHERE o.status IN ('triage', 'in_progress')
    )
    SELECT
      t.id,
      (SELECT count(*)::int FROM due d WHERE d.tenant_id = t.id AND d.due_at < now()),
      (SELECT min(d.due_at) FROM due d WHERE d.tenant_id = t.id AND d.due_at < now())
    FROM tenants t;
  END;
  $$;--> statement-breakpoint
REVOKE ALL ON FUNCTION platform_tenant_deadlines() FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION platform_tenant_deadlines() TO app_user;
