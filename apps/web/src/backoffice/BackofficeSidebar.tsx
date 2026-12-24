import { PLATFORM_ROLE_LABELS, type BackofficeContext } from '@alocidadao/shared';
import { Ellipsis, LogOut } from 'lucide-react';
import { useState } from 'react';
import { NavLink, useLocation } from 'react-router';
import { LegalLinks } from '../legal/LegalLinks';
import simbolo from '../assets/simbolo.png';
import { initialsOf } from '../shell/menu';
import { BACKOFFICE_MENU } from './backoffice-menu';
import styles from './BackofficeSidebar.module.css';

export interface BackofficeSidebarProps {
  context: BackofficeContext;
  onSignOut: () => void;
}

export function BackofficeSidebar({ context, onSignOut }: BackofficeSidebarProps) {
  const { pathname } = useLocation();
  // Celular: a barra inferior mostra os itens com rótulo curto; o resto vai para "Mais", que
  // fecha sozinho ao navegar (guarda a rota em que abriu), como no painel.
  const [moreOpenAt, setMoreOpenAt] = useState<string | null>(null);
  const moreOpen = moreOpenAt === pathname;
  const items = BACKOFFICE_MENU.filter(
    (item) => !item.adminOnly || context.platformRole === 'admin',
  );
  const role = `${PLATFORM_ROLE_LABELS[context.platformRole]} · Alô Cidadão`;
  return (
    <aside className={styles.sidebar}>
      <div className={styles.brand}>
        <span className={styles.logoBox}>
          <img src={simbolo} alt="" className={styles.logo} />
        </span>
        <div className={styles.brandText}>
          <span className={styles.brandName}>Alô Cidadão</span>
          <span className={styles.brandSub}>Backoffice</span>
        </div>
      </div>

      <nav className={styles.nav}>
        {items.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            title={item.label}
            data-mobile={item.shortLabel ? 'bar' : 'more'}
            className={({ isActive }) => `${styles.item} ${isActive ? styles.active : ''}`}
          >
            <item.icon size={20} className={styles.itemIcon} />
            <span className={styles.itemLabel}>{item.label}</span>
            {item.shortLabel ? (
              <span className={styles.shortLabel} aria-hidden="true">
                {item.shortLabel}
              </span>
            ) : null}
          </NavLink>
        ))}
      </nav>

      {/* Só no celular: "Mais" abre o que não cabe na barra, quem está logado, Sair e os termos. */}
      <div className={styles.more}>
        <button
          type="button"
          className={`${styles.item} ${styles.moreButton}`}
          aria-expanded={moreOpen}
          aria-controls="backoffice-mais"
          onClick={() => setMoreOpenAt(moreOpen ? null : pathname)}
        >
          <Ellipsis size={20} className={styles.itemIcon} />
          <span className={styles.shortLabel}>Mais</span>
        </button>
        {moreOpen ? (
          <div id="backoffice-mais" className={styles.moreSheet}>
            <p className={styles.moreWho}>
              {context.user.name}
              <span>{role}</span>
            </p>
            {items
              .filter((item) => !item.shortLabel)
              .map((item) => (
                <NavLink key={item.to} to={item.to} className={styles.moreLink}>
                  <item.icon size={18} aria-hidden="true" />
                  {item.label}
                </NavLink>
              ))}
            <button type="button" className={styles.moreLink} onClick={onSignOut}>
              <LogOut size={18} aria-hidden="true" />
              Sair
            </button>
            <LegalLinks />
          </div>
        ) : null}
      </div>

      <div className={styles.spacer} />

      <div className={styles.user}>
        <span className={styles.avatar} aria-hidden="true">
          {initialsOf(context.user.name)}
        </span>
        <div className={styles.userText}>
          <span className={styles.userName}>{context.user.name}</span>
          <span className={styles.userRole}>{role}</span>
        </div>
        <button type="button" className={styles.signOut} aria-label="Sair" onClick={onSignOut}>
          <LogOut size={18} />
        </button>
      </div>
      <div className={styles.legal}>
        <LegalLinks color="var(--sidebar-dark-muted)" />
      </div>
    </aside>
  );
}
