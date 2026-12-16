// Registra os matchers do jest-dom (`toBeInTheDocument`…) no `expect` do Vitest.
// oxlint-disable-next-line import/no-unassigned-import
import '@testing-library/jest-dom/vitest';
import { cleanup, configure } from '@testing-library/react';
import { afterEach } from 'vitest';

// Sem `globals`, o Testing Library não limpa sozinho entre os testes.
afterEach(cleanup);

// O runner do CI é mais lento que a máquina local (e sobe o banco no mesmo passo): o padrão de 1 s
// do `findBy`/`waitFor` derrubava testes que só demoram, sem nada quebrado. 3 s dá folga.
configure({ asyncUtilTimeout: 3000 });
