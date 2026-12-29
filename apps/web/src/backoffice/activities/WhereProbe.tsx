import { useLocation } from 'react-router';

/** Só nos testes: mostra o endereço atual, para conferir para onde a tela navegou. */
export function WhereProbe() {
  const location = useLocation();
  return <output data-testid="where">{location.pathname + location.search}</output>;
}
