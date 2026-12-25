import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {existsSync} from 'node:fs';
import {mkdir, mkdtemp, rm, symlink, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';

const script = fileURLToPath(new URL('../import-live.mjs',import.meta.url));
test('alpha importer refuses unknown resources, unsafe destinations and mixed modes before writing',async t=>{
  const dir = await mkdtemp(join(tmpdir(),'alive-import-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const install = join(dir,'Live Suite'), data = join(dir,'data');
  await mkdir(join(install,'Resources'),{recursive:true});
  await writeFile(join(install,'Resources','GUI.alp'),'wrong edition');
  const run = (...args)=>promisify(execFile)(process.execPath,[script,install,...args],
    {env:{...process.env,XDG_DATA_HOME:data}});
  await assert.rejects(run('--apply'),/Unsupported installed file/);
  await assert.rejects(run('--kit','unknown','--instruments-only'),/--apply/);
  assert.ok(!existsSync(data));
  await symlink(install,data,'dir');
  await assert.rejects(run('--apply'),/outside Live/);
  assert.ok(!existsSync(join(install,'alive')));
});
