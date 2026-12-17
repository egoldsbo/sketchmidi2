import type * as Midi from 'easymidi';

export default function openOutput(midi: typeof Midi, platform: string) {
  const name = midi.getOutputs().find(port => /sketchmidi/i.test(port));
  if (name) return new midi.Output(name);
  // WinMM needs an existing loopMIDI port.
  if (platform !== 'win32') return new midi.Output('sketchmidi', true);
  return undefined;
}
