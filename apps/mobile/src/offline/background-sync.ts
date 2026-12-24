import * as BackgroundTask from 'expo-background-task';
import * as TaskManager from 'expo-task-manager';
import { refreshAgentWorkOrders } from '../agent/agent-refresh';
import { openAgentStore, openPhotoCache } from '../agent/use-agent-work-orders';
import { hasAgentRole } from '../auth/app-mode';
import { session, sessionApi } from '../auth/native-session';
import { isOnline } from '../lib/net-info';
import { createRegistrationQueue, runBackgroundSync } from './background-run';
import { removeSentAgentActions, syncOutbox } from './outbox-service';
import { openOutboxStore } from './sqlite-outbox-store';

// Envio com o app fechado (#22): o Android roda a tarefa quando quiser (WorkManager, no mínimo a
// cada 15 min, com rede). Os gatilhos de sempre (abrir, voltar ao app, rede de volta) continuam.

export const BACKGROUND_SYNC_TASK = 'alocidadao-background-sync';

/** Atividades do agente, como a A1 faz, sem a tela: `me` diz as prefeituras. */
async function refreshAgentHeadless(): Promise<void> {
  if (!(await isOnline())) return;
  const me = await sessionApi.me();
  if (!hasAgentRole(me)) return;
  const photos = await openPhotoCache();
  await refreshAgentWorkOrders({
    store: await openAgentStore(),
    tenants: me.agentTenants.map((tenant) => tenant.tenantId),
    fetchList: (tenantId) => sessionApi.agentWorkOrders(tenantId),
    fetchDetail: (tenantId, id) => sessionApi.agentWorkOrder(tenantId, id),
    listOutbox: async () => (await openOutboxStore()).list(),
    removeSent: removeSentAgentActions,
    // Sem tela para levar ao login: a próxima abertura do app cuida da sessão.
    refreshMe: async () => undefined,
    syncPhotos: (detail) => photos.sync(detail),
  });
}

// No escopo do módulo: o sistema pode abrir o JS só para a tarefa, sem nenhuma tela.
TaskManager.defineTask(BACKGROUND_SYNC_TASK, async () => {
  const result = await runBackgroundSync({
    isSignedIn: () => session.isSignedIn(),
    sync: syncOutbox,
    refreshAgent: refreshAgentHeadless,
  });
  return result === 'success'
    ? BackgroundTask.BackgroundTaskResult.Success
    : BackgroundTask.BackgroundTaskResult.Failed;
});

/** Registra ou cancela a tarefa (o estado vem de `shouldRunInBackground`). */
export const setBackgroundSync: (enabled: boolean) => Promise<void> = createRegistrationQueue({
  isRegistered: () => TaskManager.isTaskRegisteredAsync(BACKGROUND_SYNC_TASK),
  // 15 min é o mínimo do Android (WorkManager); o sistema decide a hora exata.
  register: () => BackgroundTask.registerTaskAsync(BACKGROUND_SYNC_TASK, { minimumInterval: 15 }),
  unregister: () => BackgroundTask.unregisterTaskAsync(BACKGROUND_SYNC_TASK),
});
