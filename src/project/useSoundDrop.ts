import { useCallback, useEffect, useRef, useState } from 'react';
import { newClipId, newTrackId } from '../arrangement/arrangementState';
import type { AudioEngine } from '../engine';
import { createInstrument, isSoundDrag, withSound, type Sound } from '../sounds/sound';
import { isFileDrag } from '../ui/pointer';
import type { ProjectDispatch } from '../history/useProjectHistory';
import { lengthInSteps, newPatternId, type ProjectAction, type ProjectState } from './projectState';

/** Where in the playlist a sound was dropped. */
export type SoundTarget =
  /** On a clip of this melody. */
  | { kind: 'melody'; patternId: string }
  /** On empty space. A null `trackId` is the space under the last track. */
  | { kind: 'space'; trackId: string | null; start: number };

export interface SoundDropStatus {
  text: string;
  failed: boolean;
}

interface Options {
  engine: Pick<AudioEngine, 'loadSample'>;
  project: ProjectState;
  dispatch: ProjectDispatch;
  onOpenPianoRoll: () => void;
}

/**
 * What dropping a sound on the playlist does:
 *
 * - on a melody's clip, that melody plays with the sound
 * - a sample on empty space becomes a recording there
 * - an instrument on empty space starts a new melody there
 *
 * Resolves once it's done; `status` says how it is going, since a long file
 * takes a few seconds to load.
 */
export function useSoundDrop({ engine, project, dispatch, onOpenPianoRoll }: Options) {
  const [status, setStatus] = useState<SoundDropStatus | null>(null);
  const latest = useRef(project);
  latest.current = project;

  // An error stays long enough to read.
  useEffect(() => {
    if (!status?.failed) return;
    const timer = setTimeout(() => setStatus(null), 8000);
    return () => clearTimeout(timer);
  }, [status]);

  const dropSound = async (target: SoundTarget, incoming: Sound | Promise<Sound | null>) => {
    setStatus({ text: 'Loading the sound…', failed: false });
    const sound = await incoming;
    if (!sound) {
      setStatus({ text: 'That could not be imported. Use a WAV or MP3 file.', failed: true });
      return;
    }
    let seconds = 0;
    if (sound.kind === 'sample') {
      setStatus({ text: `Loading "${sound.name}"…`, failed: false });
      try {
        seconds = await engine.loadSample(sound.url);
      } catch (error) {
        console.warn('Looproom: could not load a dropped sound', error);
        setStatus({ text: `"${sound.name}" can't be played. The file may be missing or damaged.`, failed: true });
        return;
      }
    }
    setStatus(null);

    // Read now, not before loading: the user may have changed something meanwhile.
    const { patterns, sequencer, pianoRoll } = latest.current;
    if (target.kind === 'melody') {
      const pattern = patterns.find((p) => p.id === target.patternId);
      if (pattern?.source !== 'melody') return;
      dispatch(
        [
          { type: 'openPattern', id: pattern.id },
          { type: 'pianoRoll', action: { type: 'setInstrument', instrument: withSound(pattern.instrument, sound) } },
        ],
        'instrument',
      );
      onOpenPianoRoll();
      return;
    }

    /** Undone together. */
    const edits: ProjectAction[] = [];
    let patternId: string;
    let length: number;
    if (sound.kind === 'sample') {
      const content = { sample: sound.url, seconds };
      // The same recording twice is one entry in the browser, like any pattern used twice.
      const existing = patterns.find((p) => p.source === 'audio' && p.content.sample === sound.url);
      patternId = existing?.id ?? newPatternId();
      length = lengthInSteps({ source: 'audio', content }, sequencer.bpm);
      if (!existing) edits.push({ type: 'addRecording', id: patternId, name: sound.name, content });
    } else {
      patternId = newPatternId();
      length = pianoRoll.clip.length;
      edits.push({ type: 'addPattern', id: patternId, source: 'melody', copy: false });
      edits.push({ type: 'pianoRoll', action: { type: 'setInstrument', instrument: withSound(createInstrument(patternId), sound) } });
      onOpenPianoRoll();
    }
    const trackId = target.trackId ?? newTrackId();
    if (target.trackId === null) edits.push({ type: 'arrangement', action: { type: 'addTrack', id: trackId } });
    const clip = { id: newClipId(), trackId, patternId, start: target.start, length };
    edits.push({ type: 'arrangement', action: { type: 'addClip', clip } });
    dispatch(edits, 'add sound');
  };

  return { dropSound, status };
}

/** True while a sound, or a file from outside the browser, is being dragged over the page. */
export function useSoundDragActive(): boolean {
  const [active, setActive] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const stop = useCallback(() => {
    clearTimeout(timer.current);
    setActive(false);
  }, []);
  useEffect(() => {
    // `dragover` repeats several times a second for as long as the drag is over the page. There is no
    // reliable event for a drag that leaves it, so the end is when they stop coming.
    const onDragOver = (e: DragEvent) => {
      if (!e.dataTransfer || !(isSoundDrag(e.dataTransfer) || isFileDrag(e))) return;
      setActive(true);
      clearTimeout(timer.current);
      timer.current = setTimeout(stop, 600);
    };
    // Capture: some drop targets stop there.
    window.addEventListener('dragover', onDragOver, true);
    window.addEventListener('drop', stop, true);
    window.addEventListener('dragend', stop, true);
    return () => {
      clearTimeout(timer.current);
      window.removeEventListener('dragover', onDragOver, true);
      window.removeEventListener('drop', stop, true);
      window.removeEventListener('dragend', stop, true);
    };
  }, [stop]);
  return active;
}
