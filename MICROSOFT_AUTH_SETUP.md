# Microsoft-оор нэвтрэх тохиргоо (IT админд)

MCSTechNight апп-д ажилтнууд байгууллагын Microsoft 365 хаягаараа нэвтэрнэ. Энэ нь OpenID Connect,
Authorization Code Flow + PKCE урсгалаар ажиллана. Backend (NestJS) нь confidential client юм.
Апп нь зөвхөн `openid`, `profile`, `email` эрх хүснэ. Мэйл, файл зэрэг Microsoft Graph-ын эрх хүсэхгүй.

**Хэн нэвтэрч чадах вэ:** зөвхөн апп-ын ажилтны жагсаалтад (MongoDB `users`) байгаа, Microsoft-ын
**Object ID**-тай урьдчилан холбогдсон ажилтан нэвтэрнэ. Апп шинэ ажилтан үүсгэхгүй. Имэйлийн
таарцаар бүртгэлийг автоматаар холбохгүй. Админ эрхийг Microsoft-оос биш, зөвхөн апп-ын DB-ээс авна.

Callback URL:

| Орчин | Redirect URI |
|---|---|
| Local | `http://localhost:4000/api/auth/microsoft/callback` |
| Production (одоогийн backend) | `https://18-143-12-201.sslip.io/api/auth/microsoft/callback` |

Backend-ийн домэйн солигдвол production-ий мөрийг шинэ домэйнээр солино.
Global prefix нь `api`, порт нь `PORT` (default 4000).

---

## 1. Entra admin center нээх
https://entra.microsoft.com руу **Application Administrator** (эсвэл Global Administrator) эрхтэй
хаягаар нэвтэрнэ.

## 2. App Registration үүсгэх
**Identity → Applications → App registrations → New registration**
- Name: `MCSTechNight`

## 3. Single tenant сонгох
**Supported account types → Accounts in this organizational directory only (Single tenant)**.
Ажилтнууд олон tenant-д байгаа бол доорх «Олон tenant» хэсгийг уншина уу. "Any Entra ID tenant"
болон "personal Microsoft accounts" сонголтыг **бүү** сонгоорой. Апп ийм бүртгэлийг ямар ч
тохиолдолд хүлээж авахгүй.

## 4. Web платформ
**Redirect URI → Select a platform → Web**. SPA-г **бүү** сонгоорой: backend нь client secret-тэй
confidential client.

## 5. Development redirect URI
`http://localhost:4000/api/auth/microsoft/callback`

## 6. Production redirect URI
Бүртгэсний дараа **Authentication → Web → Add URI**:
`https://<BACKEND_DOMAIN>/api/auth/microsoft/callback`. Одоогийн backend-д энэ нь
`https://18-143-12-201.sslip.io/api/auth/microsoft/callback`.
- URI нь `.env`-ийн `MICROSOFT_REDIRECT_URI`-тай тэмдэгт бүрээрээ ижил байх ёстой: `https`, төгсгөлийн `/` зэрэг.
- **Implicit grant** (Access tokens / ID tokens)-ийн аль ч хайрцгийг **бүү** чагтлаарай.
- **Front-channel logout URL** шаардлагагүй.

## 7. Application (client) ID
**Overview → Application (client) ID** → `MICROSOFT_CLIENT_ID`

## 8. Directory (tenant) ID
**Overview → Directory (tenant) ID** → `MICROSOFT_TENANT_ID`. Энд `common` эсвэл
`organizations` биш, GUID бичнэ.

## 9. Client secret эсвэл certificate
**Certificates & secrets → Client secrets → New client secret**
- Description: `MCSTechNight backend`
- Expires: богино хугацаа (6–12 сар) сонгоно. Дуусах огноог хуанлидаа тэмдэглээрэй.

Certificate ашиглах бол backend-ийн кодонд `clientCertificate` тохиргоо нэмэх шаардлагатай.
Одоогийн код client secret ашигладаг.

## 10. Secret-ийн **Value**-г хуулах
Secret үүсгэсний дараа шууд **Value** баганыг хуулна (**Secret ID** биш). Value зөвхөн нэг удаа
харагдана. Хуулж амжаагүй бол шинээр үүсгэнэ.
→ `MICROSOFT_CLIENT_SECRET`. Хэзээ ч `NEXT_PUBLIC_...`, frontend, git, чат руу бүү хуулаарай.

