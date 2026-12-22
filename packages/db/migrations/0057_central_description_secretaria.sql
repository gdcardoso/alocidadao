-- "Posto" vira "Secretaria" na interface (#8). A 0051 gravou a descrição "Posto central da
-- prefeitura" na secretaria central das prefeituras que já existiam; prefeitura nova
-- (create-tenant) e o seed já gravam "Secretaria central da prefeitura". Troca só o texto exato:
-- descrição editada no backoffice não muda.

UPDATE departments
SET description = 'Secretaria central da prefeitura'
WHERE description = 'Posto central da prefeitura';
--> statement-breakpoint
