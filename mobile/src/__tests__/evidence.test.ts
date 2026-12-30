import { validateSelection } from '../services/evidence';

it('checks the full selection before starting any uploads', () => {
  expect(() => validateSelection(18, [undefined, 8 * 1024 * 1024])).not.toThrow();
  expect(() => validateSelection(19, [1, 2])).toThrow('20 files');
  expect(() => validateSelection(0, [1, 8 * 1024 * 1024 + 1])).toThrow('8 MB');
});
