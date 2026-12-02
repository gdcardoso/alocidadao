-- RLS, permissões e guardas de imutabilidade do Workflow de Postos
-- (ver docs/decisoes/0001-isolamento-por-prefeitura.md).
-- Escrita em postos (departments), workflows, etapas, transições, templates e
-- categories.workflow_id é restrita no banco a app_is_platform_admin().

-- ── departments (posto): prefeitura só lê; só platform_admin escreve ──

DROP POLICY tenant_isolation ON departments;--> statement-breakpoint
CREATE POLICY departments_select ON departments FOR SELECT TO app_user
  USING (tenant_id = app_current_tenant());--> statement-breakpoint
CREATE POLICY departments_insert ON departments FOR INSERT TO app_user
  WITH CHECK (tenant_id = app_current_tenant() AND app_is_platform_admin());--> statement-breakpoint
CREATE POLICY departments_update ON departments FOR UPDATE TO app_user
  USING (tenant_id = app_current_tenant() AND app_is_platform_admin())
  WITH CHECK (tenant_id = app_current_tenant() AND app_is_platform_admin());--> statement-breakpoint
CREATE POLICY departments_delete ON departments FOR DELETE TO app_user
  USING (tenant_id = app_current_tenant() AND app_is_platform_admin());--> statement-breakpoint

-- ── Tabelas globais de templates: equipe interna lê; só platform_admin escreve ──

DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['workflow_templates', 'workflow_template_versions']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY %I ON %I FOR SELECT TO app_user USING (app_is_platform_staff())',
      t || '_select', t
    );
    EXECUTE format(
      'CREATE POLICY %I ON %I FOR INSERT TO app_user WITH CHECK (app_is_platform_admin())',
      t || '_insert', t
    );
    EXECUTE format(
      'CREATE POLICY %I ON %I FOR UPDATE TO app_user USING (app_is_platform_admin()) WITH CHECK (app_is_platform_admin())',
      t || '_update', t
    );
    EXECUTE format(
      'CREATE POLICY %I ON %I FOR DELETE TO app_user USING (app_is_platform_admin())',
      t || '_delete', t
    );
  END LOOP;
END
$$;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON workflow_templates, workflow_template_versions TO app_user;--> statement-breakpoint

-- ── Tabelas de configuração de workflow da prefeitura: prefeitura lê; só platform_admin escreve ──

DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['workflows', 'workflow_versions', 'workflow_steps', 'workflow_transitions']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY %I ON %I FOR SELECT TO app_user USING (tenant_id = app_current_tenant())',
      t || '_select', t
    );
    EXECUTE format(
      'CREATE POLICY %I ON %I FOR INSERT TO app_user WITH CHECK (tenant_id = app_current_tenant() AND app_is_platform_admin())',
      t || '_insert', t
    );
    EXECUTE format(
      'CREATE POLICY %I ON %I FOR UPDATE TO app_user USING (tenant_id = app_current_tenant() AND app_is_platform_admin()) WITH CHECK (tenant_id = app_current_tenant() AND app_is_platform_admin())',
      t || '_update', t
    );
    EXECUTE format(
      'CREATE POLICY %I ON %I FOR DELETE TO app_user USING (tenant_id = app_current_tenant() AND app_is_platform_admin())',
      t || '_delete', t
    );
  END LOOP;
END
$$;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON
  workflows, workflow_versions, workflow_steps, workflow_transitions
  TO app_user;--> statement-breakpoint

-- ── Instâncias e histórico de etapas: isolamento por prefeitura ──

ALTER TABLE occurrence_workflows ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE occurrence_workflows FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY tenant_isolation ON occurrence_workflows FOR ALL TO app_user
  USING (tenant_id = app_current_tenant())
  WITH CHECK (tenant_id = app_current_tenant());--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON occurrence_workflows TO app_user;--> statement-breakpoint

ALTER TABLE occurrence_step_events ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE occurrence_step_events FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY tenant_isolation ON occurrence_step_events FOR ALL TO app_user
  USING (tenant_id = app_current_tenant())
  WITH CHECK (tenant_id = app_current_tenant());--> statement-breakpoint
