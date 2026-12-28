import type { INestApplication } from '@nestjs/common';
import { getModelToken } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import type { Server } from 'node:http';
import request from 'supertest';
import { AuthService } from '../auth/auth.service';
import { UserEntity } from '../db/schemas';
import { OrganizerGuard } from '../games/organizer.guard';
import {
  birthdayCountdown,
  ordinalSuffix,
  refreshRecap,
  type RecapPerson,
} from './recap';
import { WinterController } from './winter.controller';

const users = [
  { id: 'admin', isAdmin: true },
  { id: 'admin-without-recap', isAdmin: true },
  { id: 'guest', isAdmin: false },
];
const recaps = [
  { _id: 'admin', html: '<p>admin</p>' },
  { _id: 'guest', html: '<p>guest</p>' },
];

describe('GET /winter/recap/me', () => {
  let app: INestApplication<Server>;

  beforeAll(async () => {
    const model = {
      findOne: ({ id }: { id: string }) => ({
        select: () => ({
          lean: () => Promise.resolve(users.find((u) => u.id === id) ?? null),
        }),
      }),
      db: {
        collection: () => ({
          findOne: ({ _id }: { _id: string }) =>
            Promise.resolve(recaps.find((r) => r._id === _id) ?? null),
          aggregate: () => ({ toArray: () => Promise.resolve([]) }),
        }),
      },
    };
    const module = await Test.createTestingModule({
      controllers: [WinterController],
      providers: [
        { provide: getModelToken(UserEntity.name), useValue: model },
        {
          // The token is the user id here; "bad" stands for an invalid one
          provide: AuthService,
          useValue: {
            verifyUser: (token: string) =>
              Promise.resolve(token === 'bad' ? null : { sub: token }),
          },
        },
      ],
    })
      .overrideGuard(OrganizerGuard)
      .useValue({ canActivate: () => false })
      .compile();
    app = module.createNestApplication();
    await app.init();
  });
  afterAll(() => app.close());

  const get = (token?: string, query = '') => {
    const req = request(app.getHttpServer()).get(`/winter/recap/me${query}`);
    return token ? req.set('Authorization', `Bearer ${token}`) : req;
  };

  it('returns the signed-in admin their own recap, uncached', async () => {
    const res = await get('admin', '?id=guest').expect(200);
    expect(res.body).toEqual({ html: '<p>admin</p>' });
    expect(res.headers['cache-control']).toBe('private, no-store');
  });

  it.each([undefined, 'bad'])('rejects token %s', (token) =>
    get(token).expect(401),
  );

  it.each(['guest', 'admin-without-recap', 'unknown'])(
    'answers 404 without content for %s',
    async (token) => {
      const res = await get(token).expect(404);
      expect(res.body).not.toHaveProperty('html');
    },
  );
});

