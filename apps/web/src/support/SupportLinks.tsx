import { formatWhatsapp, whatsappLink } from '@alocidadao/shared';
import styles from './SupportContact.module.css';
import { useSupportContact } from './support-contact';

/** Os dois canais como links: WhatsApp (abre a conversa) e e-mail. */
export function SupportLinks() {
  const contact = useSupportContact();
  return (
    <span className={styles.links}>
      <a
        className={styles.phone}
        href={whatsappLink(contact.whatsapp)}
        target="_blank"
        rel="noreferrer"
      >
        WhatsApp {formatWhatsapp(contact.whatsapp)}
      </a>{' '}
      ou <a href={`mailto:${contact.email}`}>{contact.email}</a>
    </span>
  );
}
