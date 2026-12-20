import type { Model } from 'mongoose';
import type { UserRequest } from '../auth/user.guard';
import type { UserEntity } from '../db/schemas';
import { seatingContent } from './seating';
import { WinterController } from './winter.controller';

describe('2026 seating access', () => {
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
      // all tables: admins only for now, even once published
      if (!isAdmin) await expect(controller.seating(request)).rejects.toThrow();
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
