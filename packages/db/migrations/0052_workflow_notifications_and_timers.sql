-- Notificações por posto atual do workflow e transições automáticas por prazo.

-- ── Atualiza notify_from_status_event para usar o posto atual da instância do workflow ──

CREATE OR REPLACE FUNCTION notify_from_status_event()
  RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
  DECLARE
    v_citizen_id uuid;
    v_protocol text;
    v_kind text;
    v_bell_kind text;
    v_bell_details jsonb;
    v_target_department_id uuid;
  BEGIN
    IF NEW.work_order_id IS NOT NULL THEN
      SELECT r.protocol INTO v_protocol
      FROM requests r
      WHERE r.tenant_id = NEW.tenant_id AND r.occurrence_id = NEW.occurrence_id
      ORDER BY r.created_at, r.id
      LIMIT 1;
      IF v_protocol IS NULL THEN
        RETURN NULL;
      END IF;

      IF NEW.from_status IS NULL AND NEW.to_status = 'assigned' THEN
        v_kind := 'work_order_assigned';
      ELSIF NEW.to_status = 'rework_requested' THEN
        v_kind := 'work_order_rework';
      END IF;
      IF v_kind IS NOT NULL THEN
        INSERT INTO notification_outbox (tenant_id, user_id, channel, kind, protocol, work_order_id)
        SELECT NEW.tenant_id, tm.user_id, 'push', v_kind, v_protocol, NEW.work_order_id
        FROM work_orders wo
        JOIN team_members tm ON tm.tenant_id = wo.tenant_id AND tm.team_id = wo.team_id
        JOIN users u ON u.id = tm.user_id
        WHERE wo.tenant_id = NEW.tenant_id
          AND wo.id = NEW.work_order_id
          AND u.account_status = 'active'
          AND u.deleted_at IS NULL
          AND tm.user_id IS DISTINCT FROM NEW.actor_user_id
          AND EXISTS (
            SELECT 1 FROM memberships m
            WHERE m.tenant_id = NEW.tenant_id
              AND m.user_id = tm.user_id
              AND m.role = 'field_agent'
              AND m.status = 'active'
          );
      END IF;

      IF NEW.to_status = 'awaiting_review' THEN
        v_bell_kind := 'work_order_completed';
        v_bell_details := jsonb_build_object('withPhotos', EXISTS (
          SELECT 1 FROM photos p
          WHERE p.tenant_id = NEW.tenant_id
            AND p.work_order_id = NEW.work_order_id
            AND p.purpose = 'completion'
            AND p.created_at = now()
        ));
      ELSIF NEW.to_status = 'impeded' THEN
        v_bell_kind := 'work_order_impeded';
      END IF;

    ELSIF NEW.request_id IS NOT NULL THEN
      SELECT r.citizen_id, r.protocol INTO v_citizen_id, v_protocol
      FROM requests r
      WHERE r.tenant_id = NEW.tenant_id AND r.id = NEW.request_id;
      IF v_protocol IS NULL THEN
        RETURN NULL;
      END IF;

      IF NEW.from_status IS NOT NULL
        AND NEW.actor_user_id IS DISTINCT FROM v_citizen_id
        AND NEW.to_status <> 'completed' THEN
        v_kind := CASE NEW.to_status
          WHEN 'in_progress' THEN 'request_in_progress'
          WHEN 'rejected' THEN 'request_rejected'
          WHEN 'awaiting_confirmation' THEN 'request_awaiting_confirmation'
          WHEN 'open' THEN 'request_reopened'
        END;
      END IF;
      IF v_kind IS NOT NULL THEN
        INSERT INTO notification_outbox (tenant_id, user_id, channel, kind, protocol, request_id)
        SELECT NEW.tenant_id, u.id, c.channel, v_kind, v_protocol, NEW.request_id
        FROM users u
        CROSS JOIN (VALUES ('push'), ('email')) AS c(channel)
        WHERE u.id = v_citizen_id
          AND u.account_status = 'active'
          AND u.deleted_at IS NULL
          AND (c.channel = 'push' OR v_kind = 'request_awaiting_confirmation');
      END IF;

      IF NEW.from_status IS NULL AND NEW.to_status = 'open'
        AND NOT EXISTS (
          SELECT 1 FROM requests r
          WHERE r.tenant_id = NEW.tenant_id
            AND r.occurrence_id = NEW.occurrence_id
            AND r.id <> NEW.request_id
        ) THEN
        v_bell_kind := 'occurrence_new';
      ELSIF NEW.from_status = 'awaiting_confirmation' AND NEW.to_status = 'open'
        AND NEW.actor_user_id = v_citizen_id THEN
        v_bell_kind := 'request_contested';
      ELSIF NEW.to_status = 'cancelled' AND NEW.actor_user_id = v_citizen_id THEN
        v_bell_kind := 'request_cancelled';
      END IF;
    END IF;

    IF v_bell_kind IS NOT NULL THEN
      -- Posto atual da instância ativa; fallback para o setor da categoria.
      SELECT COALESCE(ow.current_department_id, cat.department_id)
      INTO v_target_department_id
      FROM occurrences o
      JOIN categories cat ON cat.tenant_id = o.tenant_id AND cat.id = o.category_id
      LEFT JOIN occurrence_workflows ow
        ON ow.tenant_id = o.tenant_id
        AND ow.occurrence_id = o.id
        AND ow.closed_at IS NULL
      WHERE o.tenant_id = NEW.tenant_id AND o.id = NEW.occurrence_id;

      INSERT INTO panel_notifications
        (tenant_id, user_id, kind, protocol, occurrence_id, work_order_id, details)
      SELECT NEW.tenant_id, u.id, v_bell_kind, v_protocol, NEW.occurrence_id, NEW.work_order_id,
        v_bell_details
      FROM users u
      WHERE u.account_status = 'active'
        AND u.deleted_at IS NULL
        AND u.id IS DISTINCT FROM NEW.actor_user_id
        AND EXISTS (
          SELECT 1 FROM memberships m
          WHERE m.tenant_id = NEW.tenant_id
            AND m.user_id = u.id
            AND m.status = 'active'
            AND (
              m.role = 'tenant_admin'
              OR (
                m.role = 'manager'
                AND v_target_department_id IS NOT NULL
                AND EXISTS (
                  SELECT 1 FROM department_managers dm
                  WHERE dm.tenant_id = NEW.tenant_id
                    AND dm.department_id = v_target_department_id
                    AND dm.user_id = u.id
                )
              )
            )
        );
    END IF;

    RETURN NULL;
  END;
  $$;--> statement-breakpoint

