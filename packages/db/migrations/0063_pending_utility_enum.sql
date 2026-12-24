-- Status "Pendente (concessionária)" (#14): a ocorrência espera a concessionária de água e esgoto
-- consertar a rede antes do serviço da prefeitura.
-- O Postgres não deixa usar um valor de enum na transação que o criou; o marcador abaixo faz o
-- executor de migrações (src/migrator.ts) dar commit antes das próximas, que usam o valor.
-- migrator: commit-after
ALTER TYPE "public"."request_status" ADD VALUE IF NOT EXISTS 'pending_utility' AFTER 'in_progress';--> statement-breakpoint
ALTER TYPE "public"."occurrence_status" ADD VALUE IF NOT EXISTS 'pending_utility' AFTER 'in_progress';
