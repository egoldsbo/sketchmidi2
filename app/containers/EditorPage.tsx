import React, { useState, useEffect, useCallback } from 'react';
import styled from '@emotion/styled';
import { ipcRenderer } from 'electron';
import { useSelector, useDispatch, useStore } from 'react-redux';
import { editorUpdate } from '../utils/editorSync';
import Mousetrap from 'mousetrap';


import { TRACK_MODE, PLAYING_MODE, KEYS, SCALE_TYPE } from '../constants/modes';

import StepSequencer from '../components/stepSequencer';
import Controls from '../components/controls';
import EditorNavbar from '../components/editorNavbar/editorNavbar';
import Button from '../components/button';
import RangeInput from '../components/rangeInput';
import TextInput from '../components/textInput';
import Preview from '../components/preview';
import EditorTemplate from '../components/editorTemplate';
import Modal from '../components/modal';
import HelpModal from '../components/help_modal';
import Select from '../components/select';
import {
  faCog,
  faStop,
  faPlay,
  faExclamation,
  faQuestion,
} from '@fortawesome/free-solid-svg-icons';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import Switch from '../components/switch';


import {
  changeChannel,
  changeKey,
  changeMode,
  changeOctave,
  changeRows,
  changePlayingMode,
  changeScaleType,
  changeBeatScale,
  changeSwing,
  changeTempo,
  changeTrack,
  createTrack,
  muteTrack,
  updateTrackLabel,
  removeTrack,
  loadTracks,
  overwriteTrackNotes,
  overwriteTrackPattern,
  clearSectionMeasureNotes,
  clearSectionNotes,
  saveTracks,
  updateTransposition,
  updateSelectedPattern,
  updateSelectedSection,
  updateTrackNote,
  updateTrackThreshold,
} from '../redux/actions';

import { cloneMatrix } from '../redux/reducers/tracks';

const MAX_TABS = 16;

const scaleOptions = Object.entries(SCALE_TYPE).map(([k, v]) => ({
  value: v,
  label: k,
}));

const keyOptions = Object.entries(KEYS).map(([k, v]) => ({
  value: v,
  label: k,
}));

const Menu = styled.div`
  width: 100%;
  height: 100%;
  display: flex;
  align-items: center;
`;

const Label = styled.label`
  font-family: nunito;
  margin-left: 8px;
  margin-right: 8px;
`;

