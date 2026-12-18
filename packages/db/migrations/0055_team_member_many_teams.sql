-- Agente em várias equipes da mesma prefeitura (em cidade pequena, a mesma pessoa poda árvore e
-- limpa rua): sai o índice único (tenant_id, user_id) da 0023 e fica um índice comum para a busca
-- por pessoa. A PK (team_id, user_id) continua impedindo a mesma pessoa duas vezes na mesma equipe.

DROP INDEX "team_members_tenant_user_idx";
--> statement-breakpoint
CREATE INDEX "team_members_tenant_user_idx" ON "team_members" USING btree ("tenant_id","user_id");
--> statement-breakpoint

-- Convites pendentes na ativação: uma linha por pessoa com todas as equipes dela (antes, uma por
-- equipe, e o convite sairia repetido). O tipo de retorno muda; o resto é igual ao da 0043.
DROP FUNCTION invite_pending_agents(uuid);
--> statement-breakpoint
CREATE FUNCTION invite_pending_agents(p_tenant_id uuid)
  RETURNS TABLE (user_id uuid, name text, email text, phone text, team_names text[])
  LANGUAGE plpgsql STABLE SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
  BEGIN
    IF NOT app_is_platform_admin() THEN
      RAISE EXCEPTION 'invite_pending_agents: só o admin da plataforma'
        USING ERRCODE = 'insufficient_privilege';
    END IF;

    RETURN QUERY
      SELECT u.id, u.name, u.email, u.phone,
        ARRAY(
          SELECT t.name::text FROM team_members tm
          JOIN teams t ON t.tenant_id = tm.tenant_id AND t.id = tm.team_id
          WHERE tm.tenant_id = m.tenant_id AND tm.user_id = m.user_id
          ORDER BY lower(t.name), t.id
        )
      FROM memberships m
      JOIN users u ON u.id = m.user_id
      WHERE m.tenant_id = p_tenant_id
        AND m.role = 'field_agent'
        AND m.status IN ('invited', 'active')
        AND u.account_status = 'active'
        AND u.deleted_at IS NULL
        AND u.email IS NOT NULL
        AND NOT EXISTS (
          SELECT 1 FROM invite_deliveries d
          WHERE d.user_id = m.user_id
            AND d.tenant_id = p_tenant_id
            AND d.kind = 'agent'
        )
      ORDER BY u.name;
  END;
  $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION invite_pending_agents(uuid) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION invite_pending_agents(uuid) TO app_user;
