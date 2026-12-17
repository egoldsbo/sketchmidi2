/* eslint global-require: off, no-console: off */

/**
 * This module executes inside of electron's main process. You can start
 * electron renderer process from here and communicate with the other processes
 * through IPC.
 *
 * When running `yarn build` or `yarn build-main`, this file is compiled to
 * `./app/main.prod.js` using webpack. This gives us some performance wins.
 */
import path from 'path';
import { app, BrowserWindow, ipcMain, dialog } from 'electron';
import { autoUpdater } from 'electron-updater';
import log from 'electron-log';
import * as easymidi from 'easymidi';
import openOutput from './utils/midiOutput';

const smokeTest = process.env.SKETCHMIDI_SMOKE === '1';
import MenuBuilder from './menu';
import fs from 'fs';
import Playback from './utils/playback';
import { applyUpdate } from './utils/editorSync';
import Swinger from './utils/swinger';

export default class AppUpdater {
  constructor() {
    log.transports.file.level = 'info';
    autoUpdater.logger = log;

    autoUpdater.checkForUpdates().catch(error => log.error(error));

    autoUpdater.on('update-available', () => {
      dialog.showMessageBox({
        type: 'info',
        title: 'Update Available',
        message: 'A new version of SketchMIDI is available. Do you want to update now?',
        buttons: ['Update', 'Later']
      }).then((result) => {
        if (result.response === 0) { // The user selected 'Update'
          autoUpdater.downloadUpdate();
        }
      });
    });

    autoUpdater.on('update-not-available', () => {
      console.log('Update not available');
    });

    autoUpdater.on('error', (err) => {
      dialog.showErrorBox('Error: ', err == null ? "unknown" : (err.stack || err).toString());
    });

    autoUpdater.on('update-downloaded', () => {
      dialog.showMessageBox({
        title: 'Install Updates',
        message: 'Updates downloaded, application will be quit for update...'
      }).then(() => {
        setImmediate(() => autoUpdater.quitAndInstall());
      });
    });
  }
}



let mainWindow: BrowserWindow | null = null;

if (process.env.NODE_ENV === 'production') {
  const sourceMapSupport = require('source-map-support');
  sourceMapSupport.install();
}

if (
  process.env.NODE_ENV === 'development' ||
  process.env.DEBUG_PROD === 'true'
) {
  require('electron-debug')();
}

const installExtensions = async () => {
  const {
    default: install,
    REACT_DEVELOPER_TOOLS,
    REDUX_DEVTOOLS
  } = require('electron-devtools-installer');
  const extensions = [REACT_DEVELOPER_TOOLS];

  return Promise.all(
    extensions.map((devTool) =>
      install(devTool, { loadExtensionOptions: { allowFileAccess: true }, forceDownload: false })
        .then((name) => console.log(`Added Extension:  ${name}`))
        .catch((err) => console.log('An error occurred: ', err))
    )
  ).catch(console.log);
};

app.whenReady().then(async () => {
  if (
    process.env.NODE_ENV === 'development' ||
    process.env.DEBUG_PROD === 'true'
  ) {
    await installExtensions();

  }
});

