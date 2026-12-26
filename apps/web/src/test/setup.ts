// Registra os matchers do jest-dom (`toBeInTheDocument`…) no `expect` do Vitest.
// oxlint-disable-next-line import/no-unassigned-import
import '@testing-library/jest-dom/vitest';
import { cleanup, configure } from '@testing-library/react';
import { afterEach, vi } from 'vitest';

// Sem `globals`, o Testing Library não limpa sozinho entre os testes.
afterEach(cleanup);

// "Hoje" fixo nos testes: datas do ano corrente saem sem o ano (A305), e os dados de exemplo são
// de 2026. Fixado antes de o arquivo de teste carregar, para os dados montados no topo dele
// ("há 16 dias") contarem do mesmo relógio. Só o `Date` é falso, e ele anda (os timers continuam
// reais). Um teste com timers falsos próprios volta ao relógio real depois do `useRealTimers`.
vi.useFakeTimers({ toFake: ['Date'], shouldAdvanceTime: true });
vi.setSystemTime(new Date('2026-12-26T12:00:00-03:00'));

// O runner do CI é mais lento que a máquina local (e sobe o banco no mesmo passo): o padrão de 1 s
// do `findBy`/`waitFor` derrubava testes que só demoram, sem nada quebrado. 3 s dá folga.
configure({ asyncUtilTimeout: 3000 });
