import { Plus } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { Button } from '../../ui/Button';
import tabStyles from '../../ui/Tabs.module.css';
import { TopBar } from '../../ui/TopBar';
import sharedTabStyles from '../tenants/tabs/ReadOnlyTab.module.css';
import { useBackofficeContext } from '../use-backoffice-context';
import { ActivitiesListTab } from './ActivitiesListTab';
import { CATALOG_TABS, catalogTabFrom, catalogTabHref, type CatalogTab } from './activity-labels';
import styles from './ActivitiesPage.module.css';
import { FormsTab } from './FormsTab';
import { GroupsTab } from './GroupsTab';
import { ProblemsTab } from './ProblemsTab';

const CREATE_LABEL: Record<CatalogTab, string> = {
  activities: 'Nova atividade',
  problems: 'Novo problema',
  forms: 'Novo formulário',
  groups: 'Nova categoria',
};

/**
 * Página "Atividades" do backoffice: o catálogo global de atividades, problemas, formulários e
 * categorias internas, em abas escolhidas por `?aba=`. O suporte só vê; o Admin cria, edita,
 * exclui e restaura.
 */
export function ActivitiesPage() {
  const context = useBackofficeContext();
  const isAdmin = context.data?.platformRole === 'admin';
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const tab = catalogTabFrom(searchParams.get('aba'));
  const [creating, setCreating] = useState<CatalogTab | null>(null);

  function create() {
    if (tab === 'activities') navigate('/backoffice/atividades/nova');
    else if (tab === 'forms') navigate('/backoffice/formularios/novo');
    else setCreating(tab);
  }

  return (
    <>
      <TopBar
        title="Atividades"
        subtitle="Catálogo global: o que cada prefeitura pode liberar para o cidadão."
        titleAction={
          isAdmin ? (
            <Button size="md" icon={<Plus size={16} aria-hidden="true" />} onClick={create}>
              {CREATE_LABEL[tab]}
            </Button>
          ) : undefined
        }
        tabs={
          <nav className={`${tabStyles.tabs} ${tabStyles.inline}`} aria-label="Catálogo">
            {CATALOG_TABS.map((item) => (
              <Link
                key={item.key}
                to={catalogTabHref(item.key)}
                className={`${tabStyles.tab} ${item.key === tab ? tabStyles.active : ''}`}
                aria-current={item.key === tab ? 'page' : undefined}
              >
                {item.label}
              </Link>
            ))}
          </nav>
        }
      />
      <main className={styles.page}>
        {isAdmin || !context.data ? null : (
          <p className={sharedTabStyles.hint}>Só o Admin da equipe altera o catálogo.</p>
        )}
        {tab === 'activities' ? <ActivitiesListTab isAdmin={isAdmin} /> : null}
        {tab === 'problems' ? (
          <ProblemsTab
            isAdmin={isAdmin}
            creating={creating === 'problems'}
            onCloseCreate={() => setCreating(null)}
          />
        ) : null}
        {tab === 'forms' ? <FormsTab isAdmin={isAdmin} /> : null}
        {tab === 'groups' ? (
          <GroupsTab
            isAdmin={isAdmin}
            creating={creating === 'groups'}
            onCloseCreate={() => setCreating(null)}
          />
        ) : null}
      </main>
    </>
  );
}
