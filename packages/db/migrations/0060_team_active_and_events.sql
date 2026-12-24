-- Mover equipe para outra secretaria e desativar equipe (#23, ver
-- tasks/prd-mover-equipe-secretaria/techspec.md).
-- 1. teams.active / deactivated_at: equipe desativada sai da atribuição e não conta para desligar a
--    secretaria; o histórico e os vínculos com agentes ficam.
-- 2. team_events: trilha de quem moveu, desativou ou reativou a equipe (qualquer ator: admin,
--    gestor ou equipe Alô Cidadão no modo suporte). Só inserção.
-- 3. department_link_guard: reativar equipe conta como vínculo novo (como já valia para categoria).
-- 4. platform_tenant_detail: "Equipes" do backoffice conta só as ativas, como já conta as categorias.

ALTER TABLE teams
  ADD COLUMN active boolean NOT NULL DEFAULT true,
  ADD COLUMN deactivated_at timestamptz,
  ADD CONSTRAINT teams_deactivated_at_check
    CHECK ((active AND deactivated_at IS NULL) OR (NOT active AND deactivated_at IS NOT NULL));--> statement-breakpoint

CREATE TYPE team_event_kind AS ENUM ('moved', 'deactivated', 'reactivated');--> statement-breakpoint

CREATE TABLE team_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  team_id uuid NOT NULL,
  kind team_event_kind NOT NULL,
  -- Preenchidas na troca de secretaria (moved, ou reactivated com troca); nulas nas demais.
  from_department_id uuid,
  to_department_id uuid,
  actor_user_id uuid NOT NULL REFERENCES users(id),
  -- Papel de quem fez: admin ou gestor da prefeitura, ou equipe Alô Cidadão (modo suporte).
  actor_role text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT team_events_team_fk FOREIGN KEY (tenant_id, team_id)
    REFERENCES teams (tenant_id, id),
  CONSTRAINT team_events_from_department_fk FOREIGN KEY (tenant_id, from_department_id)
    REFERENCES departments (tenant_id, id),
  CONSTRAINT team_events_to_department_fk FOREIGN KEY (tenant_id, to_department_id)
    REFERENCES departments (tenant_id, id),
  CONSTRAINT team_events_actor_role_check
    CHECK (actor_role IN ('tenant_admin', 'manager', 'staff')),
  -- Troca exige origem e destino distintos; desativar não leva secretaria.
  CONSTRAINT team_events_departments_check CHECK (
    CASE kind
      WHEN 'moved' THEN from_department_id IS NOT NULL AND to_department_id IS NOT NULL
        AND from_department_id <> to_department_id
      WHEN 'deactivated' THEN from_department_id IS NULL AND to_department_id IS NULL
      ELSE (from_department_id IS NULL) = (to_department_id IS NULL)
    END
  )
);--> statement-breakpoint
CREATE INDEX team_events_tenant_team_created_idx
  ON team_events (tenant_id, team_id, created_at DESC);--> statement-breakpoint

-- Isolamento por prefeitura (padrão da 0002). Trilha: só leitura e inserção.
ALTER TABLE team_events ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE team_events FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY tenant_isolation ON team_events FOR ALL TO app_user
  USING (tenant_id = app_current_tenant())
  WITH CHECK (tenant_id = app_current_tenant());--> statement-breakpoint
GRANT SELECT, INSERT ON team_events TO app_user;--> statement-breakpoint

-- Igual à 0058, com equipes junto das categorias: reativar (active de false para true) sem trocar a
-- secretaria conta como vínculo novo e exige a secretaria ligada.
CREATE OR REPLACE FUNCTION department_link_guard() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
  BEGIN
    IF TG_OP = 'UPDATE' AND NEW.department_id IS NOT DISTINCT FROM OLD.department_id THEN
      -- Só categorias e equipes têm "active"; reativar uma conta como vínculo novo.
      IF TG_TABLE_NAME NOT IN ('categories', 'teams') THEN
        RETURN NEW;
      END IF;
      IF OLD.active OR NOT NEW.active THEN
        RETURN NEW;
      END IF;
    END IF;
    PERFORM 1 FROM departments
      WHERE id = NEW.department_id AND tenant_id = NEW.tenant_id AND active
      FOR SHARE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'department_inactive' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END
  $$;--> statement-breakpoint
REVOKE ALL ON FUNCTION department_link_guard() FROM PUBLIC;--> statement-breakpoint
DROP TRIGGER teams_department_link_guard ON teams;--> statement-breakpoint
CREATE TRIGGER teams_department_link_guard
  BEFORE INSERT OR UPDATE OF department_id, active ON teams
  FOR EACH ROW EXECUTE FUNCTION department_link_guard();--> statement-breakpoint

-- Igual à 0038, só com equipes ativas na contagem (as categorias já eram só as ativas).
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
        WHERE o.tenant_id = t.id AND o.status IN ('triage', 'in_progress')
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
