import { lazy, Suspense, useEffect, type ComponentType } from 'react';
import { Navigate, Outlet, Route, Routes } from 'react-router';
import { LoginPage } from './auth/LoginPage';
import { PanelLayout } from './shell/PanelLayout';
import { usePanel } from './shell/use-panel';
import { useToast } from './ui/Toast';
import { TermsGate } from './legal/TermsGate';
import { RequireSession } from './session/RequireSession';

/**
 * Cada tela desce só quando é aberta (A01): o login não baixa o mapa nem o backoffice, e o
 * gestor não baixa o editor de workflow. As molduras (`PanelLayout`, `BackofficeLayout`) seguram
 * a página com `Suspense` em volta do `Outlet`, então o menu fica no lugar durante a carga.
 */
function page<M>(load: () => Promise<M>, pick: (module: M) => ComponentType) {
  return lazy(() => load().then((module) => ({ default: pick(module) })));
}

const RouteDetailPage = page(
  () => import('./routes/RouteDetailPage'),
  (m) => m.RouteDetailPage,
);
const RoutesPage = page(
  () => import('./routes/RoutesPage'),
  (m) => m.RoutesPage,
);
const BackofficeLayout = page(
  () => import('./backoffice/BackofficeLayout'),
  (m) => m.BackofficeLayout,
);
const AuditPage = page(
  () => import('./backoffice/audit/AuditPage'),
  (m) => m.AuditPage,
);
const TenantDetailPage = page(
  () => import('./backoffice/tenants/TenantDetailPage'),
  (m) => m.TenantDetailPage,
);
const CityInterestPage = page(
  () => import('./backoffice/interest/CityInterestPage'),
  (m) => m.CityInterestPage,
);
const SitePage = page(
  () => import('./backoffice/site/SitePage'),
  (m) => m.SitePage,
);
const StaffPage = page(
  () => import('./backoffice/staff/StaffPage'),
  (m) => m.StaffPage,
);
const DepartmentCatalogPage = page(
  () => import('./backoffice/department-catalog/DepartmentCatalogPage'),
  (m) => m.DepartmentCatalogPage,
);
const ActivitiesPage = page(
  () => import('./backoffice/activities/ActivitiesPage'),
  (m) => m.ActivitiesPage,
);
const ActivityEditorPage = page(
  () => import('./backoffice/activities/ActivityEditorPage'),
  (m) => m.ActivityEditorPage,
);
const FormEditorPage = page(
  () => import('./backoffice/activities/FormEditorPage'),
  (m) => m.FormEditorPage,
);
const WorkflowTemplateEditorPage = page(
  () => import('./backoffice/templates/WorkflowTemplateEditorPage'),
  (m) => m.WorkflowTemplateEditorPage,
);
const WorkflowTemplatesPage = page(
  () => import('./backoffice/templates/WorkflowTemplatesPage'),
  (m) => m.WorkflowTemplatesPage,
);
const NewTenantPage = page(
  () => import('./backoffice/tenants/NewTenantPage'),
  (m) => m.NewTenantPage,
);
const TenantsPage = page(
  () => import('./backoffice/tenants/TenantsPage'),
  (m) => m.TenantsPage,
);
const WorkflowEditorPage = page(
  () => import('./backoffice/workflows/WorkflowEditorPage'),
  (m) => m.WorkflowEditorPage,
);
const CategoriesPage = page(
  () => import('./categories/CategoriesPage'),
  (m) => m.CategoriesPage,
);
const DepartmentsPage = page(
  () => import('./categories/DepartmentsPage'),
  (m) => m.DepartmentsPage,
);
const MapPage = page(
  () => import('./map/MapPage'),
  (m) => m.MapPage,
);
const ImpedimentsPage = page(
  () => import('./impediments/ImpedimentsPage'),
  (m) => m.ImpedimentsPage,
);
const InProgressPage = page(
  () => import('./lists/InProgressPage'),
  (m) => m.InProgressPage,
);
const UtilityPendingPage = page(
  () => import('./utility/UtilityPendingPage'),
  (m) => m.UtilityPendingPage,
);
const ManagersPage = page(
  () => import('./managers/ManagersPage'),
  (m) => m.ManagersPage,
);
const TenantProfilePage = page(
  () => import('./profile/TenantProfilePage'),
  (m) => m.TenantProfilePage,
);
const RequestsPage = page(
  () => import('./lists/RequestsPage'),
  (m) => m.RequestsPage,
);
const ReviewPage = page(
  () => import('./review/ReviewPage'),
  (m) => m.ReviewPage,
);
const StationQueuePage = page(
  () => import('./stations/StationQueuePage'),
  (m) => m.StationQueuePage,
);
const TeamsPage = page(
  () => import('./teams/TeamsPage'),
  (m) => m.TeamsPage,
);
const AccountPage = page(
  () => import('./profile/AccountPage'),
  (m) => m.AccountPage,
);
const HowItWorksPage = page(
  () => import('./profile/HowItWorksPage'),
  (m) => m.HowItWorksPage,
);
const OccurrencePage = page(
  () => import('./occurrence/OccurrencePage'),
  (m) => m.OccurrencePage,
);
const TriagePage = page(
  () => import('./triage/TriagePage'),
  (m) => m.TriagePage,
);

