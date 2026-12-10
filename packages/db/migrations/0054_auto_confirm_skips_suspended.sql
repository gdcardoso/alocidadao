-- Prefeitura suspensa (docs/superpowers/specs/2026-12-10-prefeitura-suspensa-no-app-design.md):
-- a confirmação automática não encerra as solicitações dela. Reativada, as que passaram dos
-- 7 dias são confirmadas na rodada seguinte. O resto da função é igual ao da 0052.

CREATE OR REPLACE FUNCTION auto_confirm_requests()
  RETURNS int
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
  DECLARE
    v_candidate record;
    v_occurrence_status occurrence_status;
    v_inst record;
    v_auto_tx record;
    v_count int := 0;
  BEGIN
    FOR v_candidate IN
      SELECT r.id, r.tenant_id, r.occurrence_id
      FROM requests r
      WHERE r.status = 'awaiting_confirmation'
        AND r.status_changed_at <= now() - interval '7 days'
        -- Prefeitura suspensa: nada muda de status até ela ser reativada.
        AND EXISTS (
          SELECT 1 FROM tenants t WHERE t.id = r.tenant_id AND t.status <> 'suspended'
        )
      ORDER BY r.status_changed_at, r.id
      LIMIT 100
    LOOP
      SELECT o.status INTO v_occurrence_status
      FROM occurrences o
      WHERE o.tenant_id = v_candidate.tenant_id AND o.id = v_candidate.occurrence_id
      FOR UPDATE SKIP LOCKED;
      CONTINUE WHEN NOT FOUND;

      PERFORM 1 FROM requests r WHERE r.id = v_candidate.id FOR UPDATE SKIP LOCKED;
      CONTINUE WHEN NOT FOUND;

      UPDATE requests r
      SET status = 'completed', status_changed_at = now(), updated_at = now()
      WHERE r.id = v_candidate.id
        AND r.occurrence_id = v_candidate.occurrence_id
        AND r.status = 'awaiting_confirmation'
        AND r.status_changed_at <= now() - interval '7 days';
      CONTINUE WHEN NOT FOUND;

      INSERT INTO status_events (tenant_id, occurrence_id, request_id, from_status, to_status)
      VALUES (v_candidate.tenant_id, v_candidate.occurrence_id, v_candidate.id,
        'awaiting_confirmation', 'completed');
      v_count := v_count + 1;

      IF v_occurrence_status = 'awaiting_confirmation' AND NOT EXISTS (
        SELECT 1 FROM requests r
        WHERE r.tenant_id = v_candidate.tenant_id
          AND r.occurrence_id = v_candidate.occurrence_id
          AND r.id <> v_candidate.id
          AND r.status = 'awaiting_confirmation'
      ) THEN
        UPDATE occurrences o
        SET status = 'completed', updated_at = now()
        WHERE o.tenant_id = v_candidate.tenant_id AND o.id = v_candidate.occurrence_id;
        INSERT INTO status_events (tenant_id, occurrence_id, from_status, to_status)
        VALUES (v_candidate.tenant_id, v_candidate.occurrence_id, 'awaiting_confirmation',
          'completed');

        -- Avança a instância de workflow ativa (se estiver em etapa citizen com auto_timeout).
        SELECT ow.id, ow.version_id, ow.current_step_id, ow.current_department_id
        INTO v_inst
        FROM occurrence_workflows ow
        WHERE ow.tenant_id = v_candidate.tenant_id
          AND ow.occurrence_id = v_candidate.occurrence_id
          AND ow.closed_at IS NULL
        FOR UPDATE;
        IF FOUND THEN
          SELECT wt.id, wt.key, wt.to_step_id, wt.visible_to_citizen
          INTO v_auto_tx
          FROM workflow_transitions wt
          WHERE wt.tenant_id = v_candidate.tenant_id
            AND wt.version_id = v_inst.version_id
            AND wt.from_step_id = v_inst.current_step_id
            AND wt.trigger = 'auto_timeout'
          LIMIT 1;
          IF FOUND THEN
            UPDATE occurrence_workflows
            SET current_step_id = v_auto_tx.to_step_id,
                current_department_id = NULL,
                step_due_at = NULL,
                entered_at = now(),
                closed_at = now(),
                updated_at = now()
            WHERE id = v_inst.id;
            INSERT INTO occurrence_step_events
              (tenant_id, instance_id, occurrence_id, from_step_id, to_step_id,
               from_department_id, transition_id, transition_key, event_kind, visible_to_citizen)
            VALUES
              (v_candidate.tenant_id, v_inst.id, v_candidate.occurrence_id, v_inst.current_step_id,
               v_auto_tx.to_step_id, v_inst.current_department_id, v_auto_tx.id, v_auto_tx.key,
               'transition', v_auto_tx.visible_to_citizen);
          END IF;
        END IF;
      END IF;
    END LOOP;
    RETURN v_count;
  END;
  $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION auto_confirm_requests() FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION auto_confirm_requests() TO app_user;
