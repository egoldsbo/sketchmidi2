import { PLAYING_MODE, TRACK_MODE } from '../constants/modes';
import clamp from './clamp';
import transpose from './transpose';

type Track = {
  channel: number;
  octave: number;
  mode: number;
  playingMode: number;
  currentSection: number;
  isMuted: boolean;
  randomThreshold: number;
  patterns: { notes: number[][] }[][];
};

type Song = {
  tracks: Track[];
  currentPattern: number;
  transpositions: number[][];
  key: number;
  scaleType: number;
  beatScale: number[];
};

type Voice = { track: number; row: number; channel: number; note: number };
type Send = (type: 'noteon' | 'noteoff', data: {
  channel: number; note: number; velocity: number;
}) => void;

function column(song: Song, track: Track, step: number) {
  const section = track.playingMode === PLAYING_MODE.PATTERN
    ? Math.floor(step / 16) : track.currentSection;
  return track.patterns[song.currentPattern][section].notes[step % 16];
}

function pitch(song: Song, track: Track, step: number, degree: number) {
  if (track.mode === TRACK_MODE.BEAT) return song.beatScale[degree];
  const shift = song.transpositions[song.currentPattern][Math.floor(step / 16)];
  return clamp(transpose(track.octave * 12, shift + song.scaleType + degree) + song.key, 0, 127);
}

// The process sending MIDI owns the exact pitches that actually sounded.
// Several rows or tracks can share one physical channel/pitch.
export default class Playback {
  private voices = new Set<Voice>();
  private step = -1;

  private send: Send;

  constructor(send: Send) { this.send = send; }

  private shared(channel: number, note: number) {
    for (const voice of this.voices) {
      if (voice.channel === channel && voice.note === note) return true;
    }
    return false;
  }

  private release(voice: Voice) {
    this.voices.delete(voice);
    const { channel, note } = voice;
    if (!this.shared(channel, note)) this.send('noteoff', { channel, note, velocity: 0 });
  }

  silence() {
    for (const voice of this.voices) this.release(voice);
    this.step = -1;
  }

  // Recheck only held notes when an edit arrives. A new onset (1 or 4)
  // retriggers on a step boundary, but an unrelated edit cannot retrigger it.
  reconcile(song: Song, advancing = false) {
    for (const voice of this.voices) {
      const track = song.tracks[voice.track];
      if (!track || track.isMuted || track.channel !== voice.channel) {
        this.release(voice);
        continue;
      }
      const cells = column(song, track, this.step);
      const cell = cells[voice.row];
      const continues = cell === 2 || cell === 3;
      if (!cell || (advancing && (!continues || this.step % 16 === 0)) ||
          pitch(song, track, this.step, cells.length - 1 - voice.row) !== voice.note) {
        this.release(voice);
      }
    }
  }

  advance(song: Song, step: number) {
    this.step = step;
    this.reconcile(song, true);
    song.tracks.forEach((track, index) => {
      if (track.isMuted) return;
      const cells = column(song, track, step);
      cells.forEach((cell, row) => {
        if (cell !== 1 && cell !== 4) return;
        if (Math.random() * 100 >= track.randomThreshold) return;
        const channel = track.channel;
        const note = pitch(song, track, step, cells.length - 1 - row);
        if (!Number.isInteger(note) || note < 0 || note > 127) return;
        if (!this.shared(channel, note)) this.send('noteon', { channel, note, velocity: 127 });
        this.voices.add({ track: index, row, channel, note });
      });
    });
  }
}
