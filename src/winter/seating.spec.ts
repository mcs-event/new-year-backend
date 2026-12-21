import type { Model } from 'mongoose';
import type { UserRequest } from '../auth/user.guard';
import type { UserEntity } from '../db/schemas';
import { seatingContent } from './seating';
import { WinterController } from './winter.controller';

describe('2026 seating access', () => {
  // before the noon reveal unless a test moves the clock
  beforeEach(() =>
    jest
      .spyOn(Date, 'now')
      .mockReturnValue(Date.parse('2026-12-21T11:59:59+08:00')),
  );
  afterEach(() => jest.restoreAllMocks());

  it('opens the table for everyone at 12:00 on 21 Dec, unpublished or not', async () => {
    const plan = {
      _id: '2026',
      published: false,
      tables: [
        { number: 3, guests: [{ userId: 'a', name: 'Test', company: 'EM' }] },
      ],
    };
    const users = {
      findOne: () => ({ select: () => ({ lean: () => ({ isAdmin: false }) }) }),
      db: {
        collection: () => ({
          findOne: (filter: { published?: boolean }) =>
            filter.published === undefined ||
            filter.published === plan.published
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
      headers: {},
    } as unknown as UserRequest;
    expect((await controller.profile(request)).seatingVisible).toBe(false);
    // locked: counts down to the reveal time, no content
    expect(await controller.reveal(request, 'table')).toEqual({
      id: 'table',
      open: false,
      revealAt: '2026-12-21T12:00:00+08:00',
    });
    await expect(controller.seating(request)).rejects.toThrow();
    jest
      .spyOn(Date, 'now')
      .mockReturnValue(Date.parse('2026-12-21T12:00:00+08:00'));
    expect(await controller.profile(request)).toMatchObject({
      seatingVisible: true,
      table: 3,
    });
    expect((await controller.reveal(request, 'table')).open).toBe(true);
    // all tables open with it
    expect(await controller.seating(request)).toEqual({
      tables: [
        { number: 3, guests: [{ name: 'Test', company: 'EM', me: true }] },
      ],
    });
  });

  it.each([
    [false, false, false],
    [true, false, true],
    [false, true, true],
  ])(
    'admin=%s, published=%s, visible=%s',
    async (isAdmin, published, visible) => {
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
        expect(result.content).toEqual({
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

describe('agenda before its reveal', () => {
  // requestNow() reads new Date(), so fix the whole clock, not just Date.now
  beforeEach(() =>
    jest
      .useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] })
      .setSystemTime(Date.parse('2026-12-21T13:59:00+08:00')),
  );
  afterEach(() => jest.useRealTimers());

  it.each([
    [false, false],
    [true, true],
  ])('admin=%s sees it=%s', async (isAdmin, open) => {
    const users = {
      findOne: () => ({ select: () => ({ lean: () => ({ isAdmin }) }) }),
    };
    const controller = new WinterController(
      users as unknown as Model<UserEntity>,
    );
    const request = {
      portalUser: { sub: 'a' },
      headers: {},
    } as unknown as UserRequest;
    const result = await controller.reveal(request, 'agenda');
    expect(result.open).toBe(open);
    if (open) expect(result).toHaveProperty('content.sample', true);
    else expect(result).not.toHaveProperty('content');
  });
});
