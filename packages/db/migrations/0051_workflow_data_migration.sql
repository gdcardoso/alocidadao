-- Migração do fluxo atual para o Workflow Padrão:
-- 1. Provisiona o workflow padrão publicado (v1) para toda prefeitura (e automaticamente
--    para prefeituras novas via trigger em tenants).
-- 2. Garante um posto central (kind = 'central') em cada prefeitura existente.
-- 3. Cria instâncias em occurrence_workflows para todas as ocorrências existentes (não juntadas)
--    na etapa equivalente ao status atual, preservando os dados sem perda.

CREATE FUNCTION provision_tenant_default_workflow(p_tenant_id uuid)
  RETURNS uuid
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
  DECLARE
    v_workflow_id uuid;
    v_version_id uuid;
    v_triagem uuid;
    v_execucao uuid;
    v_impedimento uuid;
    v_revisao uuid;
    v_confirmacao uuid;
    v_concluida uuid;
    v_recusada uuid;
    v_cancelada uuid;
    v_empty jsonb := '{"comment":false,"reason":false,"photo":false,"team":false,"dueDate":false}'::jsonb;
  BEGIN
    SELECT w.id INTO v_workflow_id
    FROM workflows w
    WHERE w.tenant_id = p_tenant_id AND w.is_default = true;

    IF v_workflow_id IS NOT NULL THEN
      SELECT v.id INTO v_version_id
      FROM workflow_versions v
      WHERE v.tenant_id = p_tenant_id
        AND v.workflow_id = v_workflow_id
        AND v.status = 'published'
      LIMIT 1;
      IF v_version_id IS NOT NULL THEN
        RETURN v_version_id;
      END IF;
    ELSE
      INSERT INTO workflows (tenant_id, name, description, is_default)
      VALUES (p_tenant_id, 'Fluxo padrão', 'Fluxo padrão do Alô Cidadão', true)
      RETURNING id INTO v_workflow_id;
    END IF;

    INSERT INTO workflow_versions (tenant_id, workflow_id, version_number, status)
    VALUES (p_tenant_id, v_workflow_id, 1, 'draft')
    RETURNING id INTO v_version_id;

    INSERT INTO workflow_steps
      (tenant_id, version_id, key, name, step_type, use_category_department, public_status, sla_days, is_initial, visible_to_citizen, position, sort_order)
    VALUES
      (p_tenant_id, v_version_id, 'triagem', 'Triagem', 'review', true, 'open', 2, true, false, '{"x":0,"y":120}'::jsonb, 0)
      RETURNING id INTO v_triagem;

    INSERT INTO workflow_steps
      (tenant_id, version_id, key, name, step_type, use_category_department, public_status, sla_days, is_initial, visible_to_citizen, position, sort_order)
    VALUES
      (p_tenant_id, v_version_id, 'execucao', 'Execução', 'field', true, 'in_progress', 7, false, false, '{"x":280,"y":120}'::jsonb, 1)
      RETURNING id INTO v_execucao;

    INSERT INTO workflow_steps
      (tenant_id, version_id, key, name, step_type, use_category_department, public_status, sla_days, is_initial, visible_to_citizen, position, sort_order)
    VALUES
      (p_tenant_id, v_version_id, 'impedimento', 'Impedimento', 'review', true, 'in_progress', 2, false, false, '{"x":280,"y":300}'::jsonb, 2)
      RETURNING id INTO v_impedimento;

    INSERT INTO workflow_steps
      (tenant_id, version_id, key, name, step_type, use_category_department, public_status, sla_days, is_initial, visible_to_citizen, position, sort_order)
    VALUES
      (p_tenant_id, v_version_id, 'revisao', 'Revisão', 'review', true, 'in_progress', 2, false, false, '{"x":560,"y":120}'::jsonb, 3)
      RETURNING id INTO v_revisao;

    INSERT INTO workflow_steps
      (tenant_id, version_id, key, name, step_type, use_category_department, public_status, sla_days, is_initial, visible_to_citizen, position, sort_order)
    VALUES
      (p_tenant_id, v_version_id, 'confirmacao', 'Confirmação', 'citizen', false, 'awaiting_confirmation', 7, false, false, '{"x":840,"y":120}'::jsonb, 4)
      RETURNING id INTO v_confirmacao;

    INSERT INTO workflow_steps
      (tenant_id, version_id, key, name, step_type, use_category_department, public_status, sla_days, is_initial, visible_to_citizen, position, sort_order)
    VALUES
      (p_tenant_id, v_version_id, 'concluida', 'Concluída', 'final', false, 'completed', NULL, false, false, '{"x":1120,"y":60}'::jsonb, 5)
      RETURNING id INTO v_concluida;

    INSERT INTO workflow_steps
      (tenant_id, version_id, key, name, step_type, use_category_department, public_status, sla_days, is_initial, visible_to_citizen, position, sort_order)
    VALUES
      (p_tenant_id, v_version_id, 'recusada', 'Recusada', 'final', false, 'rejected', NULL, false, false, '{"x":1120,"y":240}'::jsonb, 6)
      RETURNING id INTO v_recusada;

    INSERT INTO workflow_steps
      (tenant_id, version_id, key, name, step_type, use_category_department, public_status, sla_days, is_initial, visible_to_citizen, position, sort_order)
    VALUES
      (p_tenant_id, v_version_id, 'cancelada', 'Cancelada', 'final', false, 'cancelled', NULL, false, false, '{"x":1120,"y":380}'::jsonb, 7)
      RETURNING id INTO v_cancelada;

    INSERT INTO workflow_transitions
      (tenant_id, version_id, from_step_id, to_step_id, key, label, trigger, allowed_actors, requirements, visible_to_citizen, auto_after_days, sort_order)
    VALUES
      (p_tenant_id, v_version_id, v_triagem, v_execucao, 'atribuir', 'Atribuir a uma equipe', 'manual', ARRAY['manager','tenant_admin'],
        '{"comment":false,"reason":false,"photo":false,"team":true,"dueDate":true}'::jsonb, false, NULL, 0),
      (p_tenant_id, v_version_id, v_triagem, v_recusada, 'recusar', 'Recusar', 'manual', ARRAY['manager','tenant_admin'],
        '{"comment":false,"reason":true,"photo":false,"team":false,"dueDate":false}'::jsonb, true, NULL, 1),
      (p_tenant_id, v_version_id, v_triagem, v_cancelada, 'cancelar', 'Cancelar solicitação', 'manual', ARRAY['citizen'],
        v_empty, false, NULL, 2),
      (p_tenant_id, v_version_id, v_execucao, v_revisao, 'concluir', 'Concluir atividade', 'field_complete', ARRAY['field_agent'],
        v_empty, false, NULL, 0),
      (p_tenant_id, v_version_id, v_execucao, v_impedimento, 'impedimento', 'Registrar impedimento', 'field_impediment', ARRAY['field_agent'],
        v_empty, false, NULL, 1),
      (p_tenant_id, v_version_id, v_execucao, v_recusada, 'recusar', 'Recusar', 'manual', ARRAY['manager','tenant_admin'],
        '{"comment":false,"reason":true,"photo":false,"team":false,"dueDate":false}'::jsonb, true, NULL, 2),
      (p_tenant_id, v_version_id, v_impedimento, v_execucao, 'reagendar', 'Reagendar', 'manual', ARRAY['manager','tenant_admin'],
        '{"comment":false,"reason":false,"photo":false,"team":false,"dueDate":true}'::jsonb, false, NULL, 0),
      (p_tenant_id, v_version_id, v_impedimento, v_execucao, 'reatribuir', 'Reatribuir equipe', 'manual', ARRAY['manager','tenant_admin'],
        '{"comment":false,"reason":false,"photo":false,"team":true,"dueDate":true}'::jsonb, false, NULL, 1),
      (p_tenant_id, v_version_id, v_impedimento, v_triagem, 'devolver_triagem', 'Devolver para triagem', 'manual', ARRAY['manager','tenant_admin'],
        '{"comment":true,"reason":false,"photo":false,"team":false,"dueDate":false}'::jsonb, false, NULL, 2),
      (p_tenant_id, v_version_id, v_impedimento, v_recusada, 'recusar', 'Recusar', 'manual', ARRAY['manager','tenant_admin'],
        '{"comment":false,"reason":true,"photo":false,"team":false,"dueDate":false}'::jsonb, true, NULL, 3),
      (p_tenant_id, v_version_id, v_revisao, v_execucao, 'pedir_ajuste', 'Pedir ajuste', 'manual', ARRAY['manager','tenant_admin'],
        '{"comment":true,"reason":false,"photo":false,"team":false,"dueDate":false}'::jsonb, false, NULL, 0),
      (p_tenant_id, v_version_id, v_revisao, v_confirmacao, 'publicar', 'Publicar para o cidadão', 'manual', ARRAY['manager','tenant_admin'],
        v_empty, true, NULL, 1),
      (p_tenant_id, v_version_id, v_revisao, v_recusada, 'recusar', 'Recusar', 'manual', ARRAY['manager','tenant_admin'],
        '{"comment":false,"reason":true,"photo":false,"team":false,"dueDate":false}'::jsonb, true, NULL, 2),
      (p_tenant_id, v_version_id, v_confirmacao, v_concluida, 'confirmar', 'Confirmar conclusão', 'citizen_confirm', ARRAY['citizen'],
        v_empty, false, NULL, 0),
      (p_tenant_id, v_version_id, v_confirmacao, v_triagem, 'contestar', 'Contestar atendimento', 'citizen_contest', ARRAY['citizen'],
        '{"comment":true,"reason":false,"photo":false,"team":false,"dueDate":false}'::jsonb, false, NULL, 1),
      (p_tenant_id, v_version_id, v_confirmacao, v_concluida, 'confirmacao_automatica', 'Confirmação automática (7 dias)', 'auto_timeout', ARRAY['system'],
        v_empty, false, 7, 2);

    UPDATE workflow_versions
    SET status = 'published', published_at = now()
    WHERE id = v_version_id;

    RETURN v_version_id;
  END;
  $$;--> statement-breakpoint