export default function EditorPage() {


  const [clockSwitchState, setClockSwitchState] = useState(true);

  const toggleClockSwitch = () => {
    const newState = !clockSwitchState;
    setClockSwitchState(newState);
    // Send the updated state to the main process
    ipcRenderer.send('clock-switch-state', newState);
  };

  const dispatch = useDispatch();
  const store = useStore();

  const [lastPlayedCol, setLastPlayedCol] = useState(0);

  const [isConfigOpen, setIsConfigOpen] = useState(false);
  const [isHelpOpen, setIsHelpOpen] = useState(false);
  const [isPasting, setIsPasting] = useState(false);
  const [sectionToCopy, setSectionToCopy] = useState(-1);
  const [notesToCopy, setNotesToCopy] = useState(false);
  const [copyType, setCopyType] = useState('section');

  const stateToSave = useSelector((state: any) => state.editor);

  const {
    tempo,
    swing,
    filePath,
    beatScale,
    key: masterKey,
    scaleType: masterScaleType,
    activeTrack: selectedTab,
    currentPattern,
    tracks,
    transpositions: allTranspositions,
  } = stateToSave;

  const numberOfTabs = tracks.length;
  const currentTrack = tracks[selectedTab];
  const octave = currentTrack.octave;
  const channel = currentTrack.channel;

  const transpositions = allTranspositions[currentPattern];




  const setOctave = (newOctave) => {
    if (typeof newOctave === 'string') {
      newOctave = parseInt(newOctave, 10);

    }

    dispatch(changeOctave(newOctave));
  };

  const setChannel = (newChannel) => {

    dispatch(changeChannel(newChannel));
  };

  const mode = tracks[selectedTab].mode;
  const setMode = (newMode) => {

   const shouldChangeMode = ipcRenderer.sendSync('changeMode', {
      mode,
      newMode
    });

    if (shouldChangeMode) {
      dispatch(changeMode(newMode));
    }
  };

  const [isPlaying, setIsPlaying] = useState(false);

  const [subDivisions, setSubDivisions] = useState(4);

  const dragStart = React.useRef<{ x: number; y: number } | null>(null);
  const [temporaryNotes, setTemporaryNotes] = useState(false);
  const previewFrame = React.useRef(0);

  const currentNotes =
    currentTrack.patterns[currentPattern][
      currentTrack.currentSection
    ].notes;

  const setRows = (newRows: string | number) => {
    const shouldChangeMode = ipcRenderer.sendSync('changeRows', {
      rows: currentNotes[0].length,
      newRows,
    });

    if (shouldChangeMode) {
      dispatch(changeRows(+newRows));
    }
  };


  const currentMatrix = temporaryNotes || currentNotes;
  // Publish edits directly from Redux so play/stop cannot overtake an edit.
  const replaceSong = React.useRef(false);
  useEffect(() => {
    let previous;
    const sync = () => {
      const editor = store.getState().editor;
      if (previous === editor) return;
      ipcRenderer.send('state', editorUpdate(replaceSong.current ? null : previous, editor));
      previous = editor;
      replaceSong.current = false;
    };
    sync();
    return store.subscribe(sync);
  }, [store]);

  const saveTracksToFile = () => {
    ipcRenderer.send('saveTracksToFile', {
      state: stateToSave,
    });
  };

  const onChangeBeatScale = (i: number) => (beat: string) => {
    dispatch(changeBeatScale(i, parseInt(beat, 10)));
  };

  const loadTracksFromFile = () => {
    const tracksFromFile = ipcRenderer.sendSync('loadTracksFromFile', {
      filePath,
    });

    if (tracksFromFile) {
      replaceSong.current = true;
      dispatch(loadTracks(tracksFromFile));
    }
  };
  const tick = (evt: any, { col }: any) => {
    setLastPlayedCol(col);
  };

  const changeTempoOnTone = (newTempo: number | string) => {
    let t: number;

    if (typeof newTempo === 'string') {
      t = parseInt(newTempo, 10);
    } else {
      t = newTempo;
    }

    dispatch(changeTempo(t));

  };

  const changeSwingOnTone = (newSwing: number | string) => {
    let swing: number;

    if (typeof newSwing === 'string') {
      swing = parseInt(newSwing, 10);
    } else {
      swing = newSwing;
    }

    dispatch(changeSwing(swing / 100));
  };

  const toggleIsPlaying = () => {
    setIsPlaying((isPlaying) => {
      if (isPlaying) {
        ipcRenderer.send('stop');
      } else {
        setLastPlayedCol(0);
        ipcRenderer.send('play');
      }

      return !isPlaying;
    });
  };

  const onCopyPatternShortcut = useCallback(() => {
    setSectionToCopy(0);
    setNotesToCopy(currentTrack.patterns[currentPattern]);
    setCopyType('pattern');
    setIsPasting(true);
  }, [currentTrack, currentPattern]);

  const onCopyShortcut = useCallback(() => {
    setSectionToCopy(currentTrack.currentSection);
    setNotesToCopy(currentTrack.patterns[currentPattern]);
    setCopyType('section');
    setIsPasting(true);
  }, [currentTrack, currentPattern]);

  const onPasteShortcut = useCallback(() => {

    if (!notesToCopy) return;
    if (copyType === 'pattern') {
      dispatch(overwriteTrackPattern(notesToCopy, currentPattern));
    } else {
      dispatch(
        overwriteTrackNotes(
          notesToCopy[sectionToCopy],
          currentTrack.currentSection
        )
      );
    }

    setIsPasting(false);
  }, [sectionToCopy, currentTrack, currentPattern, notesToCopy, copyType]);

  const onShiftDelShortcut = useCallback(() => {
    clearSection();
  }, []);

  const onDelShortcut = useCallback(() => {
    clearSectionMeasure();
  }, []);

  const onSpaceShortcut = useCallback(() => {
    toggleIsPlaying();
  }, []);

  const onShiftSpaceShortcut = useCallback(() => {
    toggleIsPlaying();
  }, []);



  useEffect(() => {


    Mousetrap.bind('mod+c', onCopyShortcut);
    Mousetrap.bind('mod+shift+c', onCopyPatternShortcut);
    Mousetrap.bind('mod+v', onPasteShortcut);
    Mousetrap.bind('del', onDelShortcut);
    Mousetrap.bind('shift+del', onShiftDelShortcut);
    Mousetrap.bind('space', onSpaceShortcut);
    Mousetrap.bind('shift+space', onShiftSpaceShortcut);

    Mousetrap.bind('1', () => setTabMute(0));
    Mousetrap.bind('2', () => setTabMute(1));
    Mousetrap.bind('3', () => setTabMute(2));
    Mousetrap.bind('4', () => setTabMute(3));
    Mousetrap.bind('5', () => setTabMute(4));
    Mousetrap.bind('6', () => setTabMute(5));
    Mousetrap.bind('7', () => setTabMute(6));
    Mousetrap.bind('8', () => setTabMute(7));
    Mousetrap.bind('9', () => setTabMute(8));
    Mousetrap.bind('0', () => setTabMute(9));

    Mousetrap.bind('mod+1', () => selectTab(0));
    Mousetrap.bind('mod+2', () => selectTab(1));
    Mousetrap.bind('mod+3', () => selectTab(2));
    Mousetrap.bind('mod+4', () => selectTab(3));
    Mousetrap.bind('mod+5', () => selectTab(4));
    Mousetrap.bind('mod+6', () => selectTab(5));
    Mousetrap.bind('mod+7', () => selectTab(6));
    Mousetrap.bind('mod+8', () => selectTab(7));
    Mousetrap.bind('mod+9', () => selectTab(8));
    Mousetrap.bind('mod+0', () => selectTab(9));

    return () => {};
  }, [onCopyShortcut, onCopyPatternShortcut, onPasteShortcut]);

  useEffect(() => {
    const saved = (_event, { filePath }) => dispatch(saveTracks(filePath));
    ipcRenderer.on('fileSaved', saved);
    ipcRenderer.on('tick', tick);
    return () => {
      ipcRenderer.removeListener('fileSaved', saved);
      ipcRenderer.removeListener('tick', tick);
    };
  }, [dispatch]);

  const sendPanicSignal = () => {
    ipcRenderer.send('panic');
  };

  const selectTab = useCallback((i: React.SetStateAction<number>) => {
    if(i < numberOfTabs) {
      dispatch(changeTrack(i));
    }
  }, [numberOfTabs]);

  const setTabMute = useCallback((i: React.SetStateAction<number>) => {
    if(i < numberOfTabs) {

      dispatch(muteTrack(i));
    }
  }, [numberOfTabs]);

  const setTabLabel = useCallback(
    (i: React.SetStateAction<number>, label: string) => {
      dispatch(updateTrackLabel(i, label));
    },
    []
  );

  const removeTab = useCallback((i: React.SetStateAction<number>) => {
    dispatch(removeTrack(i));
  }, []);

  const addTab = useCallback(() => {
    dispatch(createTrack());
  }, []);

  const onConfigOpen = () => setIsConfigOpen(!isConfigOpen);
  const onHelpOpen = () => setIsHelpOpen(!isHelpOpen);

  useEffect(() => {
    // Releasing outside the grid cancels the temporary edit.
    const cancelDrag = () => {
      if (!dragStart.current) return;
      dragStart.current = null;
      cancelAnimationFrame(previewFrame.current);
      setTemporaryNotes(false);
    };
    window.addEventListener('pointerup', cancelDrag);
    window.addEventListener('pointercancel', cancelDrag);
    window.addEventListener('blur', cancelDrag);
    return () => {
      cancelAnimationFrame(previewFrame.current);
      window.removeEventListener('pointerup', cancelDrag);
      window.removeEventListener('pointercancel', cancelDrag);
      window.removeEventListener('blur', cancelDrag);
    };
  }, []);

  const startUpdating = ({ x, y }) => {
    dragStart.current = { x, y };
    onUpdating({ x, y });
  };

  // Coalesce visual feedback only. Pointer-up always commits its own cell.
  const onUpdating = ({ x, y }) => {
    if (!dragStart.current) return;
    const startX = dragStart.current.x;
    cancelAnimationFrame(previewFrame.current);
    previewFrame.current = requestAnimationFrame(() => {
      const notes = cloneMatrix(currentNotes);
      if (x < startX) {
        for (let i = x; i <= startX; i++) {
          notes[i][y] = 0;
        }
      } else {
        let dx = x - startX;

        if (dx === 0) {
          notes[x][y] = 1 + 6;
        } else {
          notes[startX][y] = mode === TRACK_MODE.BEAT ? 1 + 6 : 4 + 6;
          for (let i = startX + 1; i < x; i++) {
            notes[i][y] = mode === TRACK_MODE.BEAT ? 1 + 6 : 2 + 6;
          }
          notes[x][y] = mode === TRACK_MODE.BEAT ? 1 + 6 : 3 + 6;
        }
      }

      setTemporaryNotes(notes);
    });
  };

  const stopUpdating = ({ x, y }) => {
    const startCell = dragStart.current;
    if (startCell && typeof x !== 'undefined' && typeof y !== 'undefined') {
      // Pointer-up is authoritative even if the last move hasn't rendered.
      dispatch(updateTrackNote(startCell, { x, y }));
    }
    dragStart.current = null;
    cancelAnimationFrame(previewFrame.current);
    setTemporaryNotes(false);
  };

  const onSectionClick = useCallback((i: number) => () => {
    dispatch(updateSelectedSection(i));
  }, [dispatch]);

  const clearSectionMeasure = () => {
    dispatch(clearSectionMeasureNotes());
  };

  const clearSection = () => {
    dispatch(clearSectionNotes());
  };

  const onChangeScaleType = (v) => {


    if (typeof v === 'string') {
      v = parseInt(v, 10);
    }

    dispatch(changeScaleType(v));
  };

  const onUpdateRandomThreshold = (v) => {
    dispatch(updateTrackThreshold(v));
  };

  const onSectionCopyPaste = (i: number) => (event: any) => {
    if (isPasting) {
      if (i !== sectionToCopy) {
        dispatch(overwriteTrackNotes(notesToCopy[sectionToCopy], i));
      } else {
        setIsPasting(false);
      }
    } else {
      setSectionToCopy(i);
      setNotesToCopy(currentTrack.patterns[currentPattern]);
      setCopyType('section');
      setIsPasting(true);
    }
  };

  const onMeasureDrop = (from: number, to: number) => {

    dispatch(
      overwriteTrackNotes(
        currentTrack.patterns[currentPattern][from],
        to
      )
    );
  };

  const setIsPattern = (pat) => {
    dispatch(
      changePlayingMode(
        !currentTrack.playingMode ? PLAYING_MODE.MEASURE : PLAYING_MODE.PATTERN
      )
    );
  };

  const transposeSectionUp = (i) => {
    if (transpositions[i] < 7) {
      dispatch(updateTransposition(i, transpositions[i] + 1));
    }
  };

  const transposeSectionDown = (i) => {

    if (transpositions[i] > -7) {
      dispatch(updateTransposition(i, transpositions[i] - 1));
    }
  };

  const changePatternUp = () => {
    if (currentPattern < 3) {
      dispatch(updateSelectedPattern(currentPattern + 1));
    }
  };

  const changePatternDown = () => {
    if (currentPattern > 0) {
      dispatch(updateSelectedPattern(currentPattern - 1));
    }
  };

  const onSelectKey = (v) => {
    if (typeof v === 'string') {
      v = parseInt(v, 10);
    }

    dispatch(changeKey(v));
  };

  const menu = (
    <EditorMenu
      swing={swing}
      changeSwingOnTone={changeSwingOnTone}
      tempo={tempo}
      changeTempoOnTone={changeTempoOnTone}
      toggleIsPlaying={toggleIsPlaying}
      isPlaying={isPlaying}
      sendPanicSignal={sendPanicSignal}
      onConfigOpen={onConfigOpen}
      onHelpOpen={onHelpOpen}
    />
  );

  const navbar = (
    <EditorNavbar
      tabs={tracks}
      selectedTab={selectedTab}
      selectTab={selectTab}
      setIsMute={setTabMute}
      setLabel={setTabLabel}
      removeTab={removeTab}
      isPlaying={isPlaying}
      canAddTab={numberOfTabs < MAX_TABS}
      addTab={addTab}
      menu={menu}
    />
  );

  return (
    <EditorTemplate
      color={currentTrack.color}
      navbar={navbar}
      main={
        <div style={{ width: '100%', height: '100%', display: 'flex' }}>
          <StepSequencer
            highlighted={
              //irshad
              currentTrack.playingMode === PLAYING_MODE.PATTERN
                ? Math.floor(lastPlayedCol / 16) === currentTrack.currentSection
                  ? lastPlayedCol % 16
                  : -1
                : lastPlayedCol % 16
            }
            onMove={onUpdating}
            matrix={currentMatrix}
            color={currentTrack.color}
            isPlaying={isPlaying}
            subDivisions={subDivisions}
            startUpdating={startUpdating}
            stopUpdating={stopUpdating}
          />
          <HelpModal
            isOpen={isHelpOpen}
            closeModal={() => setIsHelpOpen(false)}
            onRequestClose={() => setIsHelpOpen(false)}
          />
          <Modal
            isOpen={isConfigOpen}
            closeModal={() => setIsConfigOpen(false)}
            onRequestClose={() => setIsConfigOpen(false)}
          >
            <div
              style={{
                gridArea: 'left',
                display: 'flex',
                flexDirection: 'column',
              }}
            >
              <label> Beat scale: </label>
              {new Array(15).fill(0).map((a, i) => (
                <label style={{ marginTop: 2 }}>
                  {(i + 1).toString().padStart(2, '0')}:{' '}
                  <TextInput
                    pattern="\d{0,3}"
                    onChange={onChangeBeatScale(i)}
                    value={beatScale[i]}
                  />
                </label>
              ))}
            </div>
            <div
              style={{
                gridArea: 'right',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'flex-start',
              }}
            >
              <label> Key Note: </label>
              <Select
                options={keyOptions}
                selected={masterKey}
                onSelectChange={onSelectKey}
                inverse
                showEmpty={false}
              />
              <label> Scale Type: </label>
              <Select
                options={scaleOptions}
                selected={masterScaleType}
                onSelectChange={onChangeScaleType}
                inverse
                showEmpty={false}
              />
              MIDI CLOCK OUT:
              <Switch
        isActive={clockSwitchState}
        setIsActive={toggleClockSwitch} // Use the handler prop
        on="Off"
        off="On"
      />
              <div style={{ display: 'flex' }}>
                <Button inverse onClick={loadTracksFromFile}>
                  Load
                </Button>
                <Button inverse onClick={saveTracksToFile}>
                  Save
                </Button>
              </div>

            </div>
          </Modal>
        </div>
      }
      controls={
        <Controls
          color={currentTrack.color}
          octave={octave}
          setOctave={setOctave}
          isPattern={currentTrack.playingMode === PLAYING_MODE.PATTERN}
          setIsPattern={setIsPattern}
          channel={channel}
          setChannel={setChannel}
          setMode={setMode}
          mode={currentTrack.mode}
          rows={currentTrack.rows}
          setRows={setRows}
          inverse
          randomThreshold={currentTrack.randomThreshold}
          setRandomThreshold={onUpdateRandomThreshold}
        />
      }
      preview={
        <Preview
          onDrop={onMeasureDrop}
          transpose={transpositions.map((i) => i + 7)}
          isPasting={isPasting && sectionToCopy.toString()}
          clearSection={clearSectionMeasure}
          onCopyPaste={onSectionCopyPaste}
          onTransposeUp={transposeSectionUp}
          onTransposeDown={transposeSectionDown}
          pattern={currentTrack.patterns[currentPattern].map((section, i) =>
            i === currentTrack.currentSection ? currentMatrix : section.notes
          )}
          highlighted={
            currentTrack.playingMode === PLAYING_MODE.PATTERN
              ? lastPlayedCol
              : (lastPlayedCol % 16) + currentTrack.currentSection * 16
          }
          transposer={Math.floor(lastPlayedCol / 16)}
          isPlaying={isPlaying}
          color={currentTrack.color}
          currentPattern={currentPattern}
          currentSection={currentTrack.currentSection}
          onSectionClick={onSectionClick}
          patternUp={changePatternUp}
          patternDown={changePatternDown}
        />
      }
    />
  );
}

const EditorMenu = ({
  swing,
  changeSwingOnTone,
  tempo,
  changeTempoOnTone,
  toggleIsPlaying,
  isPlaying,
  sendPanicSignal,
  onConfigOpen,
  onHelpOpen,
}) => (
  <Menu>
  {/* swingwashere */}
    <Label> Tempo: </Label>
    <RangeInput
      value={tempo}
      onChange={changeTempoOnTone}
      min={10}
      max={360}
      step={1}
      inverse
    />
    <Button inverse onClick={toggleIsPlaying} style={{ marginLeft: '10px' }}>
      <FontAwesomeIcon icon={isPlaying ? faStop : faPlay} />
    </Button>
    <Button inverse onClick={sendPanicSignal} style={{ marginLeft: '10px' }}>
      <FontAwesomeIcon icon={faExclamation} />
    </Button>
    <Button inverse onClick={onConfigOpen} style={{ marginLeft: '10px' }}>
      <FontAwesomeIcon icon={faCog} />
    </Button>
    <Button inverse onClick={onHelpOpen} style={{ marginLeft: '10px' }}>
      <FontAwesomeIcon icon={faQuestion} />
    </Button>
  </Menu>
);