## 11. Хамгийн бага эрх
**API permissions** хэсэгт зөвхөн **Microsoft Graph → Delegated → `openid`, `profile`, `email`**
байна. Анхнаасаа нэмэгддэг `User.Read`-ийг хасаж болно; апп Graph API дууддаггүй. `Mail.Read`,
`Files.Read` зэрэг эрх **бүү** нэмээрэй.

Хүсвэл **Token configuration → Add optional claim → ID → `acct`**-ийг нэмж болно. Тэгвэл апп
зочин (guest) бүртгэлийг илүү найдвартай таньж татгалзана.

## 12. Admin consent
Байгууллагын бодлогоор хэрэглэгч өөрөө зөвшөөрөл өгч болохгүй бол **API permissions → Grant admin
consent for <байгууллага>** дарна.

## 13. Ажилтнуудыг томилох (заавал биш, санал болгоно)
**Enterprise applications → MCSTechNight → Properties → Assignment required? = Yes**. Дараа нь
**Users and groups → Add user/group** хэсэгт оролцох ажилтнуудын групп нэмнэ. Ингэснээр
томилогдоогүй хүнийг Microsoft өөрөө нэвтрүүлэхгүй. Апп ажилтны жагсаалтаараа дахин шалгана.

## 14. Ажилтнуудын Object ID-г экспортолж холбох
1. **Identity → Users → All users → Download users**. Гарах CSV-д `id` (Object ID),
   `userPrincipalName`, `mail`, `userType` багана байна.
2. CSV-г backend-ийн хавтсанд аюулгүй газар хадгална. Git-д **бүү** commit хийгээрэй: хувийн мэдээлэлтэй.
3. Эхлээд **dry-run** ажиллуулж тайлан харна. DB өөрчлөгдөхгүй:
   ```bash
   pnpm map:microsoft ./users.csv
   ```
   Тайланд мөр бүрийн хувьд «холбох», «аль хэдийн холбогдсон», «алгасах» гэсэн шийдвэр шалтгаантайгаа гарна.
   Дараах мөрүүдийг алгасна:
   - Ажилтны жагсаалтад олдоогүй мөр (ажилтан үүсгэхгүй)
   - Guest бүртгэл
   - Давхардсан Object ID
   - Нэг ажилтанд олон мөр таарсан
   - Хоёр өөр ажилтанд таарсан хоёрдмол мөр
   - Өөр Object ID-тай аль хэдийн холбогдсон ажилтан (дарж бичихгүй)
4. Тайланг шалгасны дараа холбоно:
   ```bash
   pnpm map:microsoft ./users.csv --apply
   ```
   Дахин ажиллуулахад аюулгүй (idempotent). Зөвхөн `microsoftId`, `microsoftTenantId` талбарыг бичнэ.
   Нэр, оноо, ширээ, хэлтэс, админ эрх зэрэг бусад мэдээлэлд хүрэхгүй.
5. Ажилтны имэйл Entra-ийн `mail`/`userPrincipalName`-ээс өөр бол CSV-д `employeeEmail` багана
   нэмж, апп-ын жагсаалт дахь имэйлийг гараар бичнэ.

Скрипт `.env`-ийн `MONGODB_URI`, `MONGODB_DB`, `MICROSOFT_TENANT_ID`-г ашиглана.

## 15. Backend-ийн орчны хувьсагч
Production сервер дээр `~/app/backend.env` (эсвэл `.env`) файлд:
```env
MICROSOFT_AUTH_ENABLED=true
MICROSOFT_CLIENT_ID=<7-р алхам>
MICROSOFT_TENANT_ID=<8-р алхам>
MICROSOFT_CLIENT_SECRET=<10-р алхам>
MICROSOFT_REDIRECT_URI=https://<BACKEND_DOMAIN>/api/auth/microsoft/callback
BACKEND_URL=https://<BACKEND_DOMAIN>
FRONTEND_URL=https://<FRONTEND_DOMAIN>
TRUST_PROXY=1
```
- `MICROSOFT_AUTH_ENABLED=true` үед утга дутуу эсвэл буруу бол backend **асахгүй** бөгөөд алдааг log-д бичнэ (fail closed).
- `false` үед Microsoft товч идэвхгүй боловч админы нууц үгээр нэвтрэлт ажилласаар байна.
- `FRONTEND_URL` нь `CORS_ORIGINS`-д бас байх ёстой.
- Нууц үг сэргээх кодыг мэйлээр илгээхэд одоо байгаа `SMTP_*`, `MAIL_FROM` хувьсагч хэрэглэгдэнэ.

