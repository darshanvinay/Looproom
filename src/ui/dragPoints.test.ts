import { expect, it } from 'vitest';
import { pointsBetween } from './dragPoints';

it('leaves no gaps, and ends where the pointer is', () => {
  const points = pointsBetween({ step: 0, row: 0 }, { step: 4, row: 1 }, 2);
  expect(points).toHaveLength(8);
  expect(points[0]).toEqual({ step: 0.5, row: 0.125 });
  expect(points.at(-1)).toEqual({ step: 4, row: 1 });
  expect(pointsBetween({ step: 3, row: 2 }, { step: 3, row: 2 }, 2)).toEqual([{ step: 3, row: 2 }]);
});
