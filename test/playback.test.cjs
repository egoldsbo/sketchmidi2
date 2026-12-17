const { test } = require('node:test');
const assert = require('node:assert/strict');
require('@babel/register')({ extensions: ['.ts', '.tsx'], envName: 'test' });
const Playback = require('../app/utils/playback').default;
const { editorUpdate, applyUpdate } = require('../app/utils/editorSync');
const { editorReducer } = require('../app/redux/reducers/tracks');
const { updateTrackNote } = require('../app/redux/actions');

function setup() {
  const song = structuredClone(editorReducer(undefined, { type: 'init' }));
  const first = song.tracks[0];
  const second = structuredClone(first);
  second.channel = 1;
  song.tracks.push(second);
  const cells = second.patterns[0][0].notes;
  [4, 2, 2, 3].forEach((value, i) => { cells[i][7] = value; });
  const log = [];
  const player = new Playback((type, { channel, note }) => log.push([type, channel, note]));
  return { song, first, second, log, player };
}

const on = ['noteon', 1, 60];
const off = ['noteoff', 1, 60];

test('editing another track preserves a sustain through its scheduled release', () => {
  const { song, first, log, player } = setup();
  first.patterns[0][0].notes[6][7] = 1;
  player.advance(song, 0);
  first.patterns[0][0].notes[6][7] = 0;
  player.reconcile(song);
  first.octave++;
  player.reconcile(song);
  first.isMuted = true;
  player.reconcile(song);
  for (let i = 1; i <= 3; i++) player.advance(song, i);
  assert.deepEqual(log, [on]);
  player.advance(song, 4);
  player.advance(song, 0);
  player.silence();
  player.silence();
  assert.deepEqual(log, [on, off, on, off]);
});

for (const [setting, edit] of Object.entries({
  key: song => { song.key++; },
  channel: (_, t) => { t.channel = 15; },
  octave: (_, t) => { t.octave++; },
  mute: (_, t) => { t.isMuted = true; },
  erase: (_, t) => { t.patterns[0][0].notes[0][7] = 0; },
  remove: song => song.tracks.pop(),
  pattern: song => { song.currentPattern++; },
  transpose: song => { song.transpositions[0][0]++; },
})) {
  test(setting + ' releases the original MIDI channel and pitch exactly once', () => {
    const { song, second, log, player } = setup();
    player.advance(song, 0);
    edit(song, second);
    player.reconcile(song);
    assert.deepEqual(log, [on, off]);
    player.silence();
    assert.equal(log.length, 2);
  });
}

test('shared channel and pitch stay on until the last owner releases', () => {
  const { song, first, second, player, log } = setup();
  first.channel = second.channel;
  first.patterns[0][0].notes[0][7] = 1;
  player.advance(song, 0);
  player.advance(song, 1);
  assert.deepEqual(log, [on]);
  player.silence();
  assert.deepEqual(log, [on, off]);
});

test('an edit sends one changed section and reconstructs the song', () => {
  const { song } = setup();
  const copy = applyUpdate(null, structuredClone(editorUpdate(null, song)));
  const next = editorReducer(song, updateTrackNote({ x: 0, y: 2 }, { x: 5, y: 2 }));
  const patch = editorUpdate(song, next);
  assert.equal(patch.tracks.length, 1);
  assert.equal(patch.tracks[0].sections.length, 1);
  assert.deepEqual(applyUpdate(copy, structuredClone(patch)), next);
  assert.deepEqual(editorUpdate(next, next), { fields: {}, tracks: [] });
});
