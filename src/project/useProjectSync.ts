import { useEffect, useMemo } from 'react';
import type { AudioEngine } from '../engine';
import { useMelodySync, type PianoRollEngine } from '../pianoRoll/usePianoRollEngine';
import { useEngineSync, type SequencerEngine } from '../sequencer/useSequencerEngine';
import { buildSong } from './buildSong';
import type { ProjectState } from './projectState';

export type ProjectEngine = SequencerEngine & PianoRollEngine & Pick<AudioEngine, 'setSong' | 'setLoop'>;

/**
 * Push the project to the engine whenever it changes. It runs above the
 * views, so everything stays in sync whichever view is open.
 */
export function useProjectSync(engine: ProjectEngine, project: ProjectState): void {
  useEngineSync(engine, project.sequencer);
  useMelodySync(engine, project.pianoRoll);

  const { patterns } = project;
  const { tracks, clips, loop } = project.arrangement;
  // Not on every arrangement change: selecting or zooming doesn't alter the song.
  const song = useMemo(() => buildSong(patterns, { tracks, clips }), [patterns, tracks, clips]);
  useEffect(() => engine.setSong(song), [engine, song]);
  useEffect(
    () => engine.setLoop(loop.enabled ? { start: loop.start, end: loop.end } : null),
    [engine, loop],
  );
}