-- ── Notifica gestores do novo posto ao encaminhar etapa no workflow ──

CREATE FUNCTION notify_from_step_event()
  RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
  DECLARE
    v_step_type workflow_step_type;
    v_step_name text;
    v_dept_name text;
    v_protocol text;
  BEGIN
    IF NEW.event_kind NOT IN ('transition', 'reclassify')
      OR NEW.to_step_id IS NULL
      OR NEW.to_department_id IS NULL THEN
      RETURN NULL;
    END IF;

    -- Evita duplicar aviso quando permaneceu no mesmo posto numa transição normal
    -- (eventos de conclusão/impedimento/contestação já avisam via status_events).
    IF NEW.event_kind = 'transition'
      AND NEW.from_department_id IS NOT DISTINCT FROM NEW.to_department_id THEN
      RETURN NULL;
    END IF;

    SELECT s.step_type, s.name INTO v_step_type, v_step_name
    FROM workflow_steps s
    WHERE s.tenant_id = NEW.tenant_id AND s.id = NEW.to_step_id;
    IF v_step_type NOT IN ('review', 'field') THEN
      RETURN NULL;
    END IF;

    SELECT d.name INTO v_dept_name
    FROM departments d
    WHERE d.tenant_id = NEW.tenant_id AND d.id = NEW.to_department_id;

    SELECT r.protocol INTO v_protocol
    FROM requests r
    WHERE r.tenant_id = NEW.tenant_id AND r.occurrence_id = NEW.occurrence_id
    ORDER BY r.created_at, r.id
    LIMIT 1;
    IF v_protocol IS NULL THEN
      RETURN NULL;
    END IF;

    INSERT INTO panel_notifications
      (tenant_id, user_id, kind, protocol, occurrence_id, details)
    SELECT
      NEW.tenant_id,
      u.id,
      'workflow_step_entered',
      v_protocol,
      NEW.occurrence_id,
      jsonb_build_object('stepName', v_step_name, 'departmentName', v_dept_name)
    FROM users u
    WHERE u.account_status = 'active'
      AND u.deleted_at IS NULL
      AND u.id IS DISTINCT FROM NEW.actor_user_id
      AND EXISTS (
        SELECT 1 FROM memberships m
        WHERE m.tenant_id = NEW.tenant_id
          AND m.user_id = u.id
          AND m.status = 'active'
          AND (
            m.role = 'tenant_admin'
            OR (
              m.role = 'manager'
              AND EXISTS (
                SELECT 1 FROM department_managers dm
                WHERE dm.tenant_id = NEW.tenant_id
                  AND dm.department_id = NEW.to_department_id
                  AND dm.user_id = u.id
              )
            )
          )
      );

    RETURN NULL;
  END;
  $$;--> statement-breakpoint
