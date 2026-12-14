<p align="center">
  <a href="http://nestjs.com/" target="blank"><img src="https://nestjs.com/img/logo-small.svg" width="120" alt="Nest Logo" /></a>
</p>

[circleci-image]: https://img.shields.io/circleci/build/github/nestjs/nest/master?token=abc123def456
[circleci-url]: https://circleci.com/gh/nestjs/nest

  <p align="center">A progressive <a href="http://nodejs.org" target="_blank">Node.js</a> framework for building efficient and scalable server-side applications.</p>
    <p align="center">
<a href="https://www.npmjs.com/~nestjscore" target="_blank"><img src="https://img.shields.io/npm/v/@nestjs/core.svg" alt="NPM Version" /></a>
<a href="https://www.npmjs.com/~nestjscore" target="_blank"><img src="https://img.shields.io/npm/l/@nestjs/core.svg" alt="Package License" /></a>
<a href="https://www.npmjs.com/~nestjscore" target="_blank"><img src="https://img.shields.io/npm/dm/@nestjs/common.svg" alt="NPM Downloads" /></a>
<a href="https://circleci.com/gh/nestjs/nest" target="_blank"><img src="https://img.shields.io/circleci/build/github/nestjs/nest/master" alt="CircleCI" /></a>
<a href="https://discord.gg/G7Qnnhy" target="_blank"><img src="https://img.shields.io/badge/discord-online-brightgreen.svg" alt="Discord"/></a>
<a href="https://opencollective.com/nest#backer" target="_blank"><img src="https://opencollective.com/nest/backers/badge.svg" alt="Backers on Open Collective" /></a>
<a href="https://opencollective.com/nest#sponsor" target="_blank"><img src="https://opencollective.com/nest/sponsors/badge.svg" alt="Sponsors on Open Collective" /></a>
  <a href="https://paypal.me/kamilmysliwiec" target="_blank"><img src="https://img.shields.io/badge/Donate-PayPal-ff3f59.svg" alt="Donate us"/></a>
    <a href="https://opencollective.com/nest#sponsor"  target="_blank"><img src="https://img.shields.io/badge/Support%20us-Open%20Collective-41B883.svg" alt="Support us"></a>
  <a href="https://twitter.com/nestframework" target="_blank"><img src="https://img.shields.io/twitter/follow/nestframework.svg?style=social&label=Follow" alt="Follow us on Twitter"></a>
