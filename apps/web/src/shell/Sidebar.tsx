import type { PanelContext, PanelCounts } from '@alocidadao/shared';
import { CircleHelp, CircleUser, Ellipsis, LogOut } from 'lucide-react';
import { useEffect, useState, type SyntheticEvent } from 'react';
import { NavLink, useLocation } from 'react-router';
import simbolo from '../assets/simbolo.png';
import { LegalLinks } from '../legal/LegalLinks';
import { NotificationBell } from './NotificationBell';
import { initialsOf, MENU_GROUPS, roleLabel } from './menu';
import styles from './Sidebar.module.css';

export interface SidebarProps {
  context: PanelContext;
  counts: PanelCounts | undefined;
  onSignOut: () => void;
  /** Modo suporte: a caixa do usuário mostra `Equipe Alô Cidadão` e não tem `Sair`. */
  support?: boolean;
}

/**
 * Põe a dica do trilho na altura do item. Ela é `position: fixed` para sair do recorte do menu,
 * e sem `top` ficava na altura de antes da rolagem: em tela baixa, com o menu rolado, o nome de
 * "Categorias" aparecia ao lado do avatar.
 */
function placeTip(event: SyntheticEvent) {
  const target = event.target instanceof Element ? event.target.closest('[data-tip]') : null;
  if (!(target instanceof HTMLElement)) return;
  const box = target.getBoundingClientRect();
  target.style.setProperty('--tip-top', `${box.top + box.height / 2}px`);
}

