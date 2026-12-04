import { spawnSync } from 'node:child_process';
if (
  spawnSync('git', ['rev-parse', '--git-dir'], { stdio: 'ignore' }).status === 0
)
  spawnSync('git', ['config', '--local', 'core.hooksPath', '.githooks']);
