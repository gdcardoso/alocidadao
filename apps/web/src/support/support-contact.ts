import { DEFAULT_SITE_CONTACT, formatWhatsapp, type SiteContact } from '@alocidadao/shared';
import { useQuery } from '@tanstack/react-query';
import { api } from '../api';

export const SUPPORT_CONTACT_KEY = ['support-contact'] as const;

/**
 * Último contato lido (o mesmo do site, editado no backoffice em Site). As mensagens de erro são
 * texto montado fora do React (`supportPhrase`); elas leem daqui. Antes da primeira leitura, ou
 * se a API falhar, vale o contato padrão.
 */
let current: SiteContact = DEFAULT_SITE_CONTACT;

/** Contato do suporte do Alô Cidadão: a rota pública do site, lida uma vez por sessão. */
export function useSupportContact(): SiteContact {
  const query = useQuery({
    queryKey: SUPPORT_CONTACT_KEY,
    queryFn: async () => {
      const contact = await api.publicSiteContact();
      current = contact;
      return contact;
    },
    staleTime: 60 * 60 * 1000,
    retry: false,
  });
  return query.data ?? current;
}

/** "o suporte do Alô Cidadão (WhatsApp (62) 98208-9667 ou e-mail x)", para frases em texto. */
export function supportPhrase(): string {
  return `o suporte do Alô Cidadão (WhatsApp ${formatWhatsapp(current.whatsapp)} ou ${current.email})`;
}
