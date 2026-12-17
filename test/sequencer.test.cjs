const { test } = require('node:test');
const assert = require('node:assert/strict');
require('@babel/register')({ extensions: ['.ts', '.tsx'], envName: 'test' });
const transpose = require('../app/utils/transpose').default;
const Swinger = require('../app/utils/swinger').default;
const openOutput = require('../app/utils/midiOutput').default;
const midi = require('../app/node_modules/easymidi');

test('diatonic transpose crosses the octave in both directions', () => {
  assert.deepEqual(Array.from({ length: 8 }, (_, i) => transpose(60, i)),
    [60, 62, 64, 65, 67, 69, 71, 72]);
  assert.equal(transpose(72, -7), 60);
});

test('tempo and swing set the two clock intervals and offbeat delay', () => {
  const clock = new Swinger(() => {}, 120);
  assert.equal(clock.tick.timeInterval, 500 / 12);
  clock.setTempo(100);
  clock.setSwing(0.5);
  assert.equal(clock.tick.timeInterval, 100);
  assert.equal(clock.tack.startOffset, 62.5);
});

function ports(...names) {
  return {
    getOutputs: () => names,
    Output: class {
      constructor(...args) { this.args = args; }
    },
  };
}

test('opens the existing numbered port with its original spelling', () => {
  const output = openOutput(ports('Synth', 'SketchMIDI 1'), 'win32');
  assert.deepEqual(output.args, ['SketchMIDI 1']);
});

test('Windows does not attempt an unsupported virtual output', () => {
  assert.equal(openOutput(ports('Synth'), 'win32'), undefined);
});

test('creates a virtual port on supported systems', () => {
  assert.deepEqual(openOutput(ports(), 'darwin').args, ['sketchmidi', true]);
});

test('native MIDI package loads and encodes note, CC and transport messages', () => {
  const encode = midi.Output.prototype.parseMessage;
  assert.deepEqual(encode('noteon', { channel: 2, note: 60, velocity: 127 }), [146, 60, 127]);
  assert.deepEqual(encode('noteoff', { channel: 2, note: 60, velocity: 0 }), [130, 60, 0]);
  assert.deepEqual(encode('cc', { channel: 0, controller: 1, value: 64 }), [176, 1, 64]);
  assert.deepEqual(['start', 'clock', 'stop'].map(type => encode(type).map(Number)), [[250], [248], [252]]);
});

test('saving and reopening a song preserves the tracks and current file path', () => {
  const { editorReducer } = require('../app/redux/reducers/tracks');
  const { saveTracks, loadTracks } = require('../app/redux/actions');
  const song = editorReducer(undefined, { type: 'init' });
  const saved = editorReducer(song, saveTracks('song.json'));
  assert.equal(saved.filePath, 'song.json');
  assert.equal(saved.changesWereSaved, true);
  const state = JSON.parse(JSON.stringify(song));
  const reopened = editorReducer(saved, loadTracks({ state, filePath: 'copy.json' }));
  assert.deepEqual(reopened.tracks, state.tracks);
  assert.equal(reopened.filePath, 'copy.json');
});

test('active notes survive IPC state updates and reset when reopening a song', () => {
  const { editorReducer } = require('../app/redux/reducers/tracks');
  const { changePlayingNotes, loadTracks, saveTracks } = require('../app/redux/actions');
  const saved = editorReducer(undefined, saveTracks('song.json'));
  const playing = editorReducer(saved, changePlayingNotes(saved.tracks[0].name, [60, 64]));
  assert.deepEqual(playing.tracks[0].playingnotes, [60, 64]);
  assert.equal(playing.changesWereSaved, true);
  const reopened = editorReducer(saved, loadTracks({ state: playing, filePath: 'song.json' }));
  assert.deepEqual(reopened.tracks[0].playingnotes, []);
});
