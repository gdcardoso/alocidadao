import { ApiError } from '@alocidadao/api-client';
import { useQuery } from '@tanstack/react-query';
import { Suspense, useEffect, useRef } from 'react';
import { Navigate, Outlet, useNavigate } from 'react-router';
import { api } from '../api';
import { NETWORK_ERROR_MESSAGE, UNEXPECTED_ERROR_MESSAGE } from '../auth/login-errors';
import { useSession } from '../session/SessionProvider';
import { clearSupportTenant, getSupportTenant } from '../session/support-tenant';
import { CONTENT_ID, SkipLink } from '../ui/SkipLink';
import styles from '../shell/PanelLayout.module.css';
import { Button } from '../ui/Button';
import { ToastProvider } from '../ui/Toast';
import { BackofficeSidebar } from './BackofficeSidebar';

function isNotStaff(error: unknown): boolean {
  return (
    error instanceof ApiError &&
    error.status === 403 &&
    (error.body as { code?: string } | null)?.code === 'not_platform_staff'
  );
}

/** Estrutura do backoffice: menu escuro e conteúdo. Quem não é da equipe interna volta ao mapa. */
export function BackofficeLayout() {
  const { session } = useSession();
  const navigate = useNavigate();
  // Voltar do painel (botão Voltar do navegador) com o modo suporte ainda gravado: registra a
  // saída da prefeitura e apaga o modo suporte. Falha na saída não prende ninguém.
  useEffect(() => {
    const support = getSupportTenant();
    if (!support) return;
    clearSupportTenant();
    session.withAuth(() => api.backofficeLeaveSupport(support.tenantId)).catch(() => undefined);
  }, [session]);
  const flushToast = useRef<(() => void) | null>(null);
  const query = useQuery({
    queryKey: ['backoffice', 'context'],
    queryFn: () => session.withAuth(() => api.backofficeContext()),
  });

  async function signOut() {
    // Ação ainda no Desfazer vai agora, com a sessão válida (J02).
    flushToast.current?.();
    clearSupportTenant();
    await session.signOut();
    void navigate('/entrar', { replace: true });
  }

  if (isNotStaff(query.error)) return <Navigate to="/mapa" replace />;
  if (query.error) {
    return (
      <main className={styles.state}>
        <p>{query.error instanceof ApiError ? UNEXPECTED_ERROR_MESSAGE : NETWORK_ERROR_MESSAGE}</p>
        <Button variant="secondary" size="sm" onClick={() => void query.refetch()}>
          Tentar de novo
        </Button>
        <Button variant="secondary" size="sm" onClick={() => void signOut()}>
          Sair
        </Button>
      </main>
    );
  }
  if (!query.data) return null;

  return (
    <ToastProvider flushRef={flushToast}>
      <SkipLink />
      <div className={styles.shell}>
        <BackofficeSidebar context={query.data} onSignOut={() => void signOut()} />
        {/* Cada página do backoffice já tem o seu <main>; aqui só o destino do link de pulo. */}
        <div id={CONTENT_ID} tabIndex={-1} className={`${styles.main} ${styles.bottomNav}`}>
          <Suspense fallback={null}>
            <Outlet />
          </Suspense>
        </div>
      </div>
    </ToastProvider>
  );
}
