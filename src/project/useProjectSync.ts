import { useEffect, useMemo } from 'react';
import type { AudioEngine } from '../engine';
import { openMelodyChannel } from '../mixer/routing';
import { useMelodySync, type PianoRollEngine } from '../pianoRoll/usePianoRollEngine';
import { useEngineSync, type SequencerEngine } from '../sequencer/useSequencerEngine';
import { buildSong } from './buildSong';
import type { ProjectState } from './projectState';

export type ProjectEngine = SequencerEngine & PianoRollEngine & Pick<AudioEngine, 'setSong' | 'setLoop' | 'setMixer' | 'setMelodyChannel'>;

/**
 * Push the project to the engine whenever it changes. It runs above the
 * views, so everything stays in sync whichever view is open.
 */
export function useProjectSync(engine: ProjectEngine, project: ProjectState): void {
  useEngineSync(engine, project.sequencer);
  useMelodySync(engine, project.pianoRoll);

  const { patterns, mixer } = project;
  // Before the song, which plugs its tracks into these channels.
  useEffect(() => engine.setMixer(mixer), [engine, mixer]);
  const melodyChannel = openMelodyChannel(project);
  useEffect(() => engine.setMelodyChannel(melodyChannel), [engine, melodyChannel]);
  const { tracks, clips, loop } = project.arrangement;
  // Not on every arrangement change: selecting or zooming doesn't alter the song.
  const { drumRoutes } = mixer;
  const song = useMemo(() => buildSong(patterns, { tracks, clips }, drumRoutes), [patterns, tracks, clips, drumRoutes]);
  useEffect(() => engine.setSong(song), [engine, song]);
  useEffect(
    () => engine.setLoop(loop.enabled ? { start: loop.start, end: loop.end } : null),
    [engine, loop],
  );
}
