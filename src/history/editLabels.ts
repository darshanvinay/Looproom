import type { ArrangementAction } from '../arrangement/arrangementState';
import type { ChannelChange, MixerAction } from '../mixer/mixerState';
import type { PianoRollAction } from '../pianoRoll/pianoRollState';
import type { ProjectAction } from '../project/projectState';
import type { SequencerAction } from '../sequencer/sequencerState';

/** What the Edit menu calls each edit, after "Undo". Actions that only change the view have none. */

const ARRANGEMENT: Partial<Record<ArrangementAction['type'], string>> = {
  addClip: 'add clip',
  moveClips: 'move clips',
  addTrack: 'add track',
  removeTrack: 'remove track',
  resizeClips: 'resize clips',
  slipClips: 'slip clips',
  sliceClips: 'slice clips',
  setClipsMuted: 'mute clips',
  drawClip: 'draw clip',
  paintClips: 'paint clips',
  duplicateClips: 'duplicate clips',
  deleteClips: 'delete clips',
  pasteClips: 'paste clips',
  setTrackMuted: 'mute track',
  setTrackChannel: 'mixer routing',
  setLoopRange: 'loop range',
  setLoopEnabled: 'loop on or off',
};

const PIANO_ROLL: Partial<Record<PianoRollAction['type'], string>> = {
  addNote: 'draw note',
  moveNote: 'move note',
  resizeNote: 'resize note',
  setVelocity: 'velocity',
  deleteNote: 'delete note',
  moveNotes: 'move notes',
  resizeNotes: 'resize notes',
  setVelocities: 'velocity',
  deleteNotes: 'delete notes',
  pasteNotes: 'paste notes',
  shiftVelocities: 'velocity',
  setMuted: 'mute notes',
  sliceNotes: 'slice notes',
  paintNotes: 'paint notes',
  quantize: 'quantize',
  legato: 'connect notes',
  clear: 'clear notes',
  setBars: 'melody length',
  setInstrument: 'instrument',
};

const SEQUENCER: Record<SequencerAction['type'], string> = {
  toggleStep: 'drum step',
  clearPattern: 'clear steps',
  setBpm: 'tempo',
  setVolume: 'drum volume',
};

const CHANNEL: Record<keyof ChannelChange, string> = {
  name: 'rename channel',
  color: 'channel colour',
  volume: 'channel volume',
  pan: 'pan',
  muted: 'mute channel',
  soloed: 'solo channel',
};

const MIXER: Record<MixerAction['type'], string> = {
  setMasterVolume: 'master volume',
  setChannel: 'mixer channel',
  addChannel: 'add channel',
  removeChannel: 'delete channel',
  addSend: 'add send',
  removeSend: 'delete send',
  setSendAmount: 'send amount',
  addEffect: 'add effect',
  removeEffect: 'delete effect',
  moveEffect: 'move effect',
  setEffectEnabled: 'effect on or off',
  setEffect: 'effect settings',
};

/** What a channel edit changes: one thing at a time, in practice. */
const changedIn = (change: ChannelChange) => Object.keys(change)[0] as keyof ChannelChange | undefined;

export function labelOf(action: ProjectAction): string {
  switch (action.type) {
    case 'arrangement':
      return ARRANGEMENT[action.action.type] ?? 'edit';
    case 'pianoRoll':
      return PIANO_ROLL[action.action.type] ?? 'edit';
    case 'sequencer':
      return SEQUENCER[action.action.type];
    case 'mixer': {
      const changed = action.action.type === 'setChannel' ? changedIn(action.action.change) : undefined;
      return changed ? CHANNEL[changed] : MIXER[action.action.type];
    }
    case 'route':
      return 'mixer routing';
    case 'addPattern':
      return action.copy ? 'duplicate pattern' : 'new pattern';
    case 'addRecording':
      return 'add recording';
    case 'addCopiedPattern':
      return 'paste clips';
    case 'openPattern':
      return 'edit';
  }
}

/** Quick edits in a row with the same key are one step. Null for edits that always stand alone. */
export function mergeKeyOf(action: ProjectAction): string | null {
  if (action.type === 'sequencer') {
    if (action.action.type === 'setBpm') return 'tempo';
    if (action.action.type === 'setVolume') return `volume ${action.action.instrument}`;
  } else if (action.type === 'pianoRoll') {
    if (action.action.type === 'setVelocities') return `velocity ${action.action.ids.join()}`;
    if (action.action.type === 'setInstrument') return `instrument ${action.action.instrument.type} ${action.action.instrument.name}`;
  } else if (action.type === 'mixer') {
    const { action: edit } = action;
    if (edit.type === 'setMasterVolume') return 'master volume';
    if (edit.type === 'setSendAmount') return `send ${edit.channelId} ${edit.sendId}`;
    if (edit.type === 'setEffect') return `effect ${edit.id} ${Object.keys(edit.settings).join()}`;
    const changed = edit.type === 'setChannel' ? changedIn(edit.change) : undefined;
    if (edit.type === 'setChannel' && (changed === 'volume' || changed === 'pan')) return `${changed} ${edit.id}`;
  }
  return null;
}