Frontend-д нэмэлт хувьсагч хэрэггүй: одоо байгаа `NEXT_PUBLIC_API_URL` хангалттай.

## 16. Шалгах
1. Backend-ийг дахин асаана. `GET /api/auth/providers` → `{"microsoft": true, ...}` гарах ёстой.
2. Frontend-ийн `/login` хуудсанд **Microsoft-оор нэвтрэх** товч дарна. Microsoft-оор нэвтэрсний дараа хот руу орох ёстой.
3. Сөрөг шалгалт:
   - Холбоогүй ажилтан → «Таны бүртгэл ажилтны жагсаалтад олдсонгүй…»
   - Өөр байгууллагын хаяг → «Энэ байгууллагын Microsoft хаяг биш…»
   - Хувийн outlook.com хаяг → «Хувийн Microsoft хаягаар нэвтрэх боломжгүй…»
   - Microsoft дээр «Cancel» дарах → «Нэвтрэлтийг цуцаллаа»

## 17. Нууц түлхүүрийг шинэчлэх (rotation)
Secret дуусахаас **2–4 долоо хоногийн өмнө**:
1. **Certificates & secrets**-д шинэ secret үүсгэнэ. Хуучин нь дуусах хүртэл хоёулаа хүчинтэй.
2. Сервер дээрх `MICROSOFT_CLIENT_SECRET`-ийг шинэ Value-гаар солиод backend-ийг дахин асаана.
3. Нэвтрэлт ажиллаж байгааг шалгаад хуучин secret-ийг устгана.

Secret задарсан гэж сэжиглэвэл шууд устгаж, шинийг тавина.

---

## Олон tenant (тусдаа Microsoft 365 байгууллага)
Компаниуд (TechPack, MCS Technologies, Power Intel г.м.) **нэг tenant**-д байвал нэмэлт тохиргоо хэрэггүй.

Тусдаа tenant-д байвал хамгийн аюулгүй арга нь **B2B guest**: бусад tenant-ийн ажилтнуудыг үндсэн
tenant-д guest-ээр урьж, апп-д томилно (13-р алхам). Гэхдээ одоогийн код guest бүртгэлийг
**татгалздаг**. Үүнийг идэвхжүүлэхийн тулд хөгжүүлэгч дараах өөрчлөлтийг хийх шаардлагатай:
- `src/auth/microsoft-claims.ts`-ийн `guest` шалгалтыг зөвшөөрөгдсөн гэрийн tenant-уудын жагсаалтаар солих
- Эсвэл app registration-ийг "Multitenant" болгож, `MICROSOFT_TENANT_ID`-г зөвшөөрөгдсөн tenant-уудын
  жагсаалт болгох (issuer-ийг tenant бүрээр шалгах). Хязгааргүй multi-tenant (`common`)-ийг
  **хэзээ ч** идэвхжүүлэхгүй.

Аль ч тохиолдолд ажилтныг `oid` + `tid` хослолоор урьдчилан холбоно.

## Аюулгүй байдлын тойм
- State (CSRF), nonce (replay), PKCE S256 ашиглана. Нэвтрэлтийн гүйлгээ 10 минут хүчинтэй, нэг
  удаа ашиглагдана. Түүнийг эхлүүлсэн browser-т HttpOnly cookie-оор холбоно.
- Нэвтрэлтийн дараа URL-д JWT, Microsoft-ын токен дамжуулахгүй. Frontend руу зөвхөн 60 секунд
  хүчинтэй, нэг удаагийн солих код `#fragment`-ээр очно. Fragment нь сервер рүү илгээгдэхгүй,
  log-д ч бичигдэхгүй.
- ID token-ий issuer, audience, хугацаа, tenant-ийг шалгана. Хувийн болон guest бүртгэлийг татгалзана.
- Microsoft-ын нууц үгээ мартсан ажилтан https://passwordreset.microsoftonline.com/ хаягаар сэргээнэ.
  Апп-ын «Нууц үгээ мартсан» (мэйлээр ирэх код) зөвхөн нууц үгтэй дотоод бүртгэлд зориулагдсан.