</p>
  <!--[![Backers on Open Collective](https://opencollective.com/nest/backers/badge.svg)](https://opencollective.com/nest#backer)
  [![Sponsors on Open Collective](https://opencollective.com/nest/sponsors/badge.svg)](https://opencollective.com/nest#sponsor)-->

## Description

[Nest](https://github.com/nestjs/nest) framework TypeScript starter repository.

## Project setup

```bash
$ pnpm install
```

## Compile and run the project

```bash
# development
$ pnpm run start

# watch mode
$ pnpm run start:dev

# production mode
$ pnpm run start:prod
```

## Run tests

```bash
# unit tests
$ pnpm run test

# e2e tests
$ pnpm run test:e2e

# test coverage
$ pnpm run test:cov
```

## Deployment (Render)

Repo-д `render.yaml` blueprint байгаа тул Render дээр дараах байдлаар deploy хийнэ:

1. **Repo холбох.** Render нь GitHub / GitLab.com / Bitbucket-тэй шууд холбогдоно. Одоогийн remote (`gitlab.techpack.mn`) нь self-hosted тул кодыг GitHub (эсвэл GitLab.com) дээр mirror хийх шаардлагатай:

   ```bash
   git remote add render git@github.com:<org>/new-year-backend.git
   git push render main
   ```

2. **Render dashboard → New → Blueprint** сонгоод repo-гоо заана. `render.yaml`-ыг уншаад web service үүсгэнэ:
   - Build: `pnpm install --frozen-lockfile --prod=false && pnpm run build`
   - Start: `node dist/main`
   - Health check: `/api/health`

3. **Орчны хувьсагч.** `MONGODB_URI`-г dashboard дээр гараар оруулна (Atlas connection string). `JWT_SECRET`-ийг Render автоматаар үүсгэнэ (prod дээр байхгүй бол сервер асахгүй). Frontend deploy болсны дараа `CORS_ORIGINS`-ийг бодит domain-аар солино. Нэвтрэх боломжтой домэйныг `ALLOWED_EMAIL_DOMAINS`-д оруулна: `techpack.mn` — яг тэр домэйн, `.mn` — `.mn`-ээр төгссөн бүх имэйл.

4. **MongoDB Atlas Network Access.** Render-ийн outbound IP-үүдийг (эсвэл `0.0.0.0/0`) Atlas-ын IP allowlist-д нэмнэ, эс бөгөөс холболт timeout болно.

5. **Seed.** Тоглоомын контентыг локалоос ажиллуулна: `pnpm seed:content` (`.env`-д Atlas URI заасан байх).

API нь `https://<service>.onrender.com/api` хаягаар нээгдэнэ. Free plan дээр 15 минут идэвхгүй байвал унтарч, дараагийн хүсэлт дээр ~1 минут сэрдэгийг анхаарна уу.

## Нэвтрэлт (имэйл + нууц үг)

1. `POST /api/auth/check` `{ email }` → `{ next: "register" | "login" }`. Зөвхөн `ALLOWED_EMAIL_DOMAINS`-ийн имэйл (бусад нь `403`).
2. Шинэ хэрэглэгч (нууц үггүй): `POST /api/auth/register` `{ email, password }` — нууц үг (4–8 тэмдэгт) үүсгээд нэвтэрнэ. Хэрэглэгч байхгүй бол үүснэ. Нууц үг аль хэдийн байвал `409`.
3. Дараагийн удаа: `POST /api/auth/login` `{ email, password }`. 5 удаа дараалан буруу бол 5 минут түгжинэ (`429`).
4. Амжилттай бол `{ token, expiresAt, user }` (JWT, 7 хоног). Бусад хүсэлтэд `Authorization: Bearer <token>` header явуулна.

Нууц үгийг scrypt-ээр (`salt:hash`) `users.passwordHash`-д хадгална, бусад API-д хэзээ ч буцаахгүй (`select: false`).

## Resources

Check out a few resources that may come in handy when working with NestJS:

- Visit the [NestJS Documentation](https://docs.nestjs.com) to learn more about the framework.
- For questions and support, please visit our [Discord channel](https://discord.gg/G7Qnnhy).
- To dive deeper and get more hands-on experience, check out our official video [courses](https://courses.nestjs.com/).
- Deploy your application to AWS with the help of [NestJS Mau](https://mau.nestjs.com) in just a few clicks.
- Visualize your application graph and interact with the NestJS application in real-time using [NestJS Devtools](https://devtools.nestjs.com).
- Need help with your project (part-time to full-time)? Check out our official [enterprise support](https://enterprise.nestjs.com).
- To stay in the loop and get updates, follow us on [X](https://x.com/nestframework) and [LinkedIn](https://linkedin.com/company/nestjs).
- Looking for a job, or have a job to offer? Check out our official [Jobs board](https://jobs.nestjs.com).

## Support

Nest is an MIT-licensed open source project. It can grow thanks to the sponsors and support by the amazing backers. If you'd like to join them, please [read more here](https://docs.nestjs.com/support).

## Stay in touch

- Author - [Kamil Myśliwiec](https://twitter.com/kammysliwiec)
- Website - [https://nestjs.com](https://nestjs.com/)
- Twitter - [@nestframework](https://twitter.com/nestframework)

## License

Nest is [MIT licensed](https://github.com/nestjs/nest/blob/master/LICENSE).

### MCST roster and first sign-in

Run from the backend directory with Python 3 and `openpyxl` installed.

```sh
npm run import:mcst -- /path/to/roster.xlsx
npm run import:mcst -- /path/to/roster.xlsx --apply
```

The first command validates the MCST worksheet and prints counts. The second upserts
MCST profiles into `users`, matching by employee number or email.
Employees with no email still count in the three matching groups. Fill in their
confirmed addresses in the workbook and reimport to enable first sign-in.

Other companies use a flag: `--tpg`, `--tpi`, `--em`, `--eschool` or `--aa`.
`--aa` (Alti Artiors) has no emails in its sheet: the import makes them from the
first name in Latin letters (`nyamdavaa@artiors.mn`) and reads birthdays from the
register number, which itself is not stored.

To undo an `--eschool` or `--aa` import, with the users' attempts, logins and ornaments:

```sh
npm run remove:roster -- --aa            # preview counts
npm run remove:roster -- --aa --apply    # delete
```

Employees use the portal's email and password flow. On first sign-in they choose
a password. Existing accounts keep their passwords. The recap uses the signed-in
account's MCST profile and matches zodiac signs, birthdays,
and hire anniversaries. Birthday and hire anniversary matches use month and day.
