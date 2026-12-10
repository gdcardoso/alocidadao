# Ligar o celular à conta do painel — plano

**Spec:** `docs/superpowers/specs/2026-12-10-ligar-celular-a-conta-do-painel-design.md`

## Tarefas

1. **Banco** (`packages/db`)
   - Migração `0053_account_link.sql`: `account_link` no CHECK de `verification_codes.purpose`; `auth_find_linkable_account(p_email)`; `account_link_phone(p_phone, p_email, p_terms_version)` (age sobre `app_current_user()`, como `account_change_phone`).
   - `schema.ts`: CHECK com `account_link`. `_journal.json`: entrada 53.
   - `auth.ts`: `findLinkableAccount` e `linkPhone`.
   - Testes em `account.test.ts`.
2. **Contratos** (`packages/shared/src/auth.ts`): `signupResponseSchema` (sessão ou `email_link`), `linkVerifyBodySchema`.
3. **API** (`apps/api/src/auth/app-routes.ts`): `/auth/signup` responde `202 email_link` para conta elegível; `/auth/link/verify` nova. Testes em `app-routes.test.ts`, incluindo a sessão `app` recusada no painel e no backoffice.
4. **Cliente** (`packages/api-client`): `signup` devolve a união; `linkVerify`.
5. **App** (`apps/mobile`): `quase-la.tsx` segue para `ligar-conta.tsx` (nova); mensagem `link_not_allowed` em `login-flow.ts`.
6. **Verificação:** `pnpm typecheck`, `pnpm lint`, testes de `db`, `api`, `shared` e `mobile`.

## Ajuste em relação à spec

O sucesso do cadastro continua `201 { session }`, sem `status`, para não mudar o contrato atual. O caso novo responde `202 { status: 'email_link', challengeId, maskedEmail }`.
