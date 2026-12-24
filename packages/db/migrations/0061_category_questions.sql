-- Buraco na via (#11, ver tasks/prd-buraco-na-via/techspec.md).
-- 1. Perguntas de sim/não por categoria em categories.extra_fields: até 5, só o Admin da
--    plataforma altera (a rota de categoria da prefeitura é genérica e não pode mexer nelas).
-- 2. requests.has_risk: a solicitação indica risco quando um "Sim" cai numa pergunta de risco
--    (as respostas ficam em requests.extra.answers, como eram na abertura).
-- 3. Foto de transição do painel: purpose 'transition', ligada ao evento de etapa.
-- 4. notification_completion_photo: primeira foto publicada do serviço, para a push e o e-mail.
-- 5. Modelo de catálogo "Buraco na via" (mesmo conteúdo de BURACO_TEMPLATE_DEFINITION).

-- ── 1. Perguntas da categoria ──

ALTER TABLE categories ADD CONSTRAINT categories_extra_fields_check CHECK (
  jsonb_typeof(extra_fields) = 'array' AND jsonb_array_length(extra_fields) <= 5
);--> statement-breakpoint

CREATE FUNCTION categories_questions_guard()
  RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = public, pg_temp
  AS $$
  BEGIN
    IF current_user = 'app_user' AND NOT app_is_platform_admin() THEN
      IF TG_OP = 'INSERT' AND NEW.extra_fields <> '[]'::jsonb THEN
        RAISE EXCEPTION 'questions_admin_only' USING ERRCODE = 'insufficient_privilege';
      END IF;
      IF TG_OP = 'UPDATE' AND NEW.extra_fields IS DISTINCT FROM OLD.extra_fields THEN
        RAISE EXCEPTION 'questions_admin_only' USING ERRCODE = 'insufficient_privilege';
      END IF;
    END IF;
    RETURN NEW;
  END;
  $$;--> statement-breakpoint
REVOKE ALL ON FUNCTION categories_questions_guard() FROM PUBLIC;--> statement-breakpoint
CREATE TRIGGER categories_questions_guard
  BEFORE INSERT OR UPDATE ON categories
  FOR EACH ROW EXECUTE FUNCTION categories_questions_guard();--> statement-breakpoint

-- ── 2. Risco da solicitação ──

ALTER TABLE requests ADD COLUMN has_risk boolean NOT NULL GENERATED ALWAYS AS (
  coalesce(jsonb_path_exists(extra, '$.answers[*] ? (@.risk == true && @.answer == true)'), false)
) STORED;--> statement-breakpoint
CREATE INDEX requests_has_risk_index ON requests (occurrence_id) WHERE has_risk;--> statement-breakpoint

-- ── 3. Foto de transição ──

-- O valor novo do enum não pode ser usado na mesma transação: as checagens comparam como texto.
ALTER TYPE photo_purpose ADD VALUE IF NOT EXISTS 'transition';--> statement-breakpoint
ALTER TABLE occurrence_step_events
  ADD CONSTRAINT occurrence_step_events_tenant_id_id_unique UNIQUE (tenant_id, id);--> statement-breakpoint
ALTER TABLE photos ADD COLUMN step_event_id uuid;--> statement-breakpoint
ALTER TABLE photos ADD CONSTRAINT photos_tenant_id_step_event_id_fk
  FOREIGN KEY (tenant_id, step_event_id)
  REFERENCES occurrence_step_events (tenant_id, id) ON DELETE CASCADE;--> statement-breakpoint
CREATE INDEX photos_step_event_id_index ON photos (step_event_id);--> statement-breakpoint
ALTER TABLE photos DROP CONSTRAINT photos_owner_check;--> statement-breakpoint
ALTER TABLE photos ADD CONSTRAINT photos_owner_check
  CHECK (num_nonnulls(request_id, work_order_id, step_event_id) = 1);--> statement-breakpoint
ALTER TABLE photos ADD CONSTRAINT photos_transition_check
  CHECK ((purpose::text = 'transition') = (step_event_id IS NOT NULL));--> statement-breakpoint

-- ── 4. Foto de encerramento para a notificação ──

-- O dispatcher roda sem contexto de prefeitura (o RLS esconderia as fotos): a função devolve só a
-- chave da primeira foto publicada do serviço concluído mais recente, como o detalhe do cidadão.
CREATE FUNCTION notification_completion_photo(p_request_id uuid)
  RETURNS text
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
    SELECT p.storage_key
    FROM requests r
    JOIN LATERAL (
      SELECT wo.id, wo.published_at
      FROM work_orders wo
      WHERE wo.tenant_id = r.tenant_id
        AND wo.occurrence_id = r.occurrence_id
        AND wo.status = 'completed'
      ORDER BY wo.completed_at DESC NULLS LAST, wo.created_at DESC
      LIMIT 1
    ) wo ON wo.published_at IS NOT NULL
    JOIN photos p ON p.work_order_id = wo.id
      AND p.purpose = 'completion'
      AND p.review = 'published'
    WHERE r.id = p_request_id
    ORDER BY p.created_at, p.id
    LIMIT 1
  $$;--> statement-breakpoint
REVOKE ALL ON FUNCTION notification_completion_photo(uuid) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION notification_completion_photo(uuid) TO app_user;--> statement-breakpoint

-- ── 5. Modelo de catálogo "Buraco na via" ──

WITH template AS (
  INSERT INTO workflow_templates (name, description, suggested_category)
  VALUES (
    'Buraco na via',
    'Triagem na central, execução em Obras com foto do serviço, revisão do gestor e confirmação do cidadão.',
    'Buraco na via'
  )
  ON CONFLICT (name) DO NOTHING
  RETURNING id
)
INSERT INTO workflow_template_versions (template_id, version_number, definition, published_by)
SELECT id, 1, '{"steps":[{"key":"triagem","name":"Triagem","stepType":"review","stationRole":"Central","publicStatus":"open","slaDays":2,"isInitial":true,"visibleToCitizen":false,"position":{"x":0,"y":120},"sortOrder":0},{"key":"execucao","name":"Execução","stepType":"field","stationRole":"Obras","publicStatus":"in_progress","slaDays":7,"isInitial":false,"visibleToCitizen":false,"position":{"x":280,"y":120},"sortOrder":1},{"key":"impedimento","name":"Impedimento","stepType":"review","stationRole":"Obras","publicStatus":"in_progress","slaDays":2,"isInitial":false,"visibleToCitizen":false,"position":{"x":280,"y":300},"sortOrder":2},{"key":"revisao","name":"Revisão","stepType":"review","stationRole":"Central","publicStatus":"in_progress","slaDays":2,"isInitial":false,"visibleToCitizen":false,"position":{"x":560,"y":120},"sortOrder":3},{"key":"confirmacao","name":"Confirmação","stepType":"citizen","stationRole":null,"publicStatus":"awaiting_confirmation","slaDays":7,"isInitial":false,"visibleToCitizen":false,"position":{"x":840,"y":120},"sortOrder":4},{"key":"concluida","name":"Concluída","stepType":"final","stationRole":null,"publicStatus":"completed","slaDays":null,"isInitial":false,"visibleToCitizen":false,"position":{"x":1120,"y":60},"sortOrder":5},{"key":"recusada","name":"Recusada","stepType":"final","stationRole":null,"publicStatus":"rejected","slaDays":null,"isInitial":false,"visibleToCitizen":false,"position":{"x":1120,"y":240},"sortOrder":6},{"key":"cancelada","name":"Cancelada","stepType":"final","stationRole":null,"publicStatus":"cancelled","slaDays":null,"isInitial":false,"visibleToCitizen":false,"position":{"x":1120,"y":380},"sortOrder":7}],"transitions":[{"key":"atribuir","label":"Atribuir a uma equipe","fromStepKey":"triagem","toStepKey":"execucao","trigger":"manual","allowedActors":["manager","tenant_admin"],"requirements":{"comment":false,"reason":false,"photo":false,"team":true,"dueDate":true},"visibleToCitizen":false,"autoAfterDays":null,"sortOrder":0},{"key":"recusar","label":"Recusar","fromStepKey":"triagem","toStepKey":"recusada","trigger":"manual","allowedActors":["manager","tenant_admin"],"requirements":{"comment":false,"reason":true,"photo":false,"team":false,"dueDate":false},"visibleToCitizen":true,"autoAfterDays":null,"sortOrder":1},{"key":"cancelar","label":"Cancelar solicitação","fromStepKey":"triagem","toStepKey":"cancelada","trigger":"manual","allowedActors":["citizen"],"requirements":{"comment":false,"reason":false,"photo":false,"team":false,"dueDate":false},"visibleToCitizen":false,"autoAfterDays":null,"sortOrder":2},{"key":"concluir","label":"Concluir atividade","fromStepKey":"execucao","toStepKey":"revisao","trigger":"field_complete","allowedActors":["field_agent"],"requirements":{"comment":false,"reason":false,"photo":true,"team":false,"dueDate":false},"visibleToCitizen":false,"autoAfterDays":null,"sortOrder":0},{"key":"impedimento","label":"Registrar impedimento","fromStepKey":"execucao","toStepKey":"impedimento","trigger":"field_impediment","allowedActors":["field_agent"],"requirements":{"comment":false,"reason":false,"photo":false,"team":false,"dueDate":false},"visibleToCitizen":false,"autoAfterDays":null,"sortOrder":1},{"key":"recusar","label":"Recusar","fromStepKey":"execucao","toStepKey":"recusada","trigger":"manual","allowedActors":["manager","tenant_admin"],"requirements":{"comment":false,"reason":true,"photo":false,"team":false,"dueDate":false},"visibleToCitizen":true,"autoAfterDays":null,"sortOrder":2},{"key":"reagendar","label":"Reagendar","fromStepKey":"impedimento","toStepKey":"execucao","trigger":"manual","allowedActors":["manager","tenant_admin"],"requirements":{"comment":false,"reason":false,"photo":false,"team":false,"dueDate":true},"visibleToCitizen":false,"autoAfterDays":null,"sortOrder":0},{"key":"reatribuir","label":"Reatribuir equipe","fromStepKey":"impedimento","toStepKey":"execucao","trigger":"manual","allowedActors":["manager","tenant_admin"],"requirements":{"comment":false,"reason":false,"photo":false,"team":true,"dueDate":true},"visibleToCitizen":false,"autoAfterDays":null,"sortOrder":1},{"key":"devolver_triagem","label":"Devolver para triagem","fromStepKey":"impedimento","toStepKey":"triagem","trigger":"manual","allowedActors":["manager","tenant_admin"],"requirements":{"comment":true,"reason":false,"photo":false,"team":false,"dueDate":false},"visibleToCitizen":false,"autoAfterDays":null,"sortOrder":2},{"key":"recusar","label":"Recusar","fromStepKey":"impedimento","toStepKey":"recusada","trigger":"manual","allowedActors":["manager","tenant_admin"],"requirements":{"comment":false,"reason":true,"photo":false,"team":false,"dueDate":false},"visibleToCitizen":true,"autoAfterDays":null,"sortOrder":3},{"key":"pedir_ajuste","label":"Pedir ajuste","fromStepKey":"revisao","toStepKey":"execucao","trigger":"manual","allowedActors":["manager","tenant_admin"],"requirements":{"comment":true,"reason":false,"photo":false,"team":false,"dueDate":false},"visibleToCitizen":false,"autoAfterDays":null,"sortOrder":0},{"key":"publicar","label":"Publicar para o cidadão","fromStepKey":"revisao","toStepKey":"confirmacao","trigger":"manual","allowedActors":["manager","tenant_admin"],"requirements":{"comment":false,"reason":false,"photo":false,"team":false,"dueDate":false},"visibleToCitizen":true,"autoAfterDays":null,"sortOrder":1},{"key":"recusar","label":"Recusar","fromStepKey":"revisao","toStepKey":"recusada","trigger":"manual","allowedActors":["manager","tenant_admin"],"requirements":{"comment":false,"reason":true,"photo":false,"team":false,"dueDate":false},"visibleToCitizen":true,"autoAfterDays":null,"sortOrder":2},{"key":"confirmar","label":"Confirmar conclusão","fromStepKey":"confirmacao","toStepKey":"concluida","trigger":"citizen_confirm","allowedActors":["citizen"],"requirements":{"comment":false,"reason":false,"photo":false,"team":false,"dueDate":false},"visibleToCitizen":false,"autoAfterDays":null,"sortOrder":0},{"key":"contestar","label":"Contestar atendimento","fromStepKey":"confirmacao","toStepKey":"triagem","trigger":"citizen_contest","allowedActors":["citizen"],"requirements":{"comment":true,"reason":false,"photo":false,"team":false,"dueDate":false},"visibleToCitizen":false,"autoAfterDays":null,"sortOrder":1},{"key":"confirmacao_automatica","label":"Confirmação automática (7 dias)","fromStepKey":"confirmacao","toStepKey":"concluida","trigger":"auto_timeout","allowedActors":["system"],"requirements":{"comment":false,"reason":false,"photo":false,"team":false,"dueDate":false},"visibleToCitizen":false,"autoAfterDays":7,"sortOrder":2}]}'::jsonb, NULL FROM template;