REVOKE ALL ON FUNCTION notify_from_step_event() FROM PUBLIC;--> statement-breakpoint
CREATE TRIGGER occurrence_step_events_notify
  AFTER INSERT ON occurrence_step_events
  FOR EACH ROW EXECUTE FUNCTION notify_from_step_event();--> statement-breakpoint

-- ── Transições automáticas de workflow vencidas (etapa citizen ou qualquer etapa com auto_timeout) ──

CREATE FUNCTION process_workflow_auto_transitions()
  RETURNS int
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
  DECLARE
    v_cand record;
    v_to_step record;
    v_from_step record;
    v_cat_dept_id uuid;
    v_to_dept_id uuid;
    v_new_occ_status occurrence_status;
    v_old_occ_status occurrence_status;
    v_due_at timestamptz;
    v_closed_at timestamptz;
    v_req record;
    v_wo record;
    v_count int := 0;
  BEGIN
    FOR v_cand IN
      SELECT
        ow.id AS instance_id,
        ow.tenant_id,
        ow.occurrence_id,
        ow.version_id,
        ow.current_step_id,
        ow.current_department_id,
        wt.id AS transition_id,
        wt.key AS transition_key,
        wt.to_step_id,
        wt.visible_to_citizen,
        wt.auto_after_days
      FROM occurrence_workflows ow
      JOIN workflow_transitions wt
        ON wt.tenant_id = ow.tenant_id
        AND wt.version_id = ow.version_id
        AND wt.from_step_id = ow.current_step_id
        AND wt.trigger = 'auto_timeout'
        AND wt.auto_after_days IS NOT NULL
      WHERE ow.closed_at IS NULL
        AND ow.entered_at <= now() - make_interval(days => wt.auto_after_days)
      ORDER BY ow.entered_at, ow.id
      LIMIT 100
    LOOP
      PERFORM 1
      FROM occurrences o
      WHERE o.tenant_id = v_cand.tenant_id AND o.id = v_cand.occurrence_id
      FOR UPDATE SKIP LOCKED;
      CONTINUE WHEN NOT FOUND;

      PERFORM 1
      FROM occurrence_workflows ow
      WHERE ow.id = v_cand.instance_id
        AND ow.closed_at IS NULL
        AND ow.current_step_id = v_cand.current_step_id
        AND ow.entered_at <= now() - make_interval(days => v_cand.auto_after_days)
      FOR UPDATE SKIP LOCKED;
      CONTINUE WHEN NOT FOUND;

      SELECT step_type, public_status INTO v_from_step
      FROM workflow_steps WHERE id = v_cand.current_step_id;

      SELECT id, step_type, department_id, use_category_department, public_status, sla_days
      INTO v_to_step
      FROM workflow_steps WHERE id = v_cand.to_step_id;

      SELECT o.status, c.department_id INTO v_old_occ_status, v_cat_dept_id
      FROM occurrences o
      JOIN categories c ON c.tenant_id = o.tenant_id AND c.id = o.category_id
      WHERE o.tenant_id = v_cand.tenant_id AND o.id = v_cand.occurrence_id;

      IF v_from_step.step_type = 'citizen' THEN
        -- Confirma solicitações pendentes vencidas; fecha a ocorrência quando todas concluírem.
        FOR v_req IN
          SELECT r.id
          FROM requests r
          WHERE r.tenant_id = v_cand.tenant_id
            AND r.occurrence_id = v_cand.occurrence_id
            AND r.status = 'awaiting_confirmation'
            AND r.status_changed_at <= now() - make_interval(days => v_cand.auto_after_days)
          FOR UPDATE SKIP LOCKED
        LOOP
          UPDATE requests
          SET status = v_to_step.public_status, status_changed_at = now(), updated_at = now()
          WHERE id = v_req.id;
          INSERT INTO status_events (tenant_id, occurrence_id, request_id, from_status, to_status)
          VALUES (v_cand.tenant_id, v_cand.occurrence_id, v_req.id, 'awaiting_confirmation', v_to_step.public_status::text);
        END LOOP;

        IF EXISTS (
          SELECT 1 FROM requests r
          WHERE r.tenant_id = v_cand.tenant_id
            AND r.occurrence_id = v_cand.occurrence_id
            AND r.status = 'awaiting_confirmation'
        ) THEN
          CONTINUE;
        END IF;
      ELSE
        -- Etapa não-cidadão: cancela atividade ativa (se houver) antes de avançar.
        FOR v_wo IN
          SELECT id, status FROM work_orders
          WHERE tenant_id = v_cand.tenant_id
            AND occurrence_id = v_cand.occurrence_id
            AND status NOT IN ('completed', 'cancelled')
          FOR UPDATE
        LOOP
          UPDATE work_orders SET status = 'cancelled', updated_at = now() WHERE id = v_wo.id;
          INSERT INTO status_events (tenant_id, occurrence_id, work_order_id, from_status, to_status)
          VALUES (v_cand.tenant_id, v_cand.occurrence_id, v_wo.id, v_wo.status::text, 'cancelled');
        END LOOP;

        IF v_to_step.public_status <> v_from_step.public_status THEN
          FOR v_req IN
            SELECT r.id, r.status FROM requests r
            WHERE r.tenant_id = v_cand.tenant_id
              AND r.occurrence_id = v_cand.occurrence_id
              AND r.status NOT IN ('completed', 'cancelled', 'rejected')
            FOR UPDATE
          LOOP
            UPDATE requests
            SET status = v_to_step.public_status, status_changed_at = now(), updated_at = now()
            WHERE id = v_req.id;
            INSERT INTO status_events (tenant_id, occurrence_id, request_id, from_status, to_status)
            VALUES (v_cand.tenant_id, v_cand.occurrence_id, v_req.id, v_req.status::text, v_to_step.public_status::text);
          END LOOP;
        END IF;
      END IF;

      v_to_dept_id := CASE
        WHEN v_to_step.use_category_department THEN v_cat_dept_id
        ELSE v_to_step.department_id
      END;
      v_closed_at := CASE WHEN v_to_step.step_type = 'final' THEN now() ELSE NULL END;
      v_due_at := CASE
        WHEN v_to_step.step_type = 'final' OR v_to_step.sla_days IS NULL THEN NULL
        ELSE now() + make_interval(days => v_to_step.sla_days)
      END;

      UPDATE occurrence_workflows
      SET current_step_id = v_to_step.id,
          current_department_id = v_to_dept_id,
          step_due_at = v_due_at,
          entered_at = now(),
          closed_at = v_closed_at,
          updated_at = now()
      WHERE id = v_cand.instance_id;

      INSERT INTO occurrence_step_events
        (tenant_id, instance_id, occurrence_id, from_step_id, to_step_id,
         from_department_id, to_department_id, transition_id, transition_key,
         event_kind, visible_to_citizen)
      VALUES
        (v_cand.tenant_id, v_cand.instance_id, v_cand.occurrence_id, v_cand.current_step_id, v_to_step.id,
         v_cand.current_department_id, v_to_dept_id, v_cand.transition_id, v_cand.transition_key,
         'transition', v_cand.visible_to_citizen);

      v_new_occ_status := CASE v_to_step.public_status
        WHEN 'open' THEN 'triage'::occurrence_status
        WHEN 'in_progress' THEN 'in_progress'::occurrence_status
        WHEN 'awaiting_confirmation' THEN 'awaiting_confirmation'::occurrence_status
        WHEN 'completed' THEN 'completed'::occurrence_status
        WHEN 'rejected' THEN 'rejected'::occurrence_status
        WHEN 'cancelled' THEN 'cancelled'::occurrence_status
      END;

      IF v_new_occ_status <> v_old_occ_status THEN
        UPDATE occurrences
        SET status = v_new_occ_status, updated_at = now()
        WHERE tenant_id = v_cand.tenant_id AND id = v_cand.occurrence_id;
        INSERT INTO status_events (tenant_id, occurrence_id, from_status, to_status)
        VALUES (v_cand.tenant_id, v_cand.occurrence_id, v_old_occ_status::text, v_new_occ_status::text);
      END IF;

      v_count := v_count + 1;
    END LOOP;
    RETURN v_count;
  END;
  $$;--> statement-breakpoint
REVOKE ALL ON FUNCTION process_workflow_auto_transitions() FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION process_workflow_auto_transitions() TO app_user;--> statement-breakpoint

-- ── Mantém auto_confirm_requests sincronizado com occurrence_workflows ──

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