const createWindow = async () => {
  let stateIsSaved = false;

  mainWindow = new BrowserWindow({
    show: false,
    width: 1024,
    height: 728,
    webPreferences:
      (process.env.NODE_ENV === 'development' ||
        process.env.E2E_BUILD === 'true') &&
        process.env.ERB_SECURE !== 'true'
        ? {
          nodeIntegration: true,
          contextIsolation: false,
        }
        : {
          sandbox: false,
          preload: path.join(__dirname, 'dist/renderer.prod.js'),
        },
  });



  let tickObserved = false;
  if (smokeTest) {
    process.on('uncaughtException', error => {
      console.error(error);
      app.exit(1);
    });
    process.on('unhandledRejection', error => {
      console.error(error);
      app.exit(1);
    });
    const contents = mainWindow.webContents;
    contents.once('did-fail-load', () => app.exit(1));
    contents.once('render-process-gone', () => app.exit(1));
    contents.once('did-finish-load', async () => {
      const rendered = await contents.executeJavaScript(
        `(async () => {
          const control = icon => document.querySelector('#root [data-icon="' + icon + '"]')?.closest('button');
          if (!document.styleSheets.length || !control('play')) return false;
          control('play').click();
          await new Promise(resolve => setTimeout(resolve, 500));
          if (!control('stop')) return false;
          control('stop').click();
          return Boolean(control('play'));
        })()`
      );
      app.exit(rendered && tickObserved && !swinger.isPlaying ? 0 : 1);
    });
  }
  mainWindow.loadFile(path.join(__dirname, 'app.html'));

  mainWindow.on('close', function (e) {
     if (!stateIsSaved) {
       const choice = dialog.showMessageBoxSync(mainWindow, {
         type: 'question',
         buttons: ['Yes', 'No'],
         title: 'Unsaved Track',
         message: 'You have unsaved changes. Are you sure you want to quit?',
       });
       if (choice === 1) {
         e.preventDefault();
         return;
       }
     }
     stopPlayback();
  });
  // @TODO: Use 'ready-to-show' event
  //        https://github.com/electron/electron/blob/master/docs/api/browser-window.md#using-ready-to-show-event
  mainWindow.webContents.on('did-finish-load', () => {

    if (!mainWindow) {
      throw new Error('"mainWindow" is not defined');
    }
    if (process.env.START_MINIMIZED) {
      mainWindow.minimize();
    } else {
      mainWindow.show();
      mainWindow.focus();
    }
  });

  let output;
  let editor;
  let counter = 0;
  let pulse = 0;
  let clockEnabled = true;
  const playback = new Playback((type, data) => output?.send(type, data));
  const swinger = new Swinger(() => {
    // Keep half-speed clock output and four sixteenth-note columns per beat.
    if (clockEnabled) output?.send('clock');
    if (pulse === 0 && editor) {
      tickObserved = true;
      playback.advance(editor, counter);
      mainWindow.webContents.send('tick', { col: counter });
      counter = (counter + 1) % 64;
    }
    pulse = (pulse + 1) % 3;
  }, 120);

  try {
    output = openOutput(easymidi, process.platform);
  } catch (error) {
    console.error('Unable to open SketchMIDI output', error);
    if (smokeTest && process.platform !== 'linux') throw error;
  }

  if (!output && !smokeTest) {
    dialog.showMessageBox(mainWindow, {
      type: 'error',
      title: 'No MIDI Device Found',
      message: 'No MIDI port named sketchMIDI was found and a virtual MIDI device could not be created. sketchMIDI will not function without a MIDI outlet. if using windows,it is reccomended to install the program "loopMIDI" and create a virtual MIDI device called SketchMIDI (case sensitive). https://www.tobias-erichsen.de/software/loopmidi.html'
    });
  }

  const panic = () => {
    playback.silence();
    const channels = new Set<number>(editor?.tracks.map(track => track.channel));
    channels.forEach(channel => output?.send('cc', { controller: 123, value: 0, channel }));
  };

  function stopPlayback() {
    if (!swinger.isPlaying) return;
    swinger.stop();
    panic();
    if (clockEnabled) output?.send('stop');
  }

  mainWindow.webContents.on('render-process-gone', stopPlayback);
  mainWindow.webContents.on('did-start-loading', stopPlayback);
  const unsubscribe: Array<() => void> = [];
  mainWindow.on('closed', () => {
    unsubscribe.forEach(remove => remove());
    stopPlayback();
    output?.close();
    mainWindow = null;
  });

  // Unregister this window's transport and file handlers when it closes.
  const listen = (channel: string, handler: (...args: any[]) => void) => {
    ipcMain.on(channel, handler);
    unsubscribe.push(() => ipcMain.removeListener(channel, handler));
  };

  listen('play', () => {
    if (!editor || swinger.isPlaying) return;
    counter = 0;
    pulse = 0;
    if (clockEnabled) output?.send('start');
    swinger.start();
  });
  listen('stop', stopPlayback);
  listen('panic', panic);
  listen('clock-switch-state', (_, enabled) => {
    if (enabled !== clockEnabled && swinger.isPlaying) {
      output?.send(enabled ? 'start' : 'stop');
    }
    clockEnabled = enabled;
  });

  listen('state', (_, update) => {
    if (update.editor) playback.silence();
    editor = applyUpdate(editor, update);
    stateIsSaved = editor.changesWereSaved;
    playback.reconcile(editor);
    const tempo = Number(editor.tempo);
    if (Number.isFinite(tempo) && tempo >= 10 && tempo <= 360 && tempo !== swinger.tempo) {
      swinger.setTempo(tempo);
    }
  });

  listen('saveTracksToFile', (evt, { state }) => {
    let options = {
      title: 'Save eMidi file',

      defaultPath: state.filePath || 'newSong.json',

      //Placeholder 4
      buttonLabel: 'Save',

      //Placeholder 3
      filters: [{ name: 'eMidi', extensions: ['json'] }],
    };
    dialog.showSaveDialog(mainWindow, options).then(async ({ filePath }) => {
      if (!filePath) return;
      const toSave = { ...state };
      delete toSave.filePath;
      await fs.promises.writeFile(filePath, JSON.stringify(toSave), 'utf8');
      evt.reply('fileSaved', { filePath });
    }).catch(error => dialog.showErrorBox('Save eMidi file', error.message));
  });

  listen('changeMode', (evt, { mode, newMode }) => {
    const choice = dialog.showMessageBoxSync(mainWindow, {
      type: 'question',
      buttons: ['Yes', 'No'],
      title: 'Change Mode',
      message: `You are trying to change the mode from ${mode} to ${newMode}. This will erase all notes on this track. Are you sure you want to proceed?`,
    });

    evt.returnValue = choice === 0;

  });

  listen('changeRows', (evt, { rows, newRows }) => {
    const choice = dialog.showMessageBoxSync(mainWindow, {
      type: 'question',
      buttons: ['Yes', 'No'],
      title: 'Change Rows',
      message: `You are trying to change the number of rows from ${rows} to ${newRows}. This will erase all notes on this track. Are you sure you want to proceed?`,
    });

    evt.returnValue = choice === 0;
  });




  listen('loadTracksFromFile', (evt, { filePath }) => {
    let options = {
      title: 'Load eMidi file',

      defaultPath: filePath ? path.dirname(filePath) : '',

      buttonLabel: 'Load',

      filters: [{ name: 'eMidi', extensions: ['json'] }],
    };
    const paths = dialog.showOpenDialogSync(mainWindow, options);
    if (!paths?.length) {
      evt.returnValue = null;
      return;
    }
    try {
      const state = JSON.parse(fs.readFileSync(paths[0], 'utf8'));
      if (!Array.isArray(state?.tracks) || !state.tracks.length) throw new Error('Invalid SketchMIDI file');
      evt.returnValue = { state, filePath: paths[0] };
    } catch (error) {
      evt.returnValue = null;
      dialog.showErrorBox('Load eMidi file', error.message);
    }
  });

  const menuBuilder = new MenuBuilder(mainWindow);
  menuBuilder.buildMenu();

  // Remove this if your app does not use auto updates
  // eslint-disable-next-line
  if (app.isPackaged && !smokeTest) new AppUpdater();
};

/**
 * Add event listeners...
 */

app.on('window-all-closed', () => {
  // Respect the OSX convention of having the application in memory even
  // after all windows have been closed
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('ready', createWindow);

app.on('activate', () => {
  // On macOS it's common to re-create a window in the app when the
  // dock icon is clicked and there are no other windows open.
  if (mainWindow === null) createWindow();
});
