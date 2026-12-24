-- Etapa "Pendente (concessionária)" no Fluxo padrão (#14). Usa o valor criado na 0062, que fecha
-- um lote no executor de migrações. Ver tasks/prd-pendente-concessionaria/techspec.md.

-- Acrescenta a etapa e suas transições a uma versão que tenha as etapas de base do Fluxo padrão
-- (o Fluxo padrão e os fluxos aplicados do modelo "Buraco na via", que tem as mesmas etapas). A
-- etapa fica na secretaria do impedimento: a da categoria no Fluxo padrão, Obras no modelo.
-- Devolve false se já tinha a etapa ou se faltam as de base. Sem SECURITY DEFINER: quem chama é o
-- provisionamento (SECURITY DEFINER) ou a própria migração.
CREATE FUNCTION workflow_add_pending_utility_step(p_version_id uuid)
  RETURNS boolean
  LANGUAGE plpgsql
  SET search_path = public, pg_temp
  AS $$
  DECLARE
    v_tenant_id uuid;
    v_triagem uuid;
    v_execucao uuid;
    v_impedimento uuid;
    v_recusada uuid;
    v_pendente uuid;
    v_empty jsonb := '{"comment":false,"reason":false,"photo":false,"team":false,"dueDate":false}'::jsonb;
  BEGIN
    SELECT v.tenant_id INTO v_tenant_id FROM workflow_versions v WHERE v.id = p_version_id;
    IF v_tenant_id IS NULL THEN
      RETURN false;
    END IF;

    -- Já tem a etapa: nada a fazer (a migração pode rodar de novo).
    IF EXISTS (
      SELECT 1 FROM workflow_steps s
      WHERE s.tenant_id = v_tenant_id AND s.version_id = p_version_id
        AND s.key = 'pendente_concessionaria'
    ) THEN
      RETURN false;
    END IF;

    SELECT s.id INTO v_triagem FROM workflow_steps s
    WHERE s.tenant_id = v_tenant_id AND s.version_id = p_version_id AND s.key = 'triagem';
    SELECT s.id INTO v_execucao FROM workflow_steps s
    WHERE s.tenant_id = v_tenant_id AND s.version_id = p_version_id AND s.key = 'execucao';
    SELECT s.id INTO v_impedimento FROM workflow_steps s
    WHERE s.tenant_id = v_tenant_id AND s.version_id = p_version_id AND s.key = 'impedimento';
    SELECT s.id INTO v_recusada FROM workflow_steps s
    WHERE s.tenant_id = v_tenant_id AND s.version_id = p_version_id AND s.key = 'recusada';
    -- Versão editada à mão sem as etapas de base: fica como está.
    IF v_triagem IS NULL OR v_execucao IS NULL OR v_impedimento IS NULL OR v_recusada IS NULL THEN
      RETURN false;
    END IF;

    INSERT INTO workflow_steps
      (tenant_id, version_id, key, name, step_type, department_id, use_category_department, public_status, sla_days, is_initial, visible_to_citizen, position, sort_order)
    SELECT
      v_tenant_id, p_version_id, 'pendente_concessionaria', 'Pendente (concessionária)', 'review',
      imp.department_id, imp.use_category_department,
      'pending_utility', NULL, false, false, '{"x":560,"y":300}'::jsonb,
      (SELECT coalesce(max(s.sort_order), -1) + 1 FROM workflow_steps s
        WHERE s.tenant_id = v_tenant_id AND s.version_id = p_version_id)
    FROM workflow_steps imp
    WHERE imp.id = v_impedimento
    RETURNING id INTO v_pendente;

    -- Entradas (observação opcional e visível a quem relatou) e saídas da pendência. O sort_order
    -- de cada uma vai para o fim das saídas da etapa de origem.
    INSERT INTO workflow_transitions
      (tenant_id, version_id, from_step_id, to_step_id, key, label, trigger, allowed_actors, requirements, visible_to_citizen, auto_after_days, sort_order)
    SELECT
      v_tenant_id, p_version_id, t.from_step_id, t.to_step_id, t.key, t.label, 'manual',
      ARRAY['manager','tenant_admin'], t.requirements, t.visible_to_citizen, NULL,
      coalesce((
        SELECT max(x.sort_order) + 1 FROM workflow_transitions x
        WHERE x.tenant_id = v_tenant_id AND x.version_id = p_version_id AND x.from_step_id = t.from_step_id
      ), 0) + t.offset_order
    FROM (VALUES
      (v_triagem, v_pendente, 'pendente_concessionaria', 'Pendente da concessionária', v_empty, true, 0),
      (v_execucao, v_pendente, 'pendente_concessionaria', 'Pendente da concessionária', v_empty, true, 0),
      (v_impedimento, v_pendente, 'pendente_concessionaria', 'Pendente da concessionária', v_empty, true, 0),
      (v_pendente, v_execucao, 'retomar_execucao', 'Retomar execução',
        '{"comment":false,"reason":false,"photo":false,"team":true,"dueDate":true}'::jsonb, false, 0),
      (v_pendente, v_triagem, 'devolver_triagem', 'Devolver para triagem', v_empty, false, 1),
      (v_pendente, v_recusada, 'recusar', 'Recusar',
        '{"comment":false,"reason":true,"photo":false,"team":false,"dueDate":false}'::jsonb, true, 2)
    ) AS t(from_step_id, to_step_id, key, label, requirements, visible_to_citizen, offset_order);

    RETURN true;
  END;
  $$;--> statement-breakpoint
REVOKE ALL ON FUNCTION workflow_add_pending_utility_step(uuid) FROM PUBLIC;--> statement-breakpoint

-- Prefeituras novas: o provisionamento (0051) passa a incluir a etapa.
CREATE OR REPLACE FUNCTION provision_tenant_default_workflow(p_tenant_id uuid)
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

    -- #14: etapa "Pendente (concessionária)", acrescentada enquanto a versão ainda é rascunho.
    PERFORM workflow_add_pending_utility_step(v_version_id);

    UPDATE workflow_versions
    SET status = 'published', published_at = now()
    WHERE id = v_version_id;

    RETURN v_version_id;
  END;
  $$;--> statement-breakpoint

-- Backfill: soma a etapa à versão publicada e ao rascunho do Fluxo padrão de cada prefeitura, e
-- também a versões arquivadas que ainda têm ocorrência aberta (publicadas sem migrar as
-- instâncias), para toda ocorrência em andamento poder ir para a pendência.
-- É só acréscimo (nenhuma ocorrência muda de etapa), então a guarda de imutabilidade das versões
-- publicadas fica desligada só neste trecho, dentro da transação da migração.
ALTER TABLE workflow_steps DISABLE TRIGGER workflow_steps_immutability_guard;--> statement-breakpoint
ALTER TABLE workflow_transitions DISABLE TRIGGER workflow_transitions_immutability_guard;--> statement-breakpoint
DO $$
DECLARE
  v_version record;
  v_added integer := 0;
  v_already integer := 0;
  v_skipped integer := 0;
BEGIN
  FOR v_version IN
    SELECT v.id, v.tenant_id
    FROM workflow_versions v
    JOIN workflows w ON w.tenant_id = v.tenant_id AND w.id = v.workflow_id
    WHERE (
        w.is_default
        -- Fluxos aplicados do modelo "Buraco na via" (0061): o caso do cartão, com as mesmas etapas.
        OR w.source_template_version_id IN (
          SELECT tv.id FROM workflow_template_versions tv
          JOIN workflow_templates t ON t.id = tv.template_id
          WHERE t.name = 'Buraco na via'
        )
      )
      AND (
        v.status IN ('published', 'draft')
        OR EXISTS (
          SELECT 1 FROM occurrence_workflows ow
          WHERE ow.tenant_id = v.tenant_id AND ow.version_id = v.id AND ow.closed_at IS NULL
        )
      )
    ORDER BY v.tenant_id, v.version_number
  LOOP
    IF EXISTS (
      SELECT 1 FROM workflow_steps s
      WHERE s.tenant_id = v_version.tenant_id AND s.version_id = v_version.id
        AND s.key = 'pendente_concessionaria'
    ) THEN
      v_already := v_already + 1;
    ELSIF workflow_add_pending_utility_step(v_version.id) THEN
      v_added := v_added + 1;
    ELSE
      v_skipped := v_skipped + 1;
    END IF;
  END LOOP;
  RAISE NOTICE 'etapa Pendente (concessionária): % versões (Fluxo padrão e modelo Buraco na via) receberam, % já tinham, % sem as etapas de base ficaram como estavam', v_added, v_already, v_skipped;
END
$$;--> statement-breakpoint
ALTER TABLE workflow_steps ENABLE TRIGGER workflow_steps_immutability_guard;--> statement-breakpoint
ALTER TABLE workflow_transitions ENABLE TRIGGER workflow_transitions_immutability_guard;--> statement-breakpoint

-- Modelo "Buraco na via" (0061), versão 2: a mesma definição com a pendência da concessionária
-- em Obras (BURACO_TEMPLATE_DEFINITION no shared; o teste do banco compara). Quem aplicar o modelo
-- daqui em diante já recebe a etapa.
INSERT INTO workflow_template_versions (template_id, version_number, definition, published_by)
SELECT t.id, 2, '{"steps":[{"key":"triagem","name":"Triagem","stepType":"review","stationRole":"Central","publicStatus":"open","slaDays":2,"isInitial":true,"visibleToCitizen":false,"position":{"x":0,"y":120},"sortOrder":0},{"key":"execucao","name":"Execução","stepType":"field","stationRole":"Obras","publicStatus":"in_progress","slaDays":7,"isInitial":false,"visibleToCitizen":false,"position":{"x":280,"y":120},"sortOrder":1},{"key":"impedimento","name":"Impedimento","stepType":"review","stationRole":"Obras","publicStatus":"in_progress","slaDays":2,"isInitial":false,"visibleToCitizen":false,"position":{"x":280,"y":300},"sortOrder":2},{"key":"revisao","name":"Revisão","stepType":"review","stationRole":"Central","publicStatus":"in_progress","slaDays":2,"isInitial":false,"visibleToCitizen":false,"position":{"x":560,"y":120},"sortOrder":3},{"key":"confirmacao","name":"Confirmação","stepType":"citizen","stationRole":null,"publicStatus":"awaiting_confirmation","slaDays":7,"isInitial":false,"visibleToCitizen":false,"position":{"x":840,"y":120},"sortOrder":4},{"key":"concluida","name":"Concluída","stepType":"final","stationRole":null,"publicStatus":"completed","slaDays":null,"isInitial":false,"visibleToCitizen":false,"position":{"x":1120,"y":60},"sortOrder":5},{"key":"recusada","name":"Recusada","stepType":"final","stationRole":null,"publicStatus":"rejected","slaDays":null,"isInitial":false,"visibleToCitizen":false,"position":{"x":1120,"y":240},"sortOrder":6},{"key":"cancelada","name":"Cancelada","stepType":"final","stationRole":null,"publicStatus":"cancelled","slaDays":null,"isInitial":false,"visibleToCitizen":false,"position":{"x":1120,"y":380},"sortOrder":7},{"key":"pendente_concessionaria","name":"Pendente (concessionária)","stepType":"review","stationRole":"Obras","publicStatus":"pending_utility","slaDays":null,"isInitial":false,"visibleToCitizen":false,"position":{"x":560,"y":300},"sortOrder":8}],"transitions":[{"key":"atribuir","label":"Atribuir a uma equipe","fromStepKey":"triagem","toStepKey":"execucao","trigger":"manual","allowedActors":["manager","tenant_admin"],"requirements":{"comment":false,"reason":false,"photo":false,"team":true,"dueDate":true},"visibleToCitizen":false,"autoAfterDays":null,"sortOrder":0},{"key":"recusar","label":"Recusar","fromStepKey":"triagem","toStepKey":"recusada","trigger":"manual","allowedActors":["manager","tenant_admin"],"requirements":{"comment":false,"reason":true,"photo":false,"team":false,"dueDate":false},"visibleToCitizen":true,"autoAfterDays":null,"sortOrder":1},{"key":"cancelar","label":"Cancelar solicitação","fromStepKey":"triagem","toStepKey":"cancelada","trigger":"manual","allowedActors":["citizen"],"requirements":{"comment":false,"reason":false,"photo":false,"team":false,"dueDate":false},"visibleToCitizen":false,"autoAfterDays":null,"sortOrder":2},{"key":"concluir","label":"Concluir atividade","fromStepKey":"execucao","toStepKey":"revisao","trigger":"field_complete","allowedActors":["field_agent"],"requirements":{"comment":false,"reason":false,"photo":true,"team":false,"dueDate":false},"visibleToCitizen":false,"autoAfterDays":null,"sortOrder":0},{"key":"impedimento","label":"Registrar impedimento","fromStepKey":"execucao","toStepKey":"impedimento","trigger":"field_impediment","allowedActors":["field_agent"],"requirements":{"comment":false,"reason":false,"photo":false,"team":false,"dueDate":false},"visibleToCitizen":false,"autoAfterDays":null,"sortOrder":1},{"key":"recusar","label":"Recusar","fromStepKey":"execucao","toStepKey":"recusada","trigger":"manual","allowedActors":["manager","tenant_admin"],"requirements":{"comment":false,"reason":true,"photo":false,"team":false,"dueDate":false},"visibleToCitizen":true,"autoAfterDays":null,"sortOrder":2},{"key":"reagendar","label":"Reagendar","fromStepKey":"impedimento","toStepKey":"execucao","trigger":"manual","allowedActors":["manager","tenant_admin"],"requirements":{"comment":false,"reason":false,"photo":false,"team":false,"dueDate":true},"visibleToCitizen":false,"autoAfterDays":null,"sortOrder":0},{"key":"reatribuir","label":"Reatribuir equipe","fromStepKey":"impedimento","toStepKey":"execucao","trigger":"manual","allowedActors":["manager","tenant_admin"],"requirements":{"comment":false,"reason":false,"photo":false,"team":true,"dueDate":true},"visibleToCitizen":false,"autoAfterDays":null,"sortOrder":1},{"key":"devolver_triagem","label":"Devolver para triagem","fromStepKey":"impedimento","toStepKey":"triagem","trigger":"manual","allowedActors":["manager","tenant_admin"],"requirements":{"comment":true,"reason":false,"photo":false,"team":false,"dueDate":false},"visibleToCitizen":false,"autoAfterDays":null,"sortOrder":2},{"key":"recusar","label":"Recusar","fromStepKey":"impedimento","toStepKey":"recusada","trigger":"manual","allowedActors":["manager","tenant_admin"],"requirements":{"comment":false,"reason":true,"photo":false,"team":false,"dueDate":false},"visibleToCitizen":true,"autoAfterDays":null,"sortOrder":3},{"key":"pedir_ajuste","label":"Pedir ajuste","fromStepKey":"revisao","toStepKey":"execucao","trigger":"manual","allowedActors":["manager","tenant_admin"],"requirements":{"comment":true,"reason":false,"photo":false,"team":false,"dueDate":false},"visibleToCitizen":false,"autoAfterDays":null,"sortOrder":0},{"key":"publicar","label":"Publicar para o cidadão","fromStepKey":"revisao","toStepKey":"confirmacao","trigger":"manual","allowedActors":["manager","tenant_admin"],"requirements":{"comment":false,"reason":false,"photo":false,"team":false,"dueDate":false},"visibleToCitizen":true,"autoAfterDays":null,"sortOrder":1},{"key":"recusar","label":"Recusar","fromStepKey":"revisao","toStepKey":"recusada","trigger":"manual","allowedActors":["manager","tenant_admin"],"requirements":{"comment":false,"reason":true,"photo":false,"team":false,"dueDate":false},"visibleToCitizen":true,"autoAfterDays":null,"sortOrder":2},{"key":"confirmar","label":"Confirmar conclusão","fromStepKey":"confirmacao","toStepKey":"concluida","trigger":"citizen_confirm","allowedActors":["citizen"],"requirements":{"comment":false,"reason":false,"photo":false,"team":false,"dueDate":false},"visibleToCitizen":false,"autoAfterDays":null,"sortOrder":0},{"key":"contestar","label":"Contestar atendimento","fromStepKey":"confirmacao","toStepKey":"triagem","trigger":"citizen_contest","allowedActors":["citizen"],"requirements":{"comment":true,"reason":false,"photo":false,"team":false,"dueDate":false},"visibleToCitizen":false,"autoAfterDays":null,"sortOrder":1},{"key":"confirmacao_automatica","label":"Confirmação automática (7 dias)","fromStepKey":"confirmacao","toStepKey":"concluida","trigger":"auto_timeout","allowedActors":["system"],"requirements":{"comment":false,"reason":false,"photo":false,"team":false,"dueDate":false},"visibleToCitizen":false,"autoAfterDays":7,"sortOrder":2},{"key":"pendente_concessionaria","label":"Pendente da concessionária","fromStepKey":"triagem","toStepKey":"pendente_concessionaria","trigger":"manual","allowedActors":["manager","tenant_admin"],"requirements":{"comment":false,"reason":false,"photo":false,"team":false,"dueDate":false},"visibleToCitizen":true,"autoAfterDays":null,"sortOrder":3},{"key":"pendente_concessionaria","label":"Pendente da concessionária","fromStepKey":"execucao","toStepKey":"pendente_concessionaria","trigger":"manual","allowedActors":["manager","tenant_admin"],"requirements":{"comment":false,"reason":false,"photo":false,"team":false,"dueDate":false},"visibleToCitizen":true,"autoAfterDays":null,"sortOrder":3},{"key":"pendente_concessionaria","label":"Pendente da concessionária","fromStepKey":"impedimento","toStepKey":"pendente_concessionaria","trigger":"manual","allowedActors":["manager","tenant_admin"],"requirements":{"comment":false,"reason":false,"photo":false,"team":false,"dueDate":false},"visibleToCitizen":true,"autoAfterDays":null,"sortOrder":4},{"key":"retomar_execucao","label":"Retomar execução","fromStepKey":"pendente_concessionaria","toStepKey":"execucao","trigger":"manual","allowedActors":["manager","tenant_admin"],"requirements":{"comment":false,"reason":false,"photo":false,"team":true,"dueDate":true},"visibleToCitizen":false,"autoAfterDays":null,"sortOrder":0},{"key":"devolver_triagem","label":"Devolver para triagem","fromStepKey":"pendente_concessionaria","toStepKey":"triagem","trigger":"manual","allowedActors":["manager","tenant_admin"],"requirements":{"comment":false,"reason":false,"photo":false,"team":false,"dueDate":false},"visibleToCitizen":false,"autoAfterDays":null,"sortOrder":1},{"key":"recusar","label":"Recusar","fromStepKey":"pendente_concessionaria","toStepKey":"recusada","trigger":"manual","allowedActors":["manager","tenant_admin"],"requirements":{"comment":false,"reason":true,"photo":false,"team":false,"dueDate":false},"visibleToCitizen":true,"autoAfterDays":null,"sortOrder":2}]}'::jsonb, NULL
FROM workflow_templates t
WHERE t.name = 'Buraco na via'
  AND NOT EXISTS (
    SELECT 1 FROM workflow_template_versions tv WHERE tv.template_id = t.id AND tv.version_number = 2
  );--> statement-breakpoint

-- Transições automáticas (0052): o status da ocorrência também pode ir para pending_utility.
CREATE OR REPLACE FUNCTION process_workflow_auto_transitions()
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
        WHEN 'pending_utility' THEN 'pending_utility'::occurrence_status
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

-- Backoffice (0024 e 0038): ocorrências pendentes da concessionária contam como abertas.
CREATE OR REPLACE FUNCTION platform_tenant_summaries()
  RETURNS TABLE (
    tenant_id uuid,
    citizen_count integer,
    open_count integer,
    avg_resolution_days numeric,
    late_review_count integer,
    stale_impediment_count integer,
    active_category_count integer
  )
  LANGUAGE plpgsql STABLE SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
  #variable_conflict use_column
  BEGIN
    PERFORM platform_require_staff('platform_tenant_summaries');

    RETURN QUERY
    SELECT
      t.id,
      (SELECT count(DISTINCT r.citizen_id)::int FROM requests r WHERE r.tenant_id = t.id),
      (
        SELECT count(*)::int FROM occurrences o
        WHERE o.tenant_id = t.id AND o.status IN ('triage', 'in_progress', 'pending_utility')
      ),
      platform_avg_resolution_days(t.id),
      (
        SELECT count(*)::int FROM work_orders w
        WHERE w.tenant_id = t.id
          AND w.status = 'awaiting_review'
          AND platform_work_order_status_since(w) <= now() - interval '24 hours'
      ),
      (
        SELECT count(*)::int FROM work_orders w
        WHERE w.tenant_id = t.id
          AND w.status = 'impeded'
          AND platform_work_order_status_since(w) <= now() - interval '24 hours'
      ),
      (SELECT count(*)::int FROM categories c WHERE c.tenant_id = t.id AND c.active)
    FROM tenants t;
  END;
  $$;--> statement-breakpoint
CREATE OR REPLACE FUNCTION platform_tenant_detail(p_tenant_id uuid)
  RETURNS TABLE (
    tenant_id uuid,
    citizen_count integer,
    open_count integer,
    stale_triage_count integer,
    awaiting_review_count integer,
    late_review_count integer,
    team_count integer,
    active_agent_count integer,
    invited_agent_count integer,
    manager_count integer,
    admin_count integer,
    active_category_count integer,
    panel_user_count integer,
    avg_resolution_days numeric
  )
  LANGUAGE plpgsql STABLE SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
  #variable_conflict use_column
  BEGIN
    PERFORM platform_require_staff('platform_tenant_detail');

    RETURN QUERY
    SELECT
      t.id,
      (SELECT count(DISTINCT r.citizen_id)::int FROM requests r WHERE r.tenant_id = t.id),
      (
        SELECT count(*)::int FROM occurrences o
        WHERE o.tenant_id = t.id AND o.status IN ('triage', 'in_progress', 'pending_utility')
      ),
      (
        SELECT count(*)::int FROM occurrences o
        WHERE o.tenant_id = t.id
          AND o.status = 'triage'
          AND platform_occurrence_status_since(o) <= now() - interval '72 hours'
      ),
      (
        SELECT count(*)::int FROM work_orders w
        WHERE w.tenant_id = t.id AND w.status = 'awaiting_review'
      ),
      (
        SELECT count(*)::int FROM work_orders w
        WHERE w.tenant_id = t.id
          AND w.status = 'awaiting_review'
          AND platform_work_order_status_since(w) <= now() - interval '24 hours'
      ),
      (SELECT count(*)::int FROM teams tm WHERE tm.tenant_id = t.id AND tm.active),
      (
        SELECT count(DISTINCT m.user_id)::int FROM memberships m
        WHERE m.tenant_id = t.id AND m.role = 'field_agent' AND m.status = 'active'
      ),
      (
        SELECT count(DISTINCT m.user_id)::int FROM memberships m
        WHERE m.tenant_id = t.id AND m.role = 'field_agent' AND m.status = 'invited'
      ),
      (
        SELECT count(DISTINCT m.user_id)::int FROM memberships m
        WHERE m.tenant_id = t.id AND m.role = 'manager' AND m.status = 'active'
      ),
      (
        SELECT count(DISTINCT m.user_id)::int FROM memberships m
        WHERE m.tenant_id = t.id AND m.role = 'tenant_admin' AND m.status = 'active'
      ),
      (SELECT count(*)::int FROM categories c WHERE c.tenant_id = t.id AND c.active),
      tenant_panel_user_count(t.id),
      platform_avg_resolution_days(t.id)
    FROM tenants t
    WHERE t.id = p_tenant_id;
  END;
  $$;
