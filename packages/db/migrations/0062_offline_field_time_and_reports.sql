-- Funcionamento offline no app de campo (#22, ver tasks/prd-offline-app-campo/techspec.md).
-- 1. status_events.occurred_at: hora do campo validada das ações do agente (iniciar, concluir,
--    impedimento), já corrigida pela diferença de relógio do aparelho. Nula nos demais eventos;
--    quem lê usa coalesce(occurred_at, created_at). created_at continua sendo a chegada.
-- 2. field_reports: o que o agente registrou em campo e chegou quando a atividade já tinha mudado
--    (cancelada, reatribuída ou em status incompatível). Não muda o status; o gestor vê e dispensa.
-- 3. photos.field_report_id: fotos do registro de campo (continuam com work_order_id, então o
--    CHECK photos_owner_check e a unicidade da storage_key seguem valendo).
-- 4. notify_from_field_report: aviso field_report_received no sino, para os mesmos destinatários de
--    notify_from_status_event (admin e gestores do posto atual ou da secretaria da categoria).
-- 5. platform_work_order_status_since: "desde quando no status" pela hora do campo.

ALTER TABLE status_events ADD COLUMN occurred_at timestamptz;--> statement-breakpoint

CREATE TABLE field_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  occurrence_id uuid NOT NULL,
  work_order_id uuid NOT NULL,
  team_id uuid NOT NULL,
  agent_user_id uuid NOT NULL REFERENCES users(id),
  -- A ação que o agente fez no campo.
  action text NOT NULL,
  note text,
  impediment_reason text,
  -- Hora do campo já resolvida (corrigida e validada como em status_events.occurred_at).
  occurred_at timestamptz NOT NULL,
  -- Status em que a atividade estava quando o registro chegou.
  work_order_status work_order_status NOT NULL,
  location jsonb,
  connection jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  dismissed_at timestamptz,
  dismissed_by uuid REFERENCES users(id),
  CONSTRAINT field_reports_tenant_id_id_unique UNIQUE (tenant_id, id),
  -- Alvo da FK das fotos: a foto do registro é da mesma atividade do registro.
  CONSTRAINT field_reports_tenant_work_order_id_unique UNIQUE (tenant_id, work_order_id, id),
  CONSTRAINT field_reports_occurrence_fk FOREIGN KEY (tenant_id, occurrence_id)
    REFERENCES occurrences (tenant_id, id),
  CONSTRAINT field_reports_work_order_fk FOREIGN KEY (tenant_id, work_order_id)
    REFERENCES work_orders (tenant_id, id),
  CONSTRAINT field_reports_team_fk FOREIGN KEY (tenant_id, team_id)
    REFERENCES teams (tenant_id, id),
  CONSTRAINT field_reports_action_check
    CHECK (action IN ('start', 'complete', 'report_impediment')),
  -- Dispensa leva quem e quando, juntos.
  CONSTRAINT field_reports_dismissed_check
    CHECK ((dismissed_at IS NULL) = (dismissed_by IS NULL))
);--> statement-breakpoint
CREATE INDEX field_reports_pending_idx
  ON field_reports (tenant_id, occurrence_id) WHERE dismissed_at IS NULL;--> statement-breakpoint
CREATE INDEX field_reports_work_order_idx ON field_reports (tenant_id, work_order_id);--> statement-breakpoint

-- Isolamento por prefeitura (padrão da 0002). O painel só altera a dispensa.
ALTER TABLE field_reports ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE field_reports FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY tenant_isolation ON field_reports FOR ALL TO app_user
  USING (tenant_id = app_current_tenant())
  WITH CHECK (tenant_id = app_current_tenant());--> statement-breakpoint
GRANT SELECT, INSERT ON field_reports TO app_user;--> statement-breakpoint
GRANT UPDATE (dismissed_at, dismissed_by) ON field_reports TO app_user;--> statement-breakpoint

ALTER TABLE photos
  ADD COLUMN field_report_id uuid,
  -- Com work_order_id na chave, a foto e o registro são sempre da mesma atividade.
  ADD CONSTRAINT photos_field_report_fk FOREIGN KEY (tenant_id, work_order_id, field_report_id)
    REFERENCES field_reports (tenant_id, work_order_id, id),
  -- Foto de registro de campo é sempre de atividade.
  ADD CONSTRAINT photos_field_report_check
    CHECK (field_report_id IS NULL OR work_order_id IS NOT NULL);--> statement-breakpoint
CREATE INDEX photos_field_report_id_index ON photos (field_report_id)
  WHERE field_report_id IS NOT NULL;--> statement-breakpoint

-- ── Aviso no sino quando chega um registro de campo ──

CREATE FUNCTION notify_from_field_report()
  RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
  DECLARE
    v_protocol text;
    v_target_department_id uuid;
  BEGIN
    SELECT r.protocol INTO v_protocol
    FROM requests r
    WHERE r.tenant_id = NEW.tenant_id AND r.occurrence_id = NEW.occurrence_id
    ORDER BY r.created_at, r.id
    LIMIT 1;
    IF v_protocol IS NULL THEN
      RETURN NULL;
    END IF;

    -- Mesmo destino de notify_from_status_event (0052): posto atual da instância ativa do
    -- workflow; sem instância, a secretaria da categoria.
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
    SELECT NEW.tenant_id, u.id, 'field_report_received', v_protocol, NEW.occurrence_id,
      NEW.work_order_id,
      jsonb_build_object('fieldReportId', NEW.id, 'action', NEW.action)
    FROM users u
    WHERE u.account_status = 'active'
      AND u.deleted_at IS NULL
      AND u.id IS DISTINCT FROM NEW.agent_user_id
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

    RETURN NULL;
  END;
  $$;--> statement-breakpoint
REVOKE ALL ON FUNCTION notify_from_field_report() FROM PUBLIC;--> statement-breakpoint
CREATE TRIGGER field_reports_notify
  AFTER INSERT ON field_reports
  FOR EACH ROW EXECUTE FUNCTION notify_from_field_report();--> statement-breakpoint

-- ── "Desde quando no status" pela hora do campo (igual à 0024, com coalesce) ──

CREATE OR REPLACE FUNCTION platform_work_order_status_since(p_work_order work_orders)
  RETURNS timestamptz
  LANGUAGE sql STABLE
  SET search_path = public, pg_temp
  AS $$
    SELECT coalesce(
      (
        SELECT max(coalesce(se.occurred_at, se.created_at))
        FROM status_events se
        WHERE se.tenant_id = p_work_order.tenant_id
          AND se.work_order_id = p_work_order.id
          AND se.to_status = p_work_order.status::text
      ),
      p_work_order.updated_at
    )
  $$;
