// Exercise the production renderer and IPC. Replace only the hardware and dialogs.
const { app, dialog, ipcMain } = require('electron');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { setTimeout: wait } = require('node:timers/promises');
const midi = require('../app/node_modules/easymidi');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sketchmidi-'));
const file = path.join(dir, 'song.json');
app.setPath('userData', dir);
const events = [];
let editor;
ipcMain.on('state', (_, { fullState }) => { editor = fullState.editor; });
midi.getOutputs = () => ['SketchMIDI 1'];
midi.Output = class {
  send(type, data) { events.push({ type, data }); }
  close() {}
};

let cancel = true;
dialog.showSaveDialog = async () => ({ filePath: file });
dialog.showOpenDialogSync = () => cancel ? undefined : [file];

function fail(error) {
  console.error(error);
  app.exit(1);
}
dialog.showErrorBox = (title, message) => fail(new Error(title + ' ' + message));
process.on('unhandledRejection', fail);
process.on('uncaughtException', fail);
setTimeout(() => fail(new Error('Editor test timed out')), 30000);

async function until(predicate) {
  while (!predicate()) await wait(25);
}

app.once('browser-window-created', (_, window) => {
  const js = code => window.webContents.executeJavaScript(code);
  const button = label => js(`[...document.querySelectorAll('button')]
    .find(b => b.textContent.trim() === '${label}').click()`);
  const icon = name => js(`document.querySelector('[data-icon="${name}"]').closest('button').click()`);
  const notes = type => events.filter(e => e.type === type).map(e => e.data.note).sort();

  window.webContents.once('did-finish-load', async () => {
    await icon('cog');
    await button('Save');
    await until(() => editor?.filePath === file);
    const song = JSON.parse(fs.readFileSync(file, 'utf8'));
    await button('Load');
    cancel = false;
    const column = song.tracks[0].patterns[0][0].notes[0];
    column[column.length - 1] = 1;
    column[column.length - 3] = 1;
    fs.writeFileSync(file, JSON.stringify(song));
    await button('Load');
    await icon('cog');
    await until(() => editor.tracks[0].patterns[0][0].notes[0].includes(1));
    await icon('play');
    await until(() => notes('noteoff').length >= 2);
    await icon('stop');
    await until(() => events.some(e => e.type === 'stop'));
    assert.deepEqual(notes('noteon'), [60, 64]);
    assert.deepEqual(notes('noteoff'), [60, 64]);
    for (const type of ['start', 'clock', 'cc']) {
      assert.ok(events.some(e => e.type === type), type);
    }
    console.log('Passed save, cancel, load, chord playback and MIDI transport');
    app.exit(0);
  });
});

require('../app/main.prod.js');
