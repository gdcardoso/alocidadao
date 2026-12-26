-- Auditoria (A280, crítica 70): filtro "só mudanças", que deixa de fora o que só consulta (entrar
-- e sair do modo suporte, consultar os cidadãos). Essas linhas tomavam a lista e escondiam as
-- mudanças de verdade. Mesma função de 0026, com p_hide_support (falso: tudo, como antes).

DROP FUNCTION platform_audit_events(uuid, uuid, date, date, integer, integer);
--> statement-breakpoint
CREATE FUNCTION platform_audit_events(
  p_tenant_id uuid,
  p_staff_user_id uuid,
  p_from date,
  p_to date,
  p_hide_support boolean,
  p_limit integer,
  p_offset integer
)
  RETURNS TABLE (
    id uuid,
    created_at timestamptz,
    staff_name text,
    tenant_id uuid,
    tenant_name text,
    action text,
    target_type text,
    target_label text,
    total bigint
  )
  LANGUAGE plpgsql STABLE SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
  #variable_conflict use_column
  BEGIN
    IF NOT app_is_platform_admin() THEN
      RAISE EXCEPTION 'platform_audit_events: só o admin da plataforma'
        USING ERRCODE = 'insufficient_privilege';
    END IF;

    RETURN QUERY
    WITH page AS (
      SELECT e.*, count(*) OVER () AS total
      FROM staff_audit_events e
      WHERE (p_tenant_id IS NULL OR e.tenant_id = p_tenant_id)
        AND (p_staff_user_id IS NULL OR e.staff_user_id = p_staff_user_id)
        AND (NOT p_hide_support OR e.action NOT IN ('support.enter', 'support.leave', 'tenant.citizens_view'))
        AND (p_from IS NULL OR e.created_at >= p_from::timestamp AT TIME ZONE 'America/Sao_Paulo')
        AND (
          p_to IS NULL
          OR e.created_at < (p_to + 1)::timestamp AT TIME ZONE 'America/Sao_Paulo'
        )
      ORDER BY e.created_at DESC, e.id DESC
      LIMIT p_limit OFFSET p_offset
    )
    SELECT
      p.id,
      p.created_at,
      s.name,
      p.tenant_id,
      t.display_name,
      p.action,
      p.target_type,
      coalesce(
        CASE
          WHEN p.target_type = 'team' THEN (
            SELECT tm.name FROM teams tm WHERE tm.tenant_id = p.tenant_id AND tm.id = p.target_id
          )
          WHEN p.target_type = 'category' THEN (
            SELECT c.name FROM categories c WHERE c.tenant_id = p.tenant_id AND c.id = p.target_id
          )
          WHEN p.target_type = 'department' THEN (
            SELECT d.name FROM departments d
            WHERE d.tenant_id = p.tenant_id AND d.id = p.target_id
          )
          WHEN p.target_type = 'occurrence' THEN (
            SELECT r.protocol FROM requests r
            WHERE r.tenant_id = p.tenant_id AND r.occurrence_id = p.target_id
            ORDER BY r.created_at, r.id
            LIMIT 1
          )
          WHEN p.target_type = 'work_order' THEN (
            SELECT r.protocol
            FROM work_orders w
            JOIN requests r ON r.tenant_id = w.tenant_id AND r.occurrence_id = w.occurrence_id
            WHERE w.tenant_id = p.tenant_id AND w.id = p.target_id
            ORDER BY r.created_at, r.id
            LIMIT 1
          )
          WHEN p.target_type IN ('agent', 'manager', 'staff', 'user') THEN (
            SELECT CASE WHEN u.deleted_at IS NOT NULL THEN 'Conta excluída' ELSE u.name END
            FROM users u WHERE u.id = p.target_id
          )
          WHEN p.target_type = 'tenant' THEN (
            SELECT tt.display_name FROM tenants tt WHERE tt.id = p.target_id
          )
          WHEN p.target_type = 'municipality' THEN (
            SELECT m.name || ' — ' || m.state
            FROM municipalities m WHERE m.ibge_code = p.details ->> 'ibgeCode'
          )
        END,
        '—'
      ),
      p.total
    FROM page p
    JOIN users s ON s.id = p.staff_user_id
    LEFT JOIN tenants t ON t.id = p.tenant_id
    ORDER BY p.created_at DESC, p.id DESC;
  END;
  $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION platform_audit_events(uuid, uuid, date, date, boolean, integer, integer) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION platform_audit_events(uuid, uuid, date, date, boolean, integer, integer) TO app_user;
