const { spawnSync } = require('node:child_process');

const executable = process.argv[2];
const result = spawnSync(executable || require('electron'), executable ? [] : ['./app'], {
  env: { ...process.env, SKETCHMIDI_SMOKE: '1', NODE_ENV: 'production' },
  stdio: 'inherit',
  timeout: 45000,
});
if (result.error) throw result.error;
if (result.status !== 0) throw new Error(`SketchMIDI startup failed: ${result.signal || result.status}`);