-- Histórico de etapas é trilha de auditoria: somente inserção.
GRANT SELECT, INSERT ON occurrence_step_events TO app_user;--> statement-breakpoint

-- ── Guarda em categories.workflow_id: só platform_admin define ou altera ──

CREATE FUNCTION categories_workflow_guard()
  RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = public, pg_temp
  AS $$
  BEGIN
    IF current_user = 'app_user' AND NOT app_is_platform_admin() THEN
      IF TG_OP = 'INSERT' AND NEW.workflow_id IS NOT NULL THEN
        RAISE EXCEPTION 'workflow_admin_only' USING ERRCODE = 'insufficient_privilege';
      END IF;
      IF TG_OP = 'UPDATE' AND NEW.workflow_id IS DISTINCT FROM OLD.workflow_id THEN
        RAISE EXCEPTION 'workflow_admin_only' USING ERRCODE = 'insufficient_privilege';
      END IF;
    END IF;
    RETURN NEW;
  END;
  $$;--> statement-breakpoint
REVOKE ALL ON FUNCTION categories_workflow_guard() FROM PUBLIC;--> statement-breakpoint
CREATE TRIGGER categories_workflow_guard
  BEFORE INSERT OR UPDATE ON categories
  FOR EACH ROW EXECUTE FUNCTION categories_workflow_guard();--> statement-breakpoint

-- ── Guarda de imutabilidade de versões publicadas/arquivadas ──

CREATE FUNCTION workflow_versions_immutability_guard()
  RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = public, pg_temp
  AS $$
  BEGIN
    IF TG_OP = 'DELETE' THEN
      IF OLD.status <> 'draft' THEN
        RAISE EXCEPTION 'workflow_version_immutable' USING ERRCODE = 'check_violation';
      END IF;
      RETURN OLD;
    END IF;
    IF OLD.status = 'archived' THEN
      RAISE EXCEPTION 'workflow_version_immutable' USING ERRCODE = 'check_violation';
    END IF;
    IF OLD.status = 'published' AND (
      NEW.status <> 'archived'
      OR NEW.version_number <> OLD.version_number
      OR NEW.workflow_id <> OLD.workflow_id
    ) THEN
      RAISE EXCEPTION 'workflow_version_immutable' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END;
  $$;--> statement-breakpoint
REVOKE ALL ON FUNCTION workflow_versions_immutability_guard() FROM PUBLIC;--> statement-breakpoint
CREATE TRIGGER workflow_versions_immutability_guard
  BEFORE UPDATE OR DELETE ON workflow_versions
  FOR EACH ROW EXECUTE FUNCTION workflow_versions_immutability_guard();--> statement-breakpoint

CREATE FUNCTION workflow_version_children_guard()
  RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = public, pg_temp
  AS $$
  DECLARE
    v_status workflow_version_status;
    v_version_id uuid;
  BEGIN
    v_version_id := COALESCE(NEW.version_id, OLD.version_id);
    SELECT status INTO v_status FROM workflow_versions WHERE id = v_version_id;
    IF v_status IS NOT NULL AND v_status <> 'draft' THEN
      RAISE EXCEPTION 'workflow_version_immutable' USING ERRCODE = 'check_violation';
    END IF;
    IF TG_OP = 'DELETE' THEN
      RETURN OLD;
    END IF;
    RETURN NEW;
  END;
  $$;--> statement-breakpoint
REVOKE ALL ON FUNCTION workflow_version_children_guard() FROM PUBLIC;--> statement-breakpoint
CREATE TRIGGER workflow_steps_immutability_guard
  BEFORE INSERT OR UPDATE OR DELETE ON workflow_steps
  FOR EACH ROW EXECUTE FUNCTION workflow_version_children_guard();--> statement-breakpoint
CREATE TRIGGER workflow_transitions_immutability_guard
  BEFORE INSERT OR UPDATE OR DELETE ON workflow_transitions
  FOR EACH ROW EXECUTE FUNCTION workflow_version_children_guard();
