-- Ligar o celular à conta do painel no cadastro do app
-- (docs/superpowers/specs/2026-12-10-ligar-celular-a-conta-do-painel-design.md).
-- Quem tem conta só no painel (sem celular) confirma um código no e-mail da conta e passa a
-- entrar no app pelo celular, na mesma conta.

ALTER TABLE verification_codes DROP CONSTRAINT verification_codes_purpose_check;
--> statement-breakpoint
ALTER TABLE verification_codes ADD CONSTRAINT verification_codes_purpose_check
  CHECK (purpose in ('phone_login', 'phone_change', 'panel_login', 'account_recovery', 'account_link'));
--> statement-breakpoint

-- ── Conta que pode receber o celular: ativa, não excluída e sem celular ──
-- Roda antes de existir contexto (no cadastro). Devolve só o necessário para enviar o código.

CREATE FUNCTION auth_find_linkable_account(p_email text)
  RETURNS TABLE (id uuid, email text)
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
    SELECT u.id, u.email
    FROM users u
    WHERE lower(u.email) = lower(btrim(p_email))
      AND u.phone IS NULL
      AND u.account_status = 'active'
      AND u.deleted_at IS NULL
  $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION auth_find_linkable_account(text) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION auth_find_linkable_account(text) TO app_user;
--> statement-breakpoint

-- ── Grava o celular na própria conta, depois de a API conferir o código do e-mail ──
-- Reconfere a elegibilidade no UPDATE (a conta pode ter mudado depois do envio): devolve false
-- sem gravar nada. Telefone de outra conta ativa cai em users_phone_active_idx (23505).
-- Os termos aceitos no cadastro valem para a conta; a data só muda se a versão mudou.

CREATE FUNCTION account_link_phone(p_phone text, p_email text, p_terms_version text)
  RETURNS boolean
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
  DECLARE
    v_user uuid := app_current_user();
  BEGIN
    IF v_user IS NULL THEN
      RAISE EXCEPTION 'account_link_phone: sem usuário no contexto'
        USING ERRCODE = 'insufficient_privilege';
    END IF;

    UPDATE users u SET
      phone = p_phone,
      terms_accepted_at = CASE
        WHEN u.terms_version IS DISTINCT FROM p_terms_version THEN now()
        ELSE u.terms_accepted_at
      END,
      terms_version = p_terms_version
    WHERE u.id = v_user
      AND u.phone IS NULL
      AND lower(u.email) = lower(p_email)
      AND u.account_status = 'active'
      AND u.deleted_at IS NULL;
    RETURN FOUND;
  END;
  $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION account_link_phone(text, text, text) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION account_link_phone(text, text, text) TO app_user;
