import { Navigate, Outlet, Route, Routes } from 'react-router';
import { RouteDetailPage } from './routes/RouteDetailPage';
import { RoutesPage } from './routes/RoutesPage';
import { BackofficeLayout } from './backoffice/BackofficeLayout';
import { AuditPage } from './backoffice/audit/AuditPage';
import { TenantDetailPage } from './backoffice/tenants/TenantDetailPage';
import { CityInterestPage } from './backoffice/interest/CityInterestPage';
import { SitePage } from './backoffice/site/SitePage';
import { StaffPage } from './backoffice/staff/StaffPage';
import { DepartmentCatalogPage } from './backoffice/department-catalog/DepartmentCatalogPage';
import { WorkflowTemplateEditorPage } from './backoffice/templates/WorkflowTemplateEditorPage';
import { WorkflowTemplatesPage } from './backoffice/templates/WorkflowTemplatesPage';
import { NewTenantPage } from './backoffice/tenants/NewTenantPage';
import { TenantsPage } from './backoffice/tenants/TenantsPage';
import { WorkflowEditorPage } from './backoffice/workflows/WorkflowEditorPage';
import { LoginPage } from './auth/LoginPage';
import { CategoriesPage } from './categories/CategoriesPage';
import { DepartmentsPage } from './categories/DepartmentsPage';
import { PanelLayout } from './shell/PanelLayout';
import { usePanel } from './shell/use-panel';
import { MapPage } from './map/MapPage';
import { ImpedimentsPage } from './impediments/ImpedimentsPage';
import { InProgressPage } from './lists/InProgressPage';
import { UtilityPendingPage } from './utility/UtilityPendingPage';
import { ManagersPage } from './managers/ManagersPage';
import { TenantProfilePage } from './profile/TenantProfilePage';
import { RequestsPage } from './lists/RequestsPage';
import { ReviewPage } from './review/ReviewPage';
import { StationQueuePage } from './stations/StationQueuePage';
import { TeamsPage } from './teams/TeamsPage';
import { AccountPage } from './profile/AccountPage';
import { HowItWorksPage } from './profile/HowItWorksPage';
import { TriagePage } from './triage/TriagePage';
import { TermsGate } from './legal/TermsGate';
import { RequireSession } from './session/RequireSession';

/** Rotas só do admin: o gestor volta para o mapa (`/categorias`) ou para as equipes. */
function AdminOnly({ fallback }: { fallback: string }) {
  const { context } = usePanel();
  return context.role === 'tenant_admin' ? <Outlet /> : <Navigate to={fallback} replace />;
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
          <Route path="/backoffice" element={<BackofficeLayout />}>
            <Route index element={<Navigate to="/backoffice/prefeituras" replace />} />
            <Route path="prefeituras" element={<TenantsPage />} />
            <Route path="prefeituras/nova" element={<NewTenantPage />} />
            <Route path="prefeituras/:id" element={<TenantDetailPage />} />
            <Route path="prefeituras/:id/workflows/:workflowId" element={<WorkflowEditorPage />} />
            <Route path="secretarias" element={<DepartmentCatalogPage />} />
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