describe('recap refresh', () => {
  const person = (id: string, zodiac = 'Матар'): RecapPerson => ({
    id,
    name: `Нэр${id}`,
    company: 'TPG',
    position: 'Инженер',
    hiredOn: '2025-10-29',
    birthday: '12-25',
    zodiac,
  });
  const people = ['1', '2', '3', '4', '5'].map((id) =>
    person(id, id === '5' ? 'Нум' : 'Матар'),
  );
  const slide = (lead: string, body: string) =>
    `<section class="v"><p class="lead">${lead}</p>${body}</section>`;
  const refresh = (html: string, today = '2026-12-28') =>
    refreshRecap(html, '1', people, today);

  it.each([
    [1, 'дэх'],
    [2, 'дахь'],
    [40, 'дэх'],
    [50, 'дахь'],
    [100, 'дахь'],
    [108, 'дахь'],
    [194, 'дэх'],
  ])('%s %s', (value, suffix) => expect(ordinalSuffix(value)).toBe(suffix));

  it.each([
    ['2026-12-19', 6, 2026, 'Баасан'],
    ['2026-12-25', 0, 2026, 'Баасан'],
    ['2026-12-28', 362, 2027, 'Бямба'],
  ])('counts to 25 Dec from %s', (today, left, year, weekday) => {
    const countdown = birthdayCountdown(12, 25, today);
    expect(countdown).toMatchObject({ left, year, weekday });
    expect(countdown.left + countdown.passed).toBe(365);
  });

  it('lists everyone behind "болон өөр", without the names already shown', () => {
    const html = refresh(
      slide(
        'Мэргэжлийн нөхдүүд · Инженер',
        '<ul><li><b>Нэр2</b><span>TPG</span></li><li class="more">болон өөр 3 хүн</li></ul>',
      ),
    );
    expect(html).toContain('Тантай ижил албан тушаалтай · Инженер');
    expect(html).toContain('<summary>болон өөр 3 хүн</summary>');
    expect(html.match(/Нэр\d/g)).toEqual(['Нэр2', 'Нэр3', 'Нэр4', 'Нэр5']);
  });

  it('keeps the plain text when the names do not add up', () => {
    const more = '<li class="more">болон өөр 9 хүн</li>';
    expect(refresh(slide('2025 онд нэгдсэн · TPG', more))).toContain(more);
  });

  it('lists who shares the zodiac, without the reader', () => {
    const text = '<p>Нэг ордтой 4 хүн хамт олонд байна.</p>';
    const html = refresh(slide('Таны орд', text));
    expect(html).toContain('Хамт олон дунд тантай ижил ордтой 3 хүн байна.');
    expect(html.match(/Нэр\d/g)).toEqual(['Нэр2', 'Нэр3', 'Нэр4']);
  });

  it('drops the birth number, lucky day and sibling slides and spells out the energy hours', () => {
    expect(refresh(slide('Таны төрсөн өдрийн тоо', '<b>7</b>'))).toBe('');
    expect(refresh(slide('Таны азын өдөр', '<ul></ul>'))).toBe('');
    expect(refresh(slide('Гэр бүлдээ та', '<b>Отгон</b>'))).toBe('');
    expect(
      refresh(slide('Төстэй', '<dt>Эрч хүч</dt><dd>18 цагаас</dd>')),
    ).toContain('<dt>Эрч хүчтэй цаг</dt><dd>18 цагаас хойш</dd>');
  });

  it('recounts the days at work and the distance for today', () => {
    const days =
      '<section class="v days" data-days="416"><p class="lead">Таныг нэгдсэнээс хойш</p><b class="n" data-to="416" data-fmt="en">416</b><svg class="art"></svg><p>≈ 59 долоо хоног · 14 сар.</p></section>';
    const html = refresh(days);
    expect(html).toContain('data-days="425"');
    expect(html).toContain('data-to="425" data-fmt="en">425<');
    expect(html).toContain('≈ 60 долоо хоног · 14 сар.');
    expect(
      refresh(slide('Учир', '<li>416 өдөр хамт ажилласан</li>')),
    ).toContain('<li>425 өдөр хамт ажилласан</li>');
  });

  it('rewords music and surroundings', () => {
    expect(
      refresh(
        slide(
          'Таны хамгийн их сонсдог хөгжмийн төрөл',
          '<p>Та мэдрэмж нь гүн, дотоод ертөнцөө хайрладаг хүн.</p>',
        ),
      ),
    ).toContain('<p>Та дууны үг бүрийг сэтгэлээрээ мэдэрдэг хүн.</p>');
    expect(
      refresh(slide('Төстэй', '<dt>Орчин</dt><dd>Ойр хүмүүстэй</dd>')),
    ).toContain('<dt>Дуртай орчин</dt><dd>Ойр дотны хүмүүсийн дунд</dd>');
  });

  it('opens the "who are you" question straight onto the answer', () => {
    const question = '<div class="q"><p>Та хэн бэ?</p></div>';
    const html = refresh(
      `<section class="v t-navy tease" data-t="navy">${question}<div class="in rev"><p class="lead">Таны баримтуудыг нэгтгэвэл</p></div></section>\n<section class="v t-gold" data-t="gold"><div class="in"><p class="lead">Та бол</p></div></section>`,
    );
    expect(html).toBe(
      `<section class="v t-gold tease" data-t="gold">${question}<div class="in rev"><p class="lead">Та бол</p></div></section>`,
    );
  });

  it('hides only the Ulaanbaatar home slide', () => {
    const home = (place: string) => slide('Таны нутаг', `<div>${place}</div>`);
    expect(refresh(home('Улаанбаатар'))).toBe('');
    expect(refresh(home('Орхон'))).toBe(home('Орхон'));
  });
});
