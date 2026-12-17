// Redux keeps unchanged sections by reference. Send one ordered patch per
// edit and a complete snapshot when the track indices or song are replaced.
function changes(before, after, skip) {
  const patch = {};
  for (const key of Object.keys(after)) {
    if (key !== skip && before[key] !== after[key]) patch[key] = after[key];
  }
  return patch;
}

function editorUpdate(previous, editor) {
  if (!previous || previous.tracks.length !== editor.tracks.length) {
    return { editor };
  }
  const fields = changes(previous, editor, 'tracks');
  const tracks = [];
  editor.tracks.forEach((track, index) => {
    const old = previous.tracks[index];
    if (track === old) return;
    const sections = [];
    if (track.patterns !== old.patterns) {
      track.patterns.forEach((pattern, p) => {
        if (pattern === old.patterns[p]) return;
        pattern.forEach((section, s) => {
          if (section !== old.patterns[p][s]) sections.push({ p, s, section });
        });
      });
    }
    tracks.push({ index, fields: changes(old, track, 'patterns'), sections });
  });
  return { fields, tracks };
}

// Only mutate the main process's private copy, never Redux state.
function applyUpdate(editor, update) {
  if (update.editor) return update.editor;
  Object.assign(editor, update.fields);
  for (const { index, fields, sections } of update.tracks) {
    const track = editor.tracks[index];
    Object.assign(track, fields);
    for (const { p, s, section } of sections) track.patterns[p][s] = section;
  }
  return editor;
}

module.exports = { editorUpdate, applyUpdate };