REVOKE ALL ON FUNCTION provision_tenant_default_workflow(uuid) FROM PUBLIC;--> statement-breakpoint

CREATE FUNCTION tenants_provision_default_workflow()
  RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
  BEGIN
    PERFORM provision_tenant_default_workflow(NEW.id);
    RETURN NULL;
  END;
  $$;--> statement-breakpoint
REVOKE ALL ON FUNCTION tenants_provision_default_workflow() FROM PUBLIC;--> statement-breakpoint
CREATE TRIGGER tenants_provision_default_workflow
  AFTER INSERT ON tenants
  FOR EACH ROW EXECUTE FUNCTION tenants_provision_default_workflow();--> statement-breakpoint

-- ── Backfill de prefeituras e ocorrências já existentes ──

DO $$
DECLARE
  v_tenant record;
  v_occ record;
  v_version_id uuid;
  v_step_key text;
  v_step record;
  v_dept_id uuid;
  v_due_at timestamptz;
  v_closed_at timestamptz;
  v_instance_id uuid;
BEGIN
  FOR v_tenant IN SELECT id FROM tenants LOOP
    -- Garante posto central para prefeituras existentes.
    IF NOT EXISTS (
      SELECT 1 FROM departments d WHERE d.tenant_id = v_tenant.id AND d.kind = 'central'
    ) THEN
      IF EXISTS (
        SELECT 1 FROM departments d WHERE d.tenant_id = v_tenant.id AND d.name = 'Prefeitura'
      ) THEN
        UPDATE departments SET kind = 'central'
        WHERE tenant_id = v_tenant.id AND name = 'Prefeitura';
      ELSE
        INSERT INTO departments (tenant_id, name, kind, description)
        VALUES (v_tenant.id, 'Prefeitura', 'central', 'Posto central da prefeitura');
      END IF;
    END IF;

    v_version_id := provision_tenant_default_workflow(v_tenant.id);

    FOR v_occ IN
      SELECT
        o.id,
        o.status,
        o.created_at,
        o.updated_at,
        c.department_id AS category_department_id,
        (
          SELECT w.status
          FROM work_orders w
          WHERE w.tenant_id = o.tenant_id
            AND w.occurrence_id = o.id
            AND w.status NOT IN ('completed', 'cancelled')
          ORDER BY w.created_at DESC, w.id DESC
          LIMIT 1
        ) AS active_wo_status
      FROM occurrences o
      JOIN categories c ON c.tenant_id = o.tenant_id AND c.id = o.category_id
      WHERE o.tenant_id = v_tenant.id
        AND o.status <> 'merged'
        AND NOT EXISTS (
          SELECT 1 FROM occurrence_workflows ow
          WHERE ow.tenant_id = o.tenant_id AND ow.occurrence_id = o.id
        )
    LOOP
      v_step_key := CASE v_occ.status
        WHEN 'triage' THEN 'triagem'
        WHEN 'in_progress' THEN
          CASE v_occ.active_wo_status
            WHEN 'awaiting_review' THEN 'revisao'
            WHEN 'impeded' THEN 'impedimento'
            ELSE 'execucao'
          END
        WHEN 'awaiting_confirmation' THEN 'confirmacao'
        WHEN 'completed' THEN 'concluida'
        WHEN 'rejected' THEN 'recusada'
        WHEN 'cancelled' THEN 'cancelada'
        ELSE 'triagem'
      END;

      SELECT id, step_type, use_category_department, department_id, sla_days
      INTO v_step
      FROM workflow_steps
      WHERE tenant_id = v_tenant.id AND version_id = v_version_id AND key = v_step_key;

      v_dept_id := CASE
        WHEN v_step.use_category_department THEN v_occ.category_department_id
        ELSE v_step.department_id
      END;
      v_closed_at := CASE WHEN v_step.step_type = 'final' THEN v_occ.updated_at ELSE NULL END;
      v_due_at := CASE
        WHEN v_step.step_type = 'final' OR v_step.sla_days IS NULL THEN NULL
        ELSE v_occ.updated_at + make_interval(days => v_step.sla_days)
      END;

      INSERT INTO occurrence_workflows
        (tenant_id, occurrence_id, version_id, current_step_id, current_department_id, step_due_at, entered_at, closed_at, updated_at)
      VALUES
        (v_tenant.id, v_occ.id, v_version_id, v_step.id, v_dept_id, v_due_at, v_occ.updated_at, v_closed_at, v_occ.updated_at)
      RETURNING id INTO v_instance_id;

      INSERT INTO occurrence_step_events
        (tenant_id, instance_id, occurrence_id, to_step_id, to_department_id, event_kind, created_at)
      VALUES
        (v_tenant.id, v_instance_id, v_occ.id, v_step.id, v_dept_id, 'enter', v_occ.created_at);
    END LOOP;
  END LOOP;
END
$$;
