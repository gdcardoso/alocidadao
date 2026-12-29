import type {
  Activity,
  ActivityGroup,
  FormDefinition,
  FormDetail,
  Problem,
} from '@alocidadao/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { MemoryRouter, Routes } from 'react-router';
import { vi } from 'vitest';
import { createPanelSession } from '../../session/panel-session';
import { SessionProvider } from '../../session/SessionProvider';
import { ToastProvider } from '../../ui/Toast';
import { emptyFormDefinition } from './catalog-rules';
import { WhereProbe as Where } from './WhereProbe';

let seq = 0;
export const uuid = () => {
  seq += 1;
  return `00000000-0000-4000-8000-${String(seq).padStart(12, '0')}`;
};

export function group(name: string, extra: Partial<ActivityGroup> = {}): ActivityGroup {
  return {
    id: uuid(),
    name,
    iconGroup: 'infrastructure',
    active: true,
    activityCount: 0,
    ...extra,
  };
}

export function problem(name: string, extra: Partial<Problem> = {}): Problem {
  return { id: uuid(), name, risk: false, active: true, activities: [], ...extra };
}

export function formDetail(name: string, extra: Partial<FormDetail> = {}): FormDetail {
  const definition: FormDefinition = extra.definition ?? emptyFormDefinition();
  return {
    id: uuid(),
    name,
    isDefault: false,
    active: true,
    fieldCount: definition.fields.length,
    activityCount: 0,
    definition,
    activities: [],
    ...extra,
  };
}

export function activity(name: string, extra: Partial<Activity> = {}): Activity {
  return {
    id: uuid(),
    name,
    icon: 'construction',
    iconGroup: 'infrastructure',
    groupId: null,
    groupName: null,
    zones: ['urban'],
    problems: [],
    allowOther: true,
    formId: null,
    formName: 'Formulário padrão',
    clusterRadiusM: 50,
    mode: 'request',
    origin: 'base',
    active: true,
    releasedTenantCount: 0,
    openRequestCount: 0,
    ...extra,
  };
}

/** Renderiza a rota do backoffice no endereço dado, com sessão, cache e avisos. */
export function renderAt(path: string, routes: ReactNode) {
  const session = createPanelSession({
    client: {
      panelRefresh: vi.fn(async () => ({ accessToken: 't', accessExpiresInSeconds: 900 })),
      panelLogout: vi.fn(async () => undefined),
    },
  });
  session.signIn({ accessToken: 't', accessExpiresInSeconds: 900 });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <SessionProvider session={session}>
        <ToastProvider>
          <MemoryRouter initialEntries={[path]}>
            <Routes>{routes}</Routes>
            <Where />
          </MemoryRouter>
        </ToastProvider>
      </SessionProvider>
    </QueryClientProvider>,
  );
  return { user: userEvent.setup(), queryClient };
}
