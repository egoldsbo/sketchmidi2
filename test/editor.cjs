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
  send(type, data) { events.push({ type, data, time: performance.now() }); }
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
    const setTempo = async bpm => {
      await js(`(() => {
        const slider = document.querySelector('input[type=range]');
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
        setter.call(slider, '${bpm}');
        slider.dispatchEvent(new Event('input', { bubbles: true }));
      })()`);
      await until(() => editor.tempo === bpm);
    };
    await setTempo(60);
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
    // Every column plays one note, so MIDI output measures actual grid speed.
    const measure = async bpm => {
      const start = events.length;
      const sample = type => events.slice(start).filter(e => e.type === type);
      await until(() => sample('noteon').length >= 7);
      const interval = type => {
        // Drop the first event to exclude the pending pulse at the old tempo.
        const times = sample(type).slice(1);
        return (times.at(-1).time - times[0].time) / (times.length - 1);
      };
      const step = interval('noteon');
      const pulse = interval('clock');
      console.log(`${bpm} BPM: ${step.toFixed(1)} ms/column, ${pulse.toFixed(1)} ms/clock`);
      assert.ok(Math.abs(step - 60000 / bpm / 4) < 12);
      assert.ok(Math.abs(pulse - 60000 / bpm / 12) < 5);
    };

    await setTempo(120);
    assert.equal(song.tempo, 60);
    const grid = song.tracks[0].patterns[0][0].notes;
    grid.forEach((notes, i) => {
      notes.fill(0);
      notes[notes.length - 1 - (i % 2)] = 1;
    });
    fs.writeFileSync(file, JSON.stringify(song));
    const reload = async () => {
      await icon('cog');
      await button('Load');
      await icon('cog');
      await until(() => editor.tempo === 60);
    };
    await reload();
    events.length = 0;
    await icon('play');
    await measure(60);
    await setTempo(240);
    await measure(240);
    await setTempo(120);
    await measure(120);
    await reload();
    await measure(60);
    await icon('stop');
    await until(() => events.some(e => e.type === 'stop'));
    assert.deepEqual(events.filter(e => ['start', 'stop'].includes(e.type)).map(e => e.type),
      ['start', 'stop']);
    app.exit(0);
  });
});

require('../app/main.prod.js');