export function Sidebar({ context, counts, onSignOut, support = false }: SidebarProps) {
  const { pathname } = useLocation();
  // Celular: a barra inferior mostra só os itens com rótulo curto; o resto vai para "Mais".
  // Guarda a rota em que "Mais" abriu: ao navegar, a rota muda e o painel fecha sozinho.
  const [moreOpenAt, setMoreOpenAt] = useState<string | null>(null);
  const moreOpen = moreOpenAt === pathname;
  // Esc fecha o "Mais", como os outros painéis.
  useEffect(() => {
    if (!moreOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMoreOpenAt(null);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [moreOpen]);
  const visible = (item: (typeof MENU_GROUPS)[number]['items'][number]) =>
    !item.adminOnly || context.role === 'tenant_admin';
  const moreItems = MENU_GROUPS.flatMap((group) => group.items).filter(
    (item) => visible(item) && !item.shortLabel,
  );
  // A rota atual mora no "Mais" (Auditoria, Site, Configuração…): o botão fica marcado, senão
  // nenhum item da barra diz onde a pessoa está.
  const inMore = moreItems.some(
    (item) => pathname === item.to || pathname.startsWith(`${item.to}/`),
  );
  return (
    <aside className={styles.sidebar} onPointerOver={placeTip} onFocus={placeTip}>
      <div className={styles.brand}>
        <img src={simbolo} alt="" className={styles.logo} />
        <div className={styles.brandText}>
          <span className={styles.brandName}>Alô Cidadão</span>
          <span className={styles.tenant}>{context.tenant.displayName}</span>
        </div>
        <NotificationBell />
      </div>

      <nav className={styles.nav}>
        {MENU_GROUPS.map((group, index) => (
          <div key={group.heading ?? index} className={styles.group}>
            {group.heading ? <p className={styles.heading}>{group.heading}</p> : null}
            {group.items.filter(visible).map((item) => {
              const count = item.counter ? counts?.[item.counter.key] : undefined;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  data-tip={item.label}
                  data-mobile={item.shortLabel ? 'bar' : 'more'}
                  className={({ isActive }) =>
                    `${styles.item} ${isActive || item.alsoActive?.includes(pathname) ? styles.active : ''}`
                  }
                >
                  <item.icon size={20} className={styles.itemIcon} />
                  <span className={styles.itemLabel}>{item.label}</span>
                  {item.shortLabel ? (
                    <span className={styles.shortLabel} aria-hidden="true">
                      {item.shortLabel}
                    </span>
                  ) : null}
                  {item.counter && count ? (
                    <span className={`${styles.counter} ${styles[item.counter.tone]}`}>
                      {count}
                    </span>
                  ) : null}
                </NavLink>
              );
            })}
          </div>
        ))}
      </nav>

      {/* Só no celular: "Mais" abre o que não cabe na barra (configuração, termos e Sair). */}
      <div className={styles.more}>
        <button
          type="button"
          className={`${styles.item} ${styles.moreButton} ${inMore ? styles.active : ''}`}
          aria-expanded={moreOpen}
          // A página atual está na folha: o leitor de tela ouve "Mais, atual", como no item da barra.
          aria-current={inMore ? 'true' : undefined}
          aria-controls="menu-mais"
          onClick={() => setMoreOpenAt(moreOpen ? null : pathname)}
        >
          <Ellipsis size={20} className={styles.itemIcon} />
          <span className={styles.shortLabel}>Mais</span>
        </button>
        {moreOpen ? (
          // Fundo escurecido: a folha se destaca da página, e tocar fora fecha.
          <div
            className={styles.moreScrim}
            aria-hidden="true"
            onClick={() => setMoreOpenAt(null)}
          />
        ) : null}
        {moreOpen ? (
          <div id="menu-mais" className={styles.moreSheet}>
            <p className={styles.moreWho}>
              {context.user.name}
              <span>{support ? 'Equipe Alô Cidadão' : roleLabel(context)}</span>
            </p>
            {moreItems.map((item) => (
              <NavLink key={item.to} to={item.to} className={styles.moreLink}>
                <item.icon size={18} aria-hidden="true" />
                {item.label}
              </NavLink>
            ))}
            {support ? null : (
              <NavLink to="/minha-conta" className={styles.moreLink}>
                <CircleUser size={18} aria-hidden="true" />
                Minha conta
              </NavLink>
            )}
            <NavLink to="/como-funciona" className={styles.moreLink}>
              <CircleHelp size={18} aria-hidden="true" />
              Como funciona
            </NavLink>
            {support ? null : (
              <button type="button" className={styles.moreLink} onClick={onSignOut}>
                <LogOut size={18} aria-hidden="true" />
                Sair
              </button>
            )}
            <LegalLinks />
          </div>
        ) : null}
      </div>

      <div className={styles.spacer} />

      {/* As palavras do painel à vista no desktop (A323): antes só se chegava por Minha conta. No
          celular fica no "Mais" (o `data-mobile` esconde o item da barra). */}
      <div className={styles.helpLink}>
        <NavLink
          to="/como-funciona"
          data-tip="Como funciona"
          data-mobile="more"
          className={({ isActive }) => `${styles.item} ${isActive ? styles.active : ''}`}
        >
          <CircleHelp size={20} className={styles.itemIcon} />
          <span className={styles.itemLabel}>Como funciona</span>
        </NavLink>
      </div>

      <div className={styles.user}>
        {support ? (
          <span className={styles.userLink}>
            <span className={styles.avatar} aria-hidden="true">
              {initialsOf(context.user.name)}
            </span>
            <span className={styles.userText}>
              <span className={styles.userName}>{context.user.name}</span>
              <span className={styles.userRole}>Equipe Alô Cidadão</span>
            </span>
          </span>
        ) : (
          // A caixa do usuário leva à própria conta: nome, e-mail e quem muda o quê (A258).
          <NavLink
            to="/minha-conta"
            className={styles.userLink}
            aria-label={`Minha conta: ${context.user.name}, ${roleLabel(context)}`}
          >
            <span className={styles.avatar} aria-hidden="true">
              {initialsOf(context.user.name)}
            </span>
            <span className={styles.userText}>
              <span className={styles.userName}>{context.user.name}</span>
              <span className={styles.userRole}>{roleLabel(context)}</span>
            </span>
          </NavLink>
        )}
        {support ? null : (
          <button
            type="button"
            className={styles.signOut}
            aria-label="Sair"
            data-tip="Sair"
            onClick={onSignOut}
          >
            <LogOut size={18} />
          </button>
        )}
      </div>
      <div className={styles.legal}>
        <LegalLinks />
      </div>
    </aside>
  );
}