/**
 * Rotas só do admin: o gestor volta para o mapa (`/categorias`) ou para as equipes, com um aviso
 * do porquê. Sem ele, o link de um colega admin caía no mapa sem explicação (J11).
 */
function AdminOnly({ fallback }: { fallback: string }) {
  const { context } = usePanel();
  const toast = useToast();
  const allowed = context.role === 'tenant_admin';
  useEffect(() => {
    if (!allowed) toast.show('Esta página é só para o admin da prefeitura.');
  }, [allowed, toast]);
  return allowed ? <Outlet /> : <Navigate to={fallback} replace />;
}

/** Rotas do painel. */
export default function App() {
  return (
    <Routes>
      <Route path="/entrar" element={<LoginPage />} />
      <Route element={<RequireSession />}>
        <Route element={<TermsGate />}>
          <Route element={<PanelLayout />}>
            <Route path="/mapa" element={<MapPage />} />
            <Route path="/fila" element={<StationQueuePage />} />
            <Route path="/triagem" element={<TriagePage />} />
            <Route path="/revisao" element={<ReviewPage />} />
            <Route path="/impedimentos" element={<ImpedimentsPage />} />
            <Route path="/concessionaria" element={<UtilityPendingPage />} />
            <Route path="/em-atendimento" element={<InProgressPage />} />
            <Route path="/solicitacoes" element={<RequestsPage />} />
            {/* Tela cheia da ocorrência pelo protocolo de um relato, com link próprio (#47). */}
            <Route path="/relatos/:protocol" element={<OccurrencePage />} />
            <Route path="/roteiros" element={<RoutesPage />} />
            <Route path="/roteiros/encerrados" element={<RoutesPage />} />
            <Route path="/roteiros/:id" element={<RouteDetailPage />} />
            <Route path="/equipes" element={<TeamsPage />} />
            <Route path="/dados" element={<TenantProfilePage />} />
            <Route path="/minha-conta" element={<AccountPage />} />
            <Route path="/como-funciona" element={<HowItWorksPage />} />
            {/* Endereço antigo e intuitivo da própria conta: caía no Mapa sem aviso (A258). */}
            <Route path="/perfil" element={<Navigate to="/minha-conta" replace />} />
            <Route element={<AdminOnly fallback="/equipes" />}>
              <Route path="/equipes/gestores" element={<ManagersPage />} />
            </Route>
            <Route element={<AdminOnly fallback="/mapa" />}>
              <Route path="/categorias" element={<CategoriesPage />} />
              <Route path="/categorias/setores" element={<DepartmentsPage />} />
            </Route>
          </Route>
        </Route>
      </Route>
      <Route element={<RequireSession />}>
        <Route element={<TermsGate />}>
          <Route
            path="/backoffice"
            element={
              <Suspense fallback={null}>
                <BackofficeLayout />
              </Suspense>
            }
          >
            <Route index element={<Navigate to="/backoffice/prefeituras" replace />} />
            <Route path="prefeituras" element={<TenantsPage />} />
            <Route path="prefeituras/nova" element={<NewTenantPage />} />
            <Route path="prefeituras/:id" element={<TenantDetailPage />} />
            <Route path="prefeituras/:id/workflows/:workflowId" element={<WorkflowEditorPage />} />
            <Route path="secretarias" element={<DepartmentCatalogPage />} />
            <Route path="atividades" element={<ActivitiesPage />} />
            <Route path="atividades/:id" element={<ActivityEditorPage />} />
            <Route path="formularios/:id" element={<FormEditorPage />} />
            <Route path="templates" element={<WorkflowTemplatesPage />} />
            <Route path="templates/:templateId" element={<WorkflowTemplateEditorPage />} />
            <Route path="interesse" element={<CityInterestPage />} />
            <Route path="equipe" element={<StaffPage />} />
            <Route path="site" element={<SitePage />} />
            <Route path="auditoria" element={<AuditPage />} />
          </Route>
        </Route>
      </Route>
      <Route path="*" element={<Navigate to="/mapa" replace />} />
    </Routes>
  );
}
