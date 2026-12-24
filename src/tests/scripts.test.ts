// Moduł 18 – skrypty bash / cmd: ocena rozwiązań wzorcowych i startowych
import { describe, expect, it } from 'vitest';
import { generateScriptTasks, gradeScript, runBash, runCmd, createWin, scriptLinux } from '../modules/scripts';
import { rngFrom } from '../modules/common';
import { findUser } from '../modules/linux/machine';

describe('skrypty — ocena', () => {
  it('rozwiązania wzorcowe dają komplet punktów, szablony startowe nie', () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      for (const t of generateScriptTasks(rngFrom(seed))) {
        const bad = gradeScript(t, t.solution).filter((c) => !c.ok);
        expect(bad, `${t.id} (seed ${seed})`).toEqual([]);
        expect(gradeScript(t, t.starter).some((c) => !c.ok), t.id).toBe(true);
      }
    }
  });

  it('wartości wpisane na sztywno nie przechodzą testu ukrytego', () => {
    const t = generateScriptTasks(rngFrom(7)).find((x) => x.id === 'bash-users')!;
    const [p, k, n] = t.args;
    const hard = `#!/bin/bash\nfor i in $(seq 1 ${n}); do\n  useradd -m -d /home/${k}$i -s /bin/bash ${p}$i\ndone\n`;
    const c = gradeScript(t, hard);
    expect(c[0].ok).toBe(true);
    expect(c[1].ok).toBe(false);
  });

  it('bash: pętla for z parametrami tworzy konta', () => {
    const m = scriptLinux();
    const r = runBash(m, 'for i in 1 2; do useradd -m $1$i; done', ['ab']);
    expect(r.error).toBeUndefined();
    expect(findUser(m, 'ab1')).toBeTruthy();
    expect(findUser(m, 'ab2')).toBeTruthy();
  });

  it('cmd: for /L i net user', () => {
    const w = createWin();
    const r = runCmd(w, '@echo off\nfor /L %%i in (1,1,%1) do net user u%%i P@ss /add', ['3']);
    expect(r.error).toBeUndefined();
    expect(w.users.filter((u) => /^u\d$/.test(u.name)).length).toBe(3);
  });
});
