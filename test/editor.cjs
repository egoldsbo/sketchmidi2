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
const { applyUpdate } = require('../app/utils/editorSync');
const updates = [];
ipcMain.on('state', (_, update) => {
  updates.push(update);
  editor = applyUpdate(editor, structuredClone(update));
});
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
    // Release immediately after crossing the last cell. The grid and the
    // miniature preview must agree with the saved notes after a fast erase.
    const drag = (from, to) => js(`(() => {
      const cell = x => document.querySelector('button[x="' + x + '"][y="0"]');
      const fire = (x, type) => cell(x).dispatchEvent(new PointerEvent(type, {
        bubbles: true, pointerType: 'mouse'
      }));
      fire(${from}, 'pointerdown');
      fire(${to}, 'pointerover');
      fire(${to}, 'pointerup');
    })()`);
    const row = () => editor.tracks[0].patterns[0][0].notes.slice(1, 8).map(c => c[0]);
    const colors = () => js(`Array.from({ length: 7 }, (_, i) =>
      [...document.querySelectorAll('button[x="' + (i + 1) + '"][y="0"]')]
        .slice(0, 2).map(b => getComputedStyle(b.firstElementChild).color))`);
    const empty = await colors();
    await drag(1, 7);
    await until(() => row().every(Boolean));
    const filled = await colors();
    filled.forEach((pair, i) => {
      assert.equal(pair.length, 2);
      pair.forEach((color, j) => assert.notEqual(color, empty[i][j]));
    });
    await drag(7, 1);
    await wait(150);
    assert.deepEqual(row(), Array(7).fill(0));
    assert.deepEqual(await colors(), empty);
    await icon('cog');
    await button('Save');
    await until(() => editor.changesWereSaved);
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.deepEqual(saved.tracks[0].patterns[0][0].notes.slice(1, 8).map(c => c[0]), row());
    console.log('Passed rapid left-drag erase in grid, preview and saved song');
    // Ten tracks at maximum tempo. Keep a reference note on every step
    // while repeatedly drawing and erasing the same row on track one.
    song.tempo = 360;
    song.tracks = Array.from({ length: 10 }, (_, channel) => {
      const track = structuredClone(saved.tracks[0]);
      track.channel = channel;
      track.name = String(channel + 1);
      track.patterns[0][0].notes.forEach(c => {
        c.fill(0);
        if (channel) c[0] = 1;
      });
      return track;
    });
    fs.writeFileSync(file, JSON.stringify(song));
    await button('Load');
    await icon('cog');
    await until(() => editor.tracks.length === 10);
    updates.length = 0;
    events.length = 0;
    await icon('play');
    await until(() => notes('noteon').length >= 18);
    for (let i = 0; i < 20; i++) {
      await drag(0, 15);
      await drag(15, 0);
    }
    await icon('stop');
    await until(() => events.some(e => e.type === 'stop'));
    assert.equal(updates.length, 40);
    assert.ok(updates.every(u => !u.editor && u.tracks.length === 1 &&
      u.tracks[0].sections.length === 1));
    assert.deepEqual(row(), Array(7).fill(0));
    const held = new Set();
    for (const { type, data } of events) {
      if (type !== 'noteon' && type !== 'noteoff') continue;
      const id = data.channel + '/' + data.note;
      if (type === 'noteon') {
        assert.ok(!held.has(id), 'Retrigger before Note Off: ' + id);
        held.add(id);
      } else {
        assert.ok(held.delete(id), 'Unmatched Note Off: ' + id);
      }
    }
    assert.equal(held.size, 0);
    console.log('Passed 40 edits at 360 BPM, 10 tracks, no full-song updates or hanging notes');
    const key = (code, shift = false) => js(`document.dispatchEvent(new KeyboardEvent(
      'keydown', { bubbles: true, keyCode: ${code}, which: ${code},
      ${process.platform === 'darwin' ? 'metaKey' : 'ctrlKey'}: ${code !== 46}, shiftKey: ${shift} }))`);
    const save = async () => {
      await icon('cog');
      await button('Save');
      await until(() => editor.changesWereSaved);
      await icon('cog');
    };
    song.tracks.length = 2;
    const wide = song.tracks[1];
    wide.rows = 15;
    wide.mode = 1;
    for (const pattern of wide.patterns) {
      for (const section of pattern) {
        section.columns = 15;
        section.notes = Array.from({ length: 16 }, () => Array(15).fill(0));
      }
    }
    wide.patterns[0][0].notes[0][0] = 1;
    wide.patterns[0][0].notes[1][14] = 1;
    fs.writeFileSync(file, JSON.stringify(song));
    await icon('cog');
    await button('Load');
    await icon('cog');
    await until(() => editor.tracks.length === 2);
    const first = () => editor.tracks[0].patterns[0][0].notes;
    await key(50);
    await until(() => editor.activeTrack === 1);
    await key(67);
    await key(49);
    await until(() => editor.activeTrack === 0);
    await save();
    await key(86);
    await until(() => !editor.changesWereSaved);
    assert.equal(first()[0].length, 8);
    assert.ok(first()[0].every(n => n === 0));
    assert.equal(first()[1][7], 1);
    await key(67, true);
    await js("document.querySelectorAll('button [data-icon=plus]')[4].closest('button').click()");
    await until(() => editor.currentPattern === 1);
    await key(86);
    const pasted = () => editor.tracks[0].patterns[1][0].notes;
    await until(() => pasted()[1][7] === 1);
    assert.deepEqual(pasted(), first());
    await key(50);
    await until(() => editor.activeTrack === 1);
    await key(86);
    await until(() => editor.tracks[1].patterns[1][0].notes[1][14] === 1);
    await save();
    const result = JSON.parse(fs.readFileSync(file, 'utf8'));
    for (const track of result.tracks) {
      for (const section of track.patterns[1]) {
        assert.equal(section.columns, track.rows);
        assert.ok(section.notes.every(column => column.length === track.rows));
      }
    }
    await key(46);
    await until(() => !editor.changesWereSaved);
    assert.equal(editor.tracks[1].patterns[1][0].notes[1][14], 0);
    console.log('Passed cross-pattern paste, mixed rows and unsaved paste/delete');
    app.exit(0);
  });
});

require('../app/main.prod.js');
