-- J09: o aviso "encaminhada para" deixa de duplicar os avisos próprios de contestação,
-- conclusão e impedimento.
CREATE OR REPLACE FUNCTION notify_from_step_event()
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

    -- J09: contestação, conclusão e impedimento já têm aviso próprio (via status_events, com o
    -- motivo no texto). O "encaminhada" junto, no mesmo instante, era ruído e vinha por cima.
    IF NEW.event_kind = 'transition' AND EXISTS (
      SELECT 1 FROM workflow_transitions t
      WHERE t.tenant_id = NEW.tenant_id
        AND t.id = NEW.transition_id
        AND t.trigger IN ('citizen_contest', 'citizen_confirm', 'field_complete', 'field_impediment')
    ) THEN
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
