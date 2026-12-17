# SketchMIDI

## Windows x64

Install Node.js 24 and enable Corepack. The project pins Yarn Classic 1.22.22.
Run from the repository root in PowerShell.

```powershell
corepack enable
yarn install --frozen-lockfile
yarn test
yarn package-win
node test/smoke.cjs "releases/win-unpacked/SketchMIDI.exe"
```

The root install also installs the separate runtime dependencies in app using
its frozen lockfile. EasyMIDI uses a prebuilt Node-API MIDI binding on Windows
x64. The installer is written to releases/SketchMIDI.Setup.1.0.7.exe.
The Windows installer workflow silently installs the EXE, checks that the
editor renders and uploads the installer as SketchMIDI-Windows-x64.

For MIDI output, create a loopMIDI port named SketchMIDI before starting the
app. Connect your synth or DAW to that input. If the port is missing, the
editor can still open. Restart after creating the port.

## Checks

Run `yarn test-all` to run the unit tests, compile both production bundles
and launch the editor in Electron. The editor test uses simulated MIDI and file dialogs to check song saving, loading and chord playback. The smoke test suppresses the missing-port
dialog and update check. It needs a desktop and does not verify hardware.
To check routing, record a pattern in a DAW, confirm note-on and note-off,
change tempo, toggle MIDI clock, and verify that Stop leaves no notes held.
Save and reopen the pattern and compare the grid and track settings.

## Playback checks

The main process owns active MIDI notes. It keeps the original channel and
pitch until the last track using that note releases it. Edits send changed
fields and sections. Opening a song or changing the track count replaces the
snapshot and releases held notes. The external clock intentionally sends
12 pulses per editor beat. Four sequencer columns advance per beat.

The editor test also runs 40 alternating draw and erase gestures at 360 BPM
with ten tracks. It fails on full-song updates during those edits, duplicate
Note On, unmatched Note Off, or notes left active after Stop. Timing checks
use simulated MIDI output, so verify device latency separately.
