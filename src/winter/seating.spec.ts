import type { Model } from 'mongoose';
import type { UserRequest } from '../auth/user.guard';
import type { UserEntity } from '../db/schemas';
import { AGENDA } from './reveal-content';
import { seatingContent } from './seating';
import { WinterController } from './winter.controller';

describe('2026 seating access', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });
  it.each([
    [false, false, false],
    [true, false, true],
    [false, true, false],
    [true, true, true],
    [false, false, true],
    [false, true, true],
  ])(
    'admin=%s, published=%s, visible=%s',
    async (isAdmin, published, visible) => {
      jest
        .spyOn(Date, 'now')
        .mockReturnValue(
          Date.parse(
            visible && !isAdmin
              ? '2026-12-22T11:40:00+08:00'
              : '2026-12-21T11:59:00+08:00',
          ),
        );
      const plan = {
        _id: '2026',
        published,
        tables: [
          {
            number: 1,
            guests: [
              { userId: 'a', name: 'Test', company: 'EM' },
              { userId: 'b', name: 'Mate', company: 'AA' },
            ],
          },
          {
            number: 2,
            guests: [{ userId: 'c', name: 'Other', company: 'EM' }],
          },
        ],
      };
      const users = {
        findOne: () => ({ select: () => ({ lean: () => ({ isAdmin }) }) }),
        db: {
          collection: () => ({
            findOne: (filter: Partial<typeof plan>) =>
              filter._id === plan._id &&
              (filter.published === undefined || filter.published === published)
                ? plan
                : null,
          }),
        },
      };
      const controller = new WinterController(
        users as unknown as Model<UserEntity>,
      );
      const request = {
        portalUser: { sub: 'a' },
        headers: { 'x-dev-preview-reveal': '1' },
      } as unknown as UserRequest;
      const profile = await controller.profile(request);
      expect(profile.seatingVisible).toBe(visible);
      expect(profile.table).toBe(visible ? 1 : null);
      const result = await controller.reveal(request, 'table');
      expect(result.open).toBe(visible);
      if (!visible) expect(result).not.toHaveProperty('content');
      else
        expect(result).toHaveProperty('content', {
          number: 1,
          guests: [
            { name: 'Test', company: 'EM', me: true },
            { name: 'Mate', company: 'AA', me: false },
          ],
        });
      // all tables: the same rule as my table
      if (!visible) await expect(controller.seating(request)).rejects.toThrow();
      else
        expect(await controller.seating(request)).toEqual({
          tables: [
            {
              number: 1,
              guests: [
                { name: 'Test', company: 'EM', me: true },
                { name: 'Mate', company: 'AA', me: false },
              ],
            },
            {
              number: 2,
              guests: [{ name: 'Other', company: 'EM', me: false }],
            },
          ],
        });
      expect(seatingContent(plan, 'unassigned')).toEqual({
        number: null,
        guests: [],
      });
      expect(seatingContent(plan, 'c').number).toBe(2);
    },
  );
});

describe('agenda access', () => {
  // requestNow() reads new Date(), so fix the whole clock, not just Date.now
  beforeEach(() =>
    jest
      .useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] })
      .setSystemTime(Date.parse('2026-12-22T11:59:59+08:00')),
  );
  afterEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  it.each([
    [false, false, false, false],
    [true, false, false, true],
    [false, true, false, true],
    [true, true, false, true],
    [false, true, true, false],
    [true, true, true, true],
  ])(
    'admin=%s after opening=%s sample=%s sees it=%s',
    async (isAdmin, after, sample, open) => {
      if (sample) jest.replaceProperty(AGENDA, 'sample', true);
      if (after) jest.setSystemTime(Date.parse('2026-12-22T12:00:00+08:00'));
      const users = {
        findOne: () => ({ select: () => ({ lean: () => ({ isAdmin }) }) }),
      };
      const controller = new WinterController(
        users as unknown as Model<UserEntity>,
      );
      const request = {
        portalUser: { sub: 'a' },
        headers: { 'x-dev-preview-reveal': '1' },
      } as unknown as UserRequest;
      const result = await controller.reveal(request, 'agenda');
      expect(result.open).toBe(open);
      if (open) expect(result).toHaveProperty('content.sample', sample);
      else {
        expect(result).not.toHaveProperty('content');
        if (sample) expect(result.revealAt).toBeNull();
        else expect(result.revealAt).toBe('2026-12-22T12:00:00+08:00');
      }
    },
  );
});
