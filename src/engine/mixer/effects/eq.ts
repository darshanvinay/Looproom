import type { Effect } from './effect';
import type { EffectSettings } from './effectConfig';
import { eqFilters } from './filters';
import { FilterStage } from './filterStage';

/** Low cut, low shelf, three bells, high shelf and high cut, one after the other. */
export class Eq implements Effect<'eq'> {
  readonly input: AudioNode;
  readonly output: AudioNode;
  private readonly stages: readonly FilterStage[];

  constructor(context: BaseAudioContext, settings: EffectSettings<'eq'>) {
    this.stages = eqFilters(settings).map((filter) => new FilterStage(context, filter));
    this.stages.forEach(({ node }, i) => {
      const next = this.stages[i + 1];
      if (next) node.connect(next.node);
    });
    this.input = this.stages[0]!.node;
    this.output = this.stages.at(-1)!.node;
  }

  update(settings: EffectSettings<'eq'>): void {
    eqFilters(settings).forEach((filter, i) => this.stages[i]!.update(filter));
  }

  dispose(): void {
    for (const { node } of this.stages) node.disconnect();
  }
}
