import { formatPhoneBR } from '@alocidadao/shared';
import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { api } from '../api';
import { useSession } from '../session/SessionProvider';
import { usePanel } from '../shell/use-panel';
import { SupportLinks } from '../support/SupportLinks';
import { TopBar } from '../ui/TopBar';
import styles from './TenantProfilePage.module.css';

function Item({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className={styles.item}>
      <dt className={styles.label}>{label}</dt>
      <dd className={styles.value}>{children}</dd>
    </div>
  );
}

/**
 * Minha conta (A258): nome, e-mail (por onde chega o código de entrada), papel e secretarias de
 * quem está no painel, e quem muda o quê. O e-mail é o segundo fator do login: a própria pessoa
 * não troca, quem troca é o admin da prefeitura (gestor) ou o suporte (admin da prefeitura).
 */
export function AccountPage() {
  const { context } = usePanel();
  const { session } = useSession();
  const me = useQuery({ queryKey: ['me'], queryFn: () => session.withAuth(() => api.me()) });
  const admin = context.role === 'tenant_admin';

  return (
    <div className={styles.page}>
      <TopBar
        title="Minha conta"
        // Quem altera o quê fica só no cartão "Para alterar", com o canal (A308).
        subtitle="Seus dados de entrada no painel."
      />
      <div className={styles.area}>
        <section className={styles.card} aria-label="Seus dados">
          <h2 className={styles.cardTitle}>Seus dados</h2>
          <dl className={styles.list}>
            <Item label="Nome">{context.user.name}</Item>
            <Item label="E-mail (recebe o código de entrada)">
              {me.isPending ? (
                <span className={styles.missing}>Carregando…</span>
              ) : me.data?.email ? (
                me.data.email
              ) : (
                <span className={styles.missing}>
                  {me.isError ? 'Não foi possível carregar' : 'Não informado'}
                </span>
              )}
            </Item>
            {me.data?.phone ? <Item label="Celular">{formatPhoneBR(me.data.phone)}</Item> : null}
            <Item label="Papel">{admin ? 'Admin da prefeitura' : 'Gestor'}</Item>
            <Item label="Prefeitura">{context.tenant.displayName}</Item>
          </dl>
        </section>
        <section className={styles.card} aria-label="Secretarias">
          <h2 className={styles.cardTitle}>Secretarias</h2>
          <p className={styles.value}>
            {admin
              ? 'Todas: o admin da prefeitura vê e atende todas as secretarias.'
              : context.departments.length > 0
                ? context.departments.map((department) => department.name).join(', ')
                : 'Nenhuma secretaria atribuída'}
          </p>
        </section>
        <section className={styles.card} aria-label="Para alterar">
          <h2 className={styles.cardTitle}>Para alterar</h2>
          {admin ? (
            <p className={styles.note}>
              Nome e e-mail do admin da prefeitura são alterados pelo suporte do Alô Cidadão:{' '}
              <SupportLinks />.
            </p>
          ) : (
            <p className={styles.note}>
              Nome, e-mail e secretarias são alterados pelo admin da prefeitura, em{' '}
              <span className={styles.missing}>Equipes e agentes › Gestores</span>. O e-mail é por
              onde chega o código de entrada: por segurança, ele não é trocado por aqui.
            </p>
          )}
          {admin ? (
            <p className={styles.note}>
              Gestores você altera em{' '}
              <Link to="/equipes/gestores" className={styles.link}>
                Equipes e agentes › Gestores
              </Link>
              .
            </p>
          ) : null}
        </section>
        {/* Onde conferir as palavras do painel (A314). */}
        <section className={styles.card} aria-label="Como funciona">
          <h2 className={styles.cardTitle}>Como funciona</h2>
          <p className={styles.note}>
            Ocorrência, relato, etapa, prazo combinado:{' '}
            <Link to="/como-funciona" className={styles.link}>
              veja o que quer dizer cada palavra do painel
            </Link>
            .
          </p>
        </section>
      </div>
    </div>
  );
}
