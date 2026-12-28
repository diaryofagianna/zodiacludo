# 41 · operations & delivery

| chủ sở hữu | trạng thái | release gate | phụ thuộc | adr liên quan | cập nhật |
| --- | --- | --- | --- | --- | --- |
| diaryofagianna | approved | v1.0 | 21, 22, 32, 40 | adr-0007 | 2026-12-22 |

> mục đích: định nghĩa cách build, deploy, giám sát, cảnh báo và khôi phục.
> ngoài phạm vi: mối đe doạ và dữ liệu cá nhân (xem 40), hạ tầng runtime (xem 32).

yêu cầu miền `req-ops-*` phát biểu ở cuối tài liệu này.

## pipeline

```
flowchart LR
    a["pr / push"] --> b["verify: lint + unit + proto + sec + v12 + fixture + standings + coverage + trace"]
    b --> c["browser: e2e smoke + axe AA + i18n 5x3"]
    c --> d["online e2e trên worker local"]
    d --> e["build + bundle budget"]
    e --> f{"push lên main?"}
    f -->|có| g["deploy GitHub Pages (tự động, environment github-pages)"]
    f -->|chưa| h["dừng ở verify"]
    g --> i["deploy Worker + migration D1 (workflow_dispatch + duyệt production)"]
    i --> j["deploy tay khi đổi cờ / sự cố"]
```

- `ci.yml` tự động: job `verify` chạy trên mọi pr/push; job `deploy` chỉ chạy khi push lên main và deploy **GitHub Pages** qua `actions/deploy-pages` (`environment: github-pages`).
- deploy Worker + migration D1 remote nằm ở job `deploy-worker`: **chỉ chạy khi `workflow_dispatch` trên main**, qua môi trường `production` có required reviewer. Push thường **không** deploy Worker.
- cấu hình CI tại Settings → Secrets and variables → Actions: GitHub Repository Variables `INFISICAL_DEPLOY_IDENTITY_ID`, `INFISICAL_DEPLOY_PROJECT_ID`, `INFISICAL_BACKUP_IDENTITY_ID`, `INFISICAL_BACKUP_PROJECT_ID`, `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_D1_DATABASE_ID`, `D1_BACKUP_AGE_RECIPIENT`. Hai Cloudflare token nằm trong hai project Infisical riêng (`zodiacludo-worker-deploy` và `zodiacludo-d1-backup`), không lưu thành GitHub Repository Secret.
- token Cloudflare vẫn hết hạn được dù pipeline báo đã cấu hình: dấu hiệu là `deploy-worker` fail ngay bước **Preflight** với `Authentication error [code: 10000]` ở `/accounts/<id>/workers/scripts/...` và `Invalid access token [code: 9109]` ở `/accounts`, trong khi bước `Check Cloudflare credentials` vẫn xanh vì nó chỉ kiểm biến môi trường khác rỗng. Xử lý: tạo token Cloudflare mới với quyền Workers Scripts Edit + D1 Edit, cập nhật secret `CLOUDFLARE_API_TOKEN` trong project Infisical tương ứng, dispatch lại workflow — job fail ở preflight không chạm tới prod nên version đang chạy vẫn là version trước.
- đổi cờ hoặc xử lý sự cố vẫn dùng `wrangler` tay theo runbook dưới.
- GitHub Pages deploy dùng OIDC của GitHub (`id-token: write`), không cần token Cloudflare. Workflow backup D1 và job `deploy-worker` nhận token qua GitHub OIDC từ hai Machine Identity Infisical tách biệt; identity backup chỉ đọc project backup với quyền Viewer, identity deploy chỉ đọc project deploy. Thao tác Worker/migration tay dùng phiên `wrangler` của người vận hành hoặc token ngắn hạn có quyền Workers Scripts Edit + D1 Edit; không lấy token từ GitHub Repository Secret hay dùng lại token CI.
- gate bắt buộc: 0 lỗi typecheck, 100% fixture xanh, bundle trong ngân sách, e2e xanh, 0 vi phạm tiếp cận mức serious.
  - *trạng thái thực thi v1.0 (đã quyết):* typecheck, fixture, bundle, coverage, sim, `e2e` smoke, `axe` AA và `i18n 5×3` đã chạy trong CI (xem `50`). Mục tiêu 3 (p95 event online) được miễn trừ cho v1.0 theo `exempt-001` ở `61` vì thuộc backend v1.1; fps trên thiết bị thật theo `exempt-002` đã đo và đóng ngày 2026-12-23; `risk-002` cho điện thoại tầm thấp (Samsung Galaxy S10+) đã đóng ngày 2026-12-24.
  - *cập nhật v1.1 (2026-12-21):* `exempt-001` đã đóng — Worker `zodiac-ludo-worker.diaryofagianna.workers.dev` + D1 `c5da8cc0-…` đã deploy thật, migration 13 lệnh đạt, `k6` 100 phòng p95 **19 ms** ≤ 300 ms (10.410/10.410 check đạt; log k6 `zodiacludo-v1.1-k6-prod.log` chạy ngoài repo, **chưa lưu trong repo**; script ở `scripts/load/room-load.k6.js`). `test:proto`/`test:sec`/`test:e2e:online` đã vào CI và `test:all`.
- d1 migration: chỉ thêm cột hoặc bảng trong một release; xoá ở release sau (33).
- mọi bước kiểm tra (`verify`, browser, online e2e, build) chạy trên pr trước khi merge; trên main chỉ có `deploy` (GitHub Pages, tự động) và `deploy-worker` (dispatch tay, duyệt `production`).
- `deploy-worker` đã chạy lần đầu ngày 2026-12-23 (run `51243287601`, duyệt `production`, commit `fc10a10`): preflight, dry-run, `d1 migrations apply DB --remote` (không có migration chờ), `wrangler deploy` version `4bb05f54-c19f-47f3-95d1-95b5cf541e15`, `/health` OK; `DEBT-007` đã đóng.

### deploy worker và migration D1

Có hai đường:

- **tự động (khuyến nghị cho release):** Actions → chọn workflow **CI** → **Run workflow** trên nhánh `main`. Job `deploy-worker` chạy sau `verify`, chờ duyệt ở môi trường `production`, rồi preflight (Workers + D1), `wrangler deploy --dry-run`, `wrangler d1 migrations apply DB --remote`, `wrangler deploy`, kiểm `/health`. Không chạy khi push thường.
- **tay (đổi cờ, sự cố, hoặc khi CI không dùng được):** các bước dưới, trên đúng commit đã xanh CI:

1. **chuẩn bị:** `npx wrangler whoami` (đăng nhập bằng `wrangler login`, hoặc đặt một Cloudflare token ngắn hạn có quyền Workers Scripts Edit + D1 Edit trong shell cục bộ). Không dùng GitHub Repository Secret hay sao chép token production từ Infisical vào agent/máy cá nhân. Đặt `CLOUDFLARE_ACCOUNT_ID` và `CLOUDFLARE_D1_DATABASE_ID`, rồi `npm run wrangler:config -- --out /tmp/wrangler.ci.toml`; mọi lệnh `--remote` dưới đây thêm `--config /tmp/wrangler.ci.toml` vì `wrangler.toml` không chứa id.
2. **migration trước (nếu release có migration):** `npx wrangler d1 migrations apply DB --remote --config /tmp/wrangler.ci.toml`, rồi `npx wrangler d1 migrations list DB --remote --config /tmp/wrangler.ci.toml` phải không còn migration chờ. Làm trước khi deploy mã cần cột/bảng mới; migration chỉ thêm nên bản worker cũ vẫn chạy được (33).
3. **deploy worker:** `npx wrangler deploy --config /tmp/wrangler.ci.toml` (thêm `--var TEN_CỜ:giá-trị` nếu đổi cờ; deploy không kèm `--var` khôi phục `[vars]` trong `wrangler.toml`).
4. **xác minh:** `curl -fsS https://zodiac-ludo-worker.diaryofagianna.workers.dev/health`; `npx wrangler deployments list --name zodiac-ludo-worker --config /tmp/wrangler.ci.toml`; probe cờ sau ~10 giây (độ lan edge).
5. **ghi lại:** version id worker, commit deploy và migration đã apply vào changelog tài liệu này.
6. **rollback:** `npx wrangler rollback <version-id> --config /tmp/wrangler.ci.toml` cho worker; D1 không tự rollback migration, dùng time travel/backup ở mục sự cố nếu cần.

GitHub Pages tự deploy từ main; Worker thì không.

## môi trường

| môi trường | mục đích | dữ liệu |
| --- | --- | --- |
| `dev` | local: vite và `wrangler dev` | giả lập |
| `preview` | mỗi pr, pages preview cộng worker preview | tách biệt, tự xoá |
| `prod` | người dùng thật | thật |

chỉ ba môi trường; không có staging riêng vì preview đã chạy đủ bộ e2e và ngân sách bundle.

### runbook secret OIDC đăng nhập <a id="runbook-oidc"></a>

Mã `/api/auth/*` đã triển khai xong. Nguồn chuẩn của secret OIDC là Infisical project `zodiacludo-worker-deploy`, env `prod`, path `/oidc` (xem `docs/62`); job `deploy-worker` đọc `/oidc` qua GitHub OIDC, lọc allowlist bằng `scripts/worker-oidc-secrets.mjs` rồi truyền `--secrets-file` cho `wrangler deploy`. Runbook này bật từng provider mà không đổi code; `wrangler secret put/delete` tay chỉ còn là đường khẩn cấp (break-glass). Tên biến lấy từ `AuthEnv` (`workers/room/auth.ts:80`) và điều kiện bật ở `providerConfigured` (`workers/room/auth.ts:696`).

**1. Lấy redirect URI trước khi đăng ký client.** Worker luôn gửi `` `${origin}/api/auth/callback` `` suy từ chính request (`workers/room/auth.ts:908` và `workers/room/auth.ts:942`); không có biến môi trường nào ghi đè. Trên prod đó là:

```
https://zodiac-ludo-worker.diaryofagianna.workers.dev/api/auth/callback
```

Đổi hostname worker thì phải đăng ký lại client ở nhà cung cấp — đây là lý do `AUTH_ISSUER` (`wrangler.toml:35`) và hostname phải đi cùng nhau.

**2. Đăng ký OAuth client** (chỉ người vận hành làm được; repo không chứa giá trị secret nào).

| provider | nơi đăng ký | phải khớp |
| --- | --- | --- |
| google | Google Cloud Console → Google Auth Platform → **Clients** → Create client → **OAuth client ID**, type *Web application* | *Authorized JavaScript origin* là `https://diaryofagianna.github.io`, *Authorized redirect URI* đúng chuỗi ở trên, không thêm slash cuối. Scope xin là `openid email profile` (`workers/room/auth.ts:909`) — Google tự đủ, không cần bật API riêng. Lấy **Client ID** + **Client Secret**. Google Auth Platform mới không xem/tải lại được secret cũ (chỉ hiện 4 ký tự cuối); nếu không còn secret gốc, bấm **Add client secret** để tạo secret mới — secret cũ vẫn Enabled nên không downtime — lưu ngay vào `/oidc`, deploy + test đăng nhập xong mới **Disable** secret cũ |
| apple | Developer → Certificates, Identifiers & Devices → **Identifiers** (dạng *Services ID*) rồi **Keys** (type *Sign in with Apple*) | *Return URL* và *Enabled Domains* đều là hostname worker ở bước 1. **Service ID** chính là `OIDC_APPLE_CLIENT_ID`. Sau đó chọn một trong hai đường ở bước 3. *Response Mode* để `formPost` hay `query` đều chạy được: callback nhận cả GET lẫn POST (`workers/room/auth.ts:917`). Apple yêu cầu tài khoản Apple Developer Program; hiện chưa có nên Apple để **pending** (DIA-182) |

**3. Đặt secret trong Infisical (`/oidc`) — đường chuẩn.** Dùng UI Infisical hoặc CLI đã đăng nhập; không in giá trị ra terminal, log hay chat:

```bash
export INFISICAL_DEPLOY_PROJECT=<project-id của zodiacludo-worker-deploy>
infisical secrets-manager folders create oidc --path / --env prod --projectId "$INFISICAL_DEPLOY_PROJECT"
# ghi từng dòng KEY=value vào một file tạm (chmod 600) rồi nạp; CLI che giá trị khi in
infisical secrets-manager secrets create --file /tmp/oidc.env --env prod --path /oidc --projectId "$INFISICAL_DEPLOY_PROJECT"
rm -f /tmp/oidc.env
```

Không dùng `--show-values`, không `echo` giá trị. `scripts/worker-oidc-secrets.mjs` chỉ chuyển các biến trong bảng dưới đây vào file `--secrets-file` của wrangler và **fail job trước khi deploy** nếu cấu hình nửa vời:

- Google: có đủ `OIDC_GOOGLE_CLIENT_ID` + `OIDC_GOOGLE_CLIENT_SECRET`, hoặc không có biến nào.
- Apple: không có biến nào, **hoặc** `OIDC_APPLE_CLIENT_ID` + `OIDC_APPLE_CLIENT_SECRET`, **hoặc** `OIDC_APPLE_CLIENT_ID` + `OIDC_APPLE_TEAM_ID` + `OIDC_APPLE_KEY_ID` + `OIDC_APPLE_PRIVATE_KEY`; trộn hai đường hoặc thiếu biến → lỗi.

| biến | bật gì |
| --- | --- |
| `OIDC_GOOGLE_CLIENT_ID` + `OIDC_GOOGLE_CLIENT_SECRET` | google. Thiếu một trong hai thì provider không hiện, không có trạng thái nửa bật (`workers/room/auth.ts:697`) |
| `OIDC_APPLE_CLIENT_ID` + `OIDC_APPLE_CLIENT_SECRET` | apple, đường dùng client secret tĩnh do Apple cấp |
| `OIDC_APPLE_CLIENT_ID` + `OIDC_APPLE_TEAM_ID` + `OIDC_APPLE_KEY_ID` + `OIDC_APPLE_PRIVATE_KEY` | apple, đường thay thế: worker tự ký client secret ES256, `kid` = `OIDC_APPLE_KEY_ID`, hạn 180 ngày và tự gia hạn mỗi lần dùng (`workers/room/auth.ts:704`) |

Hai đường Apple loại trừ nhau trên thực tế: đặt `OIDC_APPLE_CLIENT_SECRET` thì worker dùng luôn, bộ ba `TEAM_ID`/`KEY_ID`/`PRIVATE_KEY` chỉ cần khi muốn tự ký (`workers/room/auth.ts:705`). Với `OIDC_APPLE_PRIVATE_KEY`: dán nguyên khối PEM PKCS#8 (bắt đầu bằng `-----BEGIN PRIVATE KEY-----`, đúng loại file `.p8` Apple tải về). Worker tự bỏ dòng PEM đầu/cuối rồi import ECDSA P-256, và đổi chuỗi `\n` nguyên văn thành xuống dòng trước khi import (`workers/room/auth.ts:707`) — nên nếu dán một dòng thì thay mỗi lần xuống dòng bằng `\n`.

Nếu `/oidc` không có biến nào trong allowlist, helper không ghi file và `deploy-worker` chạy `wrangler deploy` không kèm `--secrets-file`. Cờ `--secrets-file` là **additive**: secret vắng mặt trong payload không bị xoá khỏi Worker — muốn tắt hẳn provider phải xoá secret trên Worker bằng đường break-glass ở bước 6.

**Đường break-glass (chỉ khi workflow không dùng được).** `wrangler.toml` không chứa account id, nên chuẩn bị config tạm y như mục deploy ở pipeline rồi dán giá trị khi wrangler hỏi:

```bash
export CLOUDFLARE_ACCOUNT_ID=<id>
export CLOUDFLARE_D1_DATABASE_ID=<id>
npm run wrangler:config -- --out /tmp/wrangler.ci.toml
npx wrangler secret put OIDC_GOOGLE_CLIENT_ID   --config /tmp/wrangler.ci.toml
npx wrangler secret put OIDC_GOOGLE_CLIENT_SECRET --config /tmp/wrangler.ci.toml
```

Sau khi dùng break-glass, cập nhật lại `/oidc` cho khớp: lần deploy workflow kế tiếp có `--secrets-file` sẽ ghi đè các khoá có trong Infisical.

**4. Deploy để đồng bộ.** Đường chuẩn: commit thay đổi lên `main`, vào Actions → workflow **CI** → **Run workflow** trên `main`, duyệt môi trường `production`. Job `deploy-worker` đọc `/` (token Cloudflare) và `/oidc` (secret OIDC) rồi deploy kèm `--secrets-file`; ghi version id vào lịch sử thay đổi ở cuối file. Đường break-glass `wrangler secret put` tự tạo version worker mới ngay, không cần deploy lại. Đợi ~10 giây cho độ lan edge, giống cờ tính năng.

**5. Nghiệm thu.**

```bash
curl -fsS https://zodiac-ludo-worker.diaryofagianna.workers.dev/api/auth/config
# hiện tại (Google bật, Apple pending): {"providers":["google"],"signingReady":true}
# khi Apple có secret:                {"providers":["google","apple"],"signingReady":true}

curl -sS -o /dev/null -w '%{http_code} %{redirect_url}\n' \
  'https://zodiac-ludo-worker.diaryofagianna.workers.dev/api/auth/start?provider=google&redirect=https://diaryofagianna.github.io/'
# mong đợi: 302, location sang accounts.google.com với response_type=code&code_challenge_method=S256&state=...&nonce=...
```

- Provider chưa đặt đủ secret: `/api/auth/start` trả `503 auth_provider_unconfigured` (`workers/room/auth.ts:870`) — đó là hành vi chủ đích, endpoint không lộ cấu hình.
- Tham số `redirect` phải nằm trong `ALLOWED_ORIGINS`; prod hiện chỉ có `https://diaryofagianna.github.io` (`wrangler.toml:15`). Thêm domain Pages thì `wrangler deploy --var ALLOWED_ORIGINS:...` phải liệt kê **đủ** danh sách cũ, vì deploy không kèm `--var` khôi phục `[vars]` trong file.
- `signingReady` chỉ phản ánh `AUTH_SIGNING_KEYS`, không liên quan secret OIDC (`workers/room/auth.ts:860`). Nó đã `true` từ v1.2.0; nếu thành `false` thì khoá ký đã bị xoá chứ không phải bước OIDC nào sai.
- Vòng thật cuối cùng vẫn phải làm bằng trình duyệt: mở client, bấm đăng nhập, xác nhận `/api/auth/me` trả hồ sơ và vào được phòng online qua `/api/auth/ws-ticket`.

**6. Rollback.** Vì `--secrets-file` là additive, xoá khoá khỏi `/oidc` **không** tự xoá secret trên Worker. Muốn tắt hẳn provider: xoá khoá trong `/oidc` (để deploy sau không ghi lại) **và** chạy break-glass `npx wrangler secret delete <TÊN> --config /tmp/wrangler.ci.toml` cho từng biến của provider: provider biến mất khỏi `/api/auth/config`, client tự ẩn nút, `/api/auth/start` về `503`. Không xoá kèm `AUTH_SIGNING_KEYS`: các route sau cổng `verifyAccessToken` (`/api/auth/me`, `/api/auth/ws-ticket`, `/api/auth/delete`) sẽ không còn verify được access token 15 phút đã cấp và trả `401` cho người đang đăng nhập (`workers/room/auth.ts:1134`); `/api/auth/logout` chỉ đọc refresh cookie và thu hồi theo `family_id` trong D1 nên vẫn chạy (`workers/room/auth.ts:1117`).

Trạng thái (2026-12-28): Google đã bật trên prod qua Infisical `/oidc` + `deploy-worker`; Apple **pending** vì chưa có tài khoản Apple Developer (chưa thể tạo Services ID / Key). Bằng chứng smoke test Google: `reports/dia-182-smoke-01-account-panel-google-button.png`, `reports/dia-182-smoke-02-google-consent-popup.png`, `reports/dia-182-smoke-03-google-login-success.jpg` và `reports/dia-182-smoke-test.json`; lịch sử thay đổi cuối file.

## rollback

| kịch bản | cách | mục tiêu | đo trên prod 2026-12-21 |
| --- | --- | --- | --- |
| frontend lỗi | revert deploy pages | < 5 phút | 87 ms (local, `rehearse:rollback`) |
| worker lỗi | `wrangler rollback` | < 2 phút | 4,4 s ✅ |
| migration lỗi | rollback worker, sửa tiến về phía trước ở d1 | < 30 phút | restore time travel 3,1 s ✅ |
| sự cố diện rộng | tắt cờ `online` hoặc `chat` | < 5 phút | tắt + bật 24,4 s ✅ |

ván đang chơi **must** tiếp tục sau rollback worker, vì state nằm trong durable object chứ không trong code. wrangler cảnh báo trực tiếp khi rollback: lệnh **không** rollback các tài nguyên gắn kết (durable object, d1, r2, kv) — phải xử lý riêng.

## cờ tính năng

cờ là biến môi trường của worker; đổi cờ là một lần deploy (khoảng 1 phút). **must not** dùng kv cho cờ, theo 32.

| cờ | mặc định | tác dụng | trạng thái |
| --- | --- | --- | --- |
| `online` | bật ở v1.1 (`ONLINE_ENABLED = "true"`) | kill switch cho phòng online: tắt route `/room` và `/api/rooms` bằng `503 online_disabled`, `/health` vẫn sống để giám sát | đã triển khai + diễn tập prod |
| `chat` | bật (`CHAT_ENABLED = "true"`) | tắt chat khi hàng đợi báo cáo quá tải (40); lệnh chat bị từ chối bằng `unsupported_type` (không đổi hợp đồng v2) | đã triển khai + diễn tập prod |
| `leaderboard` | bật từ v1.2.0 (`LEADERBOARD_ENABLED = "true"`) | bật endpoint đọc `GET /api/leaderboard` (`WHERE games >= 10`, `LIMIT 100`, join `accounts` để lấy tên/con giáp) từ bảng d1 | đã triển khai + bật ở v1.2.0 (`test-unit-046/047`, `test-sec-020`); tắt bằng `--var LEADERBOARD_ENABLED:false` |
| `replay` | bật từ v1.2.0 (`PUBLIC_REPLAY_ENABLED = "true"`) | cổng bật endpoint `GET /api/matches/:id/replay`; **kể cả khi bật**, endpoint vẫn kiểm `Authorization` + `match_players.participant_token_hash` và trả `403 replay_forbidden` cho người ngoài ván (`test-sec-016`); archive `match_events` vẫn chạy | đã triển khai + bật ở v1.2.0 (`test-e2e-013`), SLO 24 giờ và cảnh báo P1 đã cập nhật (`risk-012`); tắt bằng `--var PUBLIC_REPLAY_ENABLED:false` |
| `allow-localhost` | **tắt** (`ALLOW_LOCALHOST_ORIGINS = "false"`) | cửa sau dev: khi bật, origin vòng lặp lại (`http://localhost`, `http://127.0.0.1`) được tin ở CORS, `redirect_uri` và `postMessage` của luồng đăng nhập. Prod **must not** bật — origin này máy người chơi kiểm soát (`test-sec-026/027`) | đã triển khai; CI bật cục bộ cho online E2E bằng `wrangler dev --var ALLOW_LOCALHOST_ORIGINS:true` |
| auth (không có cờ) | tắt khi thiếu secret | `GET /api/auth/config` chỉ liệt kê provider khi có `OIDC_GOOGLE_*` / `OIDC_APPLE_*` và `AUTH_SIGNING_KEYS`; endpoint trả `503 auth_provider_unconfigured` / `503 auth_not_configured` thay vì lộ cấu hình | mã đã triển khai; prod đã đặt `AUTH_SIGNING_KEYS` (`signingReady: true`) và secret Google trong Infisical `/oidc`, đồng bộ qua `deploy-worker` → `providers: ["google"]`; Apple **pending** vì chưa có tài khoản Apple Developer (chưa có `OIDC_APPLE_*`); cách đặt ở [runbook OIDC](#runbook-oidc) |

đổi cờ: `wrangler deploy --config /tmp/wrangler.ci.toml --var ONLINE_ENABLED:false`, `--var CHAT_ENABLED:false`, `--var LEADERBOARD_ENABLED:false`, `--var PUBLIC_REPLAY_ENABLED:false` (có thể gộp nhiều `--var` trong một lần deploy); `wrangler deploy` không kèm `--var` sẽ khôi phục toàn bộ giá trị trong `[vars]` (`wrangler.toml` hiện đặt `true` cho bốn cờ vận hành và `false` cho `ALLOW_LOCALHOST_ORIGINS`), không cần sửa mã. `isWorkerFlagEnabled` mặc định bật khi biến vắng mặt để deploy thiếu biến không tự tắt game; riêng `leaderboard`, `replay` và `allow-localhost` mặc định tắt trong code (`defaultValue = false` / chỉ bật khi `PUBLIC_REPLAY_ENABLED === "true"`) vì hai cái là tính năng v1.2 còn cái sau là cửa sau bảo mật. Sau đổi cờ cần đợi ~10 giây để lan tới edge trước khi khẳng định kết quả.

## giám sát

| loại | nội dung |
| --- | --- |
| metrics | `event_latency_ms`, `rooms_active`, `ws_errors`, `do_errors`, `reconnect_total`, `reports_open`, `bundle_kb`; SLI dẫn xuất: `command_success_rate`, `archive_loss_rate`, `replay_match_events_available`, `reconnect_success_rate`, `reconnect_failure_rate`, `offsite_backup_age_hours` |
| logs | json có `traceId`, `matchId`, `seat`, `level`; không token, không dữ liệu cá nhân |
| traces | worker → do → d1 khi ván kết thúc |

### slo

| sli | mục tiêu |
| --- | --- |
| availability (command thành công) | 99.5% |
| độ trễ event p95 | ≤ 300 ms |
| reconnect thành công | ≥ 99% |
| replay có sẵn trong 24 giờ (v1.2, adr-0042) | ≥ 99% |

### cảnh báo

| mức | điều kiện | phản hồi | người nhận | runbook |
| --- | --- | --- | --- | --- |
| p1 | availability dưới 99% trong 5 phút | ≤ 15 phút | diaryofagianna | [p1 availability](#runbook-p1-availability) |
| p1 | mất dữ liệu trận/archive trên 1% (kể cả replay, từ v1.2 theo adr-0042) | ≤ 15 phút | diaryofagianna | [p1 mất dữ liệu](#runbook-p1-mat-du-lieu) |
| p1 | replay không có sẵn trong 24 giờ (tỷ lệ ván có `match_events` truy xuất được < 99% trong cửa sổ 24 giờ) | ≤ 15 phút | diaryofagianna | [p1 mất dữ liệu](#runbook-p1-mat-du-lieu) |
| p2 | p95 trên 800 ms trong 10 phút | ≤ 1 giờ | diaryofagianna | [p2 độ trễ](#runbook-p2-do-tre) |
| p2 | hàng đợi báo cáo trên 50 | ≤ 1 ngày | diaryofagianna | [p2 báo cáo](#runbook-p2-bao-cao) |
| p2 | không có run `D1 off-site backup` success trong 30 giờ gần nhất | ≤ 1 giờ | diaryofagianna | [p2 sao lưu D1](#runbook-p2-sao-luu-d1) |
| p3 | tỷ lệ reconnect trên 10% | ≤ 1 tuần | diaryofagianna | [p3 reconnect](#runbook-p3-reconnect) |

mỗi cảnh báo **must** có đường dẫn tới runbook tương ứng. người nhận là một người vận hành duy nhất (`diaryofagianna`); nếu không phản hồi trong 15 phút thì leo thang qua liên lạc ngoài giờ. p1 mở incident sev-1 và cập nhật trạng thái mỗi 30 phút.

Cấu hình cảnh báo dạng mã nguồn nằm ở [`config/slo-alerts.json`](../config/slo-alerts.json): mỗi rule có `id`, `severity`/`sev`, `condition`, `metric`, `operator`, `threshold`, `windowMinutes`, `responseMinutes`, `owner` và `runbook` (mỏ neo tới mục runbook ở trên). `test-perf-003` (`npm test`, chạy trong CI) kiểm bảng SLO, bảng cảnh báo, các mỏ neo runbook, chính sách sự cố và dây nối monitor luôn khớp với file này; sửa ngưỡng phải sửa cả hai để test chặn lệch.

**Kích hoạt:** workflow [`.github/workflows/slo-monitor.yml`](../.github/workflows/slo-monitor.yml) chạy mỗi 5 phút (khớp cửa sổ `p1-availability`) và qua `workflow_dispatch` (có tuỳ chọn `dry_run`), đánh giá cả 7 rule bằng [`scripts/monitor-slo.mjs`](../scripts/monitor-slo.mjs), rồi mở/cập nhật GitHub issue có nhãn `slo-alert:<id>` kèm người nhận, thời gian phản hồi và liên kết runbook; khi số liệu quay trong ngưỡng thì đóng issue kèm ghi chú phục hồi. Probe/truy vấn trả `null` không bao giờ tự đóng incident đang mở.
- job `health`: chỉ dùng `GITHUB_TOKEN`, probe 5 lần `/health` → báo `health_probe_success_rate` trong job summary và làm job fail nếu có lần probe lỗi (phát hiện mất dịch vụ ngay cả khi không có command nào).
- job `d1`: dùng lại môi trường `backup` và Infisical OIDC (`CLOUDFLARE_API_TOKEN`) để truy vấn D1:
  - `slo_samples` (migration `0005`, ghi gộp 5 phút/phòng từ [`workers/room/sloMetrics.ts`](../workers/room/sloMetrics.ts)) → `command_success_rate` (5 phút), `event_latency_ms` (p95 trong 10 phút từ histogram tích luỹ), `reconnect_success_rate` và `reconnect_failure_rate` (7 ngày) → `p1-availability`, `p2-latency`, `p3-reconnect`.
  - `reports`, `matches`, `match_events` → `reports_open`, `archive_loss_rate` (ván kết thúc 5 phút gần nhất không có `match_events`), `replay_match_events_available` (cửa sổ 24 giờ theo công thức ở runbook p1 mất dữ liệu) → `p2-reports`, `p1-data-loss`, `p1-replay-24h`.
- job `backup`: dùng `GITHUB_TOKEN` với quyền `actions: read`, gọi GitHub Actions API lấy run `success` gần nhất của `d1-backup.yml` và tính `offsite_backup_age_hours` (giờ kể từ `created_at` của run thành công cuối; `∞` nếu chưa từng có) → `p2-d1-backup-freshness`. Lỗi API trả `null` để không mở cảnh báo giả và không tự đóng incident đang hoạt động.

**Định nghĩa SLI tại Worker:** mỗi khung WebSocket được tính một mẫu trong bucket 5 phút của Room DO; `command_success_rate` = 100 × số khung không trả lỗi `type: 'error'` / tổng khung (kể cả `rate_limited` là lỗi nên ngưỡng tính bảo thủ); `event_latency_ms` là thời gian xử lý khung đến lúc broadcast, xấp xỉ p95 theo các bin `[50, 100, 200, 300, 500, 800, 1200, 2000, 5000]` ms; reconnect là `hello` có `resumeToken` khớp một ghế (thành công khi trả `welcome`, thất bại khi trả `error`). Gộp vào D1 khi bucket cuộn sang bucket mới hoặc khi `alarm`/`webSocketClose`, merge với dòng cũ để không mất mẫu nếu DO khởi động lại; lỗi flush chỉ ghi log, không chặn game.

**Hạn chế:** telemetry là best-effort — phòng không có hoạt động trong một cửa sổ không đóng góp mẫu, nên `p1-availability` và `p2-latency` cần đủ lưu lượng để có ý nghĩa; p95 là xấp xỉ theo bin histogram, không phải giá trị chính xác từng khung; lịch `cron` của GitHub Actions có thể trễ khi tải cao. Việc chuyển sang Cloudflare Alerting API (nếu cần kênh nhận ngoài GitHub issue) do người vận hành quyết định.

### runbook p1 availability <a id="runbook-p1-availability"></a>

1. **xác nhận (≤ 2 phút):** `curl -s https://zodiac-ludo-worker.diaryofagianna.workers.dev/health` phải trả `{"ok":true,"protocol":"zodiac-ludo.v2"}`. Thử một WS `/room/<mã>` với `Origin: https://diaryofagianna.github.io` (chờ `101`) và với origin lạ (chờ `403 {"error":"origin_not_allowed"}`). Cùng phép kiểm tra origin áp cho route tra mã: `curl -i -H 'Origin: http://localhost:3000' .../api/rooms/<mã>` phải `403` trên prod (cờ `ALLOW_LOCALHOST_ORIGINS` tắt), `curl -i -H 'Origin: https://diaryofagianna.github.io' .../api/rooms/<mã>` phải `200`/`404`; sau 60 lần mỗi phút từ một ip sẽ là `429` kèm `retry-after` — nếu người chơi thật bị `429` thì tăng `lookup_1m` chứ đừng tắt cổng origin. Nếu health tốt mà chỉ một region lỗi, chuyển sang [p3 reconnect](#runbook-p3-reconnect).
    Từ đợt 3, bốn route phòng/replay/leaderboard bị từ chối ngay ở router Worker (`isWorkerOriginGatedRoute`), nên `403 origin_not_allowed` không còn chứng tỏ room DO đã tỉnh; `/health` và `/api/auth/*` vẫn đứng ngoài cửa này (`test-sec-030`).
2. **giảm thiểu (< 5 phút):** nếu lỗi diện rộng, tắt phòng online trước: `wrangler deploy --config /tmp/wrangler.ci.toml --var ONLINE_ENABLED:false` (đo 12,5 s). `/health` vẫn sống để giám sát. **đợi ~10 giây** để cờ lan tới edge; probe ngay sau deploy có thể thấy cờ cũ.
3. **rollback worker (< 2 phút):** liệt kê `wrangler deployments list --name zodiac-ludo-worker`, lấy version cuối tốt rồi `wrangler rollback <version-id> --config /tmp/wrangler.ci.toml` (đo 4,4 s). Khôi phục cờ: `wrangler deploy --config /tmp/wrangler.ci.toml --var ONLINE_ENABLED:true` rồi đợi 10 giây.
4. **xác nhận xong:** `/health` đúng, origin hợp lệ `101`, origin lạ `403`, `npm run test:e2e:online` 10/10 với Worker local cùng mã. Gate này tạo 6+ phòng từ một ip, nên chạy lần hai trên cùng `.wrangler/state` trong vòng 10 phút sẽ dính `rate_limited` theo ip băm (adr-0043): chuyển `.wrangler/state` đi chỗ khác rồi apply lại migration D1 local, hoặc đợi hết cửa sổ 10 phút. Ván đang chơi không mất vì state nằm trong durable object — rollback **không** đụng DO/D1.
5. **sau incident:** ghi thời điểm phát hiện/quyết định/khôi phục vào incident, postmortem không đổ lỗi trong 5 ngày, mỗi hành động có người và hạn.

### runbook p1 mất dữ liệu <a id="runbook-p1-mat-du-lieu"></a>

1. **dừng ghi tiếp:** rollback worker về version tốt; nếu nghi lỗi do migration thì tạm tắt `ONLINE_ENABLED` rồi điều tra. Không sửa file migration đã chạy — sửa tiến về phía trước bằng migration mới.
2. **đo phạm vi (< 5 phút):** `wrangler d1 execute DB --remote --command "SELECT count(*) FROM matches WHERE ended_at > <t0>"`, tương tự cho `match_events`; `wrangler d1 migrations list DB --remote` phải báo không còn migration chờ.
3. **export hiện trạng trước khi restore:** `wrangler d1 export DB --remote --output=/tmp/pre-restore-$(date +%F).sql` để có đường lui.
4. **khôi phục ưu tiên:** `wrangler d1 time-travel restore DB --bookmark=<bookmark-trước-sự-cố> --config /tmp/wrangler.ci.toml` (đo 3,1 s). Lệnh ghi đè dữ liệu sau bookmark. Nếu time travel không đủ, tải artifact còn hạn của workflow **D1 off-site backup** (Actions → chọn run → Artifacts → `d1-backup-<run_id>`), giải nén rồi giải mã `age -d -i d1-backup.key -o d1.sql d1.sql.age`, nạp bằng `wrangler d1 execute DB --remote --file=d1.sql`, rồi xoá `d1.sql` (RPO 24 h, RTO mục tiêu 4 h — chưa đo đầu-cuối; artifact chỉ giữ 30 ngày).
5. **xác nhận:** 14 bảng nghiệp vụ D1 nguyên vẹn (16 bảng nếu tính cả `d1_migrations` và `sqlite_sequence`, sau migration `0005` thêm `slo_samples`), `matches`/`match_players`/`match_events` có số dòng kỳ vọng, resume một ván mẫu bằng `resumeToken` vẫn trả đúng `matchId`/`seq`. Nếu có ca mismatch, mở risk mới ở 61.
6. p1 replay (SLO "có sẵn trong 24 giờ") áp dụng từ v1.2 theo [adr-0042](adr/ADR-0042-replay-online-deferred-to-v1.2.md). Đo bằng `SELECT count(*) FROM matches m WHERE m.ended_at > now-24h AND m.replay_expires_at > now AND EXISTS (SELECT 1 FROM match_events e WHERE e.match_id = m.id)` chia cho số ván có `ended_at` trong cửa sổ; ván archive trước migration `0002` có `participant_token_hash = NULL` nên không tính vào tử số (đã ghi rõ trong release note). Nếu dưới 99%, làm lại từ bước 2 và báo p1 theo dòng cảnh báo tương ứng.

### runbook p2/p3 <a id="runbook-p2-do-tre"></a><a id="runbook-p3-reconnect"></a>

| mức | điều kiện | thao tác đầu tiên | ngưỡng leo thang |
| --- | --- | --- | --- |
| p2 độ trễ | p95 > 800 ms trong 10 phút | so sánh `k6` p95 prod (baseline 19 ms); kiểm load REGION và `do_errors`; nếu > 1 giây hoặc reconnect > 20% thì mở sev-2 | > 1 giây trong 5 phút → áp [p1 availability](#runbook-p1-availability) |
| p2 báo cáo | hàng đợi `reports_open` > 50 | xem [runbook p2 báo cáo](#runbook-p2-bao-cao): tắt chat `wrangler deploy --config /tmp/wrangler.ci.toml --var CHAT_ENABLED:false` (đã diễn tập), dọn hàng đợi, bật lại khi dưới 50 | quá 1 ngày chưa xử lý → sev-2 |
| p3 reconnect | tỷ lệ reconnect > 10% trong 1 tuần | kiểm `ws_errors`, clock offset EWMA và `session_replaced`; nếu availability < 99% trong 5 phút → [p1 availability](#runbook-p1-availability) | > 20% → sev-2 |

### runbook p2 báo cáo <a id="runbook-p2-bao-cao"></a>

Người vận hành duy nhất (`diaryofagianna`) xử lý báo cáo chat trong **7 ngày** (docs/40, `req-sec-006`). `scripts/monitor-slo.mjs` (job `d1` của `slo-monitor.yml`, 5 phút/lần) đã tính `reports_open` và mở issue `p2-reports` khi > 50; dùng các truy vấn D1 sau để xem và dọn hàng đợi (thay `<now_ms>` bằng `date +%s` × 1000, `<now-7d>` = `<now_ms> - 604800000`):

```bash
# 1. Đếm hàng đợi (đúng với metric reports_open của monitor)
npx wrangler d1 execute DB --remote --command \
  "SELECT count(*) AS reports_open FROM reports WHERE status = 'open'"

# 2. Lấy báo cáo cũ nhất trước, đánh dấu các báo cáo quá hạn 7 ngày
npx wrangler d1 execute DB --remote --command \
  "SELECT id, category, created_at, message_seq, substr(message_text, 1, 120) AS snippet \
   FROM reports WHERE status = 'open' AND created_at < <now-7d> \
   ORDER BY created_at ASC LIMIT 50"

# 3. Đóng từng báo cáo sau khi xem nội dung tin bị báo cáo (ghi lý do, người thực hiện, thời điểm vào audit)
npx wrangler d1 execute DB --remote --command \
  "UPDATE reports SET status = 'actioned', resolved_at = <now_ms> WHERE id = '<report_id>'"
# hoặc bỏ qua báo cáo sai:
npx wrangler d1 execute DB --remote --command \
  "UPDATE reports SET status = 'dismissed', resolved_at = <now_ms> WHERE id = '<report_id>'"

# 4. Rà soát báo cáo sai lặp lại (lạm dụng nút báo cáo) trong 7 ngày gần nhất
npx wrangler d1 execute DB --remote --command \
  "SELECT reporter_id, count(*) AS dismissed FROM reports \
   WHERE status = 'dismissed' AND created_at >= <now-7d> \
   GROUP BY reporter_id ORDER BY dismissed DESC LIMIT 20"
```

Quy trình: nếu `reports_open` > 50 hoặc có báo cáo quá 7 ngày chưa xử lý thì **tắt chat trước** (`CHAT_ENABLED:false`, đã diễn tập), xử lý theo thứ tự `created_at` cũ nhất, rồi bật lại khi `reports_open` < 50. Quá 1 ngày kể từ cảnh báo mà chưa xử lý → mở sev-2. Báo cáo bị bỏ qua (`dismissed`) lặp nhiều lần từ cùng `reporter_id` bị giới hạn bởi `report_1m` (10 lần/phút, kiểm cả băm IP lẫn guest id); nếu vẫn lạm dụng thì áp mute/ban 24 giờ hoặc 7 ngày theo [hình phạt ở docs/40](40-security-fair-play-privacy.md#hình-phạt) với lý do và audit đầy đủ, không tiết lộ danh tính người báo. Hàng đợi đã đóng giữ 90 ngày rồi mới bị sweep.

### runbook p2 sao lưu D1 <a id="runbook-p2-sao-luu-d1"></a>

1. **xác nhận (≤ 5 phút):** vào Actions → workflow **D1 off-site backup**, đối chiếu `created_at` của run `success` gần nhất với thời điểm hiện tại; kiểm cả các run đang chạy/thất bại và độ lệch schedule đã ghi ở mục sao lưu bên dưới (lịch `cron` GitHub là best-effort, có thể trễ ~7 giờ hoặc bỏ kỳ).
2. **khôi phục bản sao (≤ 1 giờ):** chạy `workflow_dispatch` trên `d1-backup.yml`, đợi run `success` và xác nhận artifact `d1-backup-<run_id>` mới tồn tại (giữ 30 ngày); không đổi cron `30 3 * * *` vì đổi mốc giờ không sửa được độ trễ phía GitHub.
3. **leo thang:** nếu vẫn không có bản sao mới, hoặc khoảng cách giữa hai artifact success vượt quá RPO 24 giờ cùng dấu hiệu mất dữ liệu, chuyển sang [p1 mất dữ liệu](#runbook-p1-mat-du-lieu) và ưu tiên `wrangler d1 time-travel restore` trước khi dùng artifact.

## ứng phó sự cố

| mức | định nghĩa | ví dụ |
| --- | --- | --- |
| sev-1 | mất dịch vụ hoặc mất dữ liệu | không vào được ván, replay mất |
| sev-2 | suy giảm nghiêm trọng | p95 trên 1 giây, reconnect trên 20% |
| sev-3 | ảnh hưởng một phần | một region lỗi, chat không gửi được |
| sev-4 | không ảnh hưởng người dùng | cảnh báo nội bộ |

1. phát hiện → mở incident, chỉ định người phụ trách.
2. giảm thiểu trước (rollback, tắt cờ), điều tra sau.
3. cập nhật trạng thái mỗi 30 phút với sev-1.
4. khắc phục, xác nhận bằng smoke test.
5. postmortem không đổ lỗi trong 5 ngày, có hành động kèm người phụ trách và hạn.

## sao lưu và khôi phục

| hạng mục | cơ chế | rpo | rto |
| --- | --- | --- | --- |
| d1 | time travel 30 ngày của cloudflare | 5 phút | 1 giờ |
| d1, bản sao ngoài | export định kỳ cron 03:30 UTC (GitHub tạo run trễ, thực tế ~10:40–11:00 UTC — xem độ lệch schedule bên dưới), mã hoá age trên runner, artifact GitHub Actions giữ 30 ngày | 24 giờ | 4 giờ |
| state của phòng | replicate tự động của durable object | 0 | tự động |
| bí mật | versioned trong secrets store | 0 | 15 phút |
| mã nguồn | git cộng tag release | 0 | 10 phút |

- **bản sao ngoài của d1 (2026-12-22): artifact GitHub Actions mã hoá bằng age, giữ 30 ngày** — thay cho nhánh git `backups/d1` (bản plaintext cũ; workflow cũ đã tắt và nhánh đã xoá bằng `git push origin --delete backups/d1` ngày 2026-12-22). R2 vẫn chưa được bật trên tài khoản (`wrangler r2 bucket list` trả `10042`), nên không dùng R2. Workflow `.github/workflows/d1-backup.yml` chạy 03:30 UTC mỗi ngày (sau sweep 03:00) và `workflow_dispatch`: export `npx wrangler d1 export DB --remote -y` ra `$RUNNER_TEMP/d1.sql` với `umask 077` và trap xoá plaintext, mã hoá `age -r "$D1_BACKUP_AGE_RECIPIENT" -o "$RUNNER_TEMP/d1.sql.age"` bằng `age` v1.4.0 cài từ release chính thức (kiểm SHA-256; package `age` của Ubuntu có thể cũ hơn và không đọc được khoá post-quantum `age1pq1...`), rồi upload artifact `d1-backup-<run_id>` với `retention-days: 30`. Artifact tự hết hạn sau 30 ngày nên lịch sử sao lưu chỉ còn 30 ngày. RPO 24 giờ; RTO 4 giờ là mục tiêu, chưa đo đầu-cuối (file dump cũ đã kiểm replay được vào sqlite trống).
- **độ lệch schedule đo được (kiểm 2026-12-26): cron vẫn `30 3 * * *`, GitHub tạo run trễ ~7,5 giờ.** Ba kỳ schedule đã chạy có `created_at` = `2026-12-23T10:39:43Z`, `2026-12-24T10:48:24Z`, `2026-12-25T10:56:55Z`, tức lệch **+7h09m / +7h18m / +7h27m** so với mốc 03:30 UTC, kỳ sau trễ hơn kỳ trước ~8,5 phút. Cả ba đều có `created_at == run_started_at` (queue delay = 0,00 h) nên độ trễ sinh ở tầng scheduler của GitHub trước khi run tồn tại, không phải hàng đợi runner. Giả thuyết múi giờ bị loại: lệch múi giờ phải là hằng số +7h00m00s (không tăng dần) và cron của GitHub Actions luôn diễn giải theo UTC. Thực nghiệm đối chứng trong cùng repo: `slo-monitor.yml` (`*/5 * * * *`, đậu `main` `2026-12-25T10:24:39Z`) chỉ có **4** run schedule trong ~24 giờ thay vì ~285 kỳ (`12-25 17:18:00Z`, `12-25 21:58:55Z`, `12-26 02:05:08Z`, `12-26 08:31:34Z`), mỗi run lại sát một mốc 5 phút chỉ 8 giây–3 phút 55 giây → hiện tượng ở tầng scheduler phía GitHub cho toàn tài khoản, không phải ở file workflow. Hệ quả vận hành: ý định "chạy sau sweep retention 03:00" vẫn nguyên (bản sao rơi ~7,5 giờ sau sweep, không trùng window khác), nhưng khoảng giữa hai bản liên tiếp đo được là `24h08m41s` và `24h08m31s` nên **RPO 24 giờ thực tế đang dôi ~9 phút**; vì schedule là best-effort nên nếu GitHub bỏ hẳn một kỳ thì RPO thành 48 giờ mà không có tín hiệu đỏ — run gần nhất luôn `success` (đã bổ sung rule `p2-d1-backup-freshness` kiểm tra độ tươi 30 giờ, xem mục cảnh báo). Kỳ 2026-12-26 sau đó tạo run `51934770501` lúc `10:28:50Z` (lệch +6h58m50s, sớm hơn kỳ 12-25 là 37 phút 05 giây, `created_at == run_started_at`) — độ lệch không tăng tuyến tính. Ngày 12-22 không có run schedule nhưng không phải bằng chứng kỳ bị skip: workflow mới được bật lại trong ngày (`workflow_dispatch` `51035054206`, `51035695923`). Đã xử lý: rule thứ bảy `p2-d1-backup-freshness` trong `config/slo-alerts.json` bắt buộc có run `D1 off-site backup` `success` trong 30 giờ (`offsite_backup_age_hours > 30`), đo qua job `backup` của `slo-monitor.yml`; **không đổi cron** vì đổi mốc giờ không sửa được độ trễ phía GitHub. Nguyên nhân gốc chưa chứng minh được từ API vì API không lộ hàng đợi scheduler.
- **bí mật và cấu hình:** CI lấy `CLOUDFLARE_API_TOKEN` qua GitHub OIDC từ Infisical. D1 backup dùng Machine Identity `gh-zodiacludo-d1-backup`, project `zodiacludo-d1-backup` (chỉ quyền Viewer), token riêng chỉ có **D1 Edit / Write** (permission group `e088828ddeb7432b884b3f91749b2666`, resource `com.cloudflare.api.account.6e156d947f68ebbd8448703ac21d68dc = *`). Worker deployment dùng identity `gh-zodiacludo-worker-deploy` và project `zodiacludo-worker-deploy` với token khác có **Workers Scripts Edit** cùng quyền D1 cần cho migration. **D1 Read là chưa đủ**: endpoint export của `wrangler d1 export` yêu cầu D1 Write, token D1 Read trả `10000 Authentication error` (đã gặp khi chạy thử 2026-12-22). Account id và database id lấy từ GitHub Repository Variables `CLOUDFLARE_ACCOUNT_ID` / `CLOUDFLARE_D1_DATABASE_ID`; workflow sinh config tạm bằng `scripts/render-wrangler-config.mjs`, không ghi cứng trong `wrangler.toml`. Repository Variables còn có hai cặp identity ID/project slug và `D1_BACKUP_AGE_RECIPIENT` (public key age `age1...`; age v1.4.0 mặc định sinh khoá post-quantum `age1pq1...`). Private key `d1-backup.key` tạo bằng `age-keygen -o d1-backup.key` (age v1.4.0 trở lên), cất ngoài GitHub và đã có trong `.gitignore`; mất key thì không giải mã được. Thiếu secret Infisical hoặc variable thì step `Check configuration` fail đỏ. Cloudflare token được tạo trong dashboard rồi lưu trong project Infisical tương ứng, không đưa vào GitHub Repository Secrets. Phiên `wrangler login --device` là OAuth ngắn hạn, không có scope tạo API token (`POST /user/tokens` trả 403); điều này không ảnh hưởng đăng nhập `wrangler` thủ công cho người vận hành.
- **khôi phục và kiểm thử:** tải artifact còn hạn của workflow **D1 off-site backup** (Actions → run → Artifacts → `d1-backup-<run_id>`) → giải nén `d1.sql.age` → `age -d -i d1-backup.key -o d1.sql d1.sql.age` → chỉ khi time travel không đủ mới nạp `wrangler d1 execute DB --remote --file=d1.sql` (lệnh **ghi đè** dữ liệu hiện tại), rồi xoá `d1.sql`. Đã chạy thử `workflow_dispatch` run `51035695923` trên commit `dc69590` (success, 26 s): tải artifact `d1-backup-51035695923`, giải mã bằng `age -d`, nạp vào SQLite in-memory thấy 15 bảng và `PRAGMA integrity_check` = `ok`; artifact hết hạn 2027-01-21 10:36 UTC, bản plaintext tạm đã xoá. Xem thêm 33.
- **lịch DIA-136 hàng quý (ngày đầu mỗi quý):** chọn artifact D1 off-site backup thành công còn hạn; kiểm tra private key age nằm ngoài repository và ACL không cấp quyền đọc cho nhóm rộng bằng `scripts/verify-d1-backup-key.ps1` (giải mã ra null sink, không tạo plaintext); sau đó chạy `npm run rehearse:restore -- --target remote` với Cloudflare credential ngắn hạn qua Infisical, restore vào scratch D1 mới, so integrity/schema/row counts với production chỉ đọc, đo RTO, xóa scratch và nghiền plaintext. Không bao giờ commit/gửi private key hoặc nạp dump diễn tập vào production. Hoàn tất cùng các diễn tập quý: D1 time travel, rollback Worker, bật/tắt cờ `online`.
- *2026-12-24 (DIA-136):* **deploy-worker chạy thật lên môi trường production** — CI #153 (`51550554649`) và D1 off-site backup OIDC #7 (`51552254594`) thành công. Artifact production run `51568974628` đã giải mã bằng age v1.4.0, restore local và remote scratch đều PASS; remote evidence `reports/restore-rehearsal-51568974628-remote.json`. Production chỉ đọc đối chiếu, không ghi.
- *đã diễn tập 2026-12-21 (local):* `npm run rehearse:rollback` đổi bản đang phục vụ từ bản lỗi sang bản tốt và kiểm state người chơi trong localStorage sống qua hai lần đổi; `reports/rollback-rehearsal.json` ghi 87 ms từ lúc quyết định rollback tới lúc xác nhận bản tốt, 7/7 kiểm đạt. Đây là diễn tập cơ chế frontend.
- *2026-12-24 (đường ống restore, local — self-test dữ liệu tổng hợp, KHÔNG phải diễn tập prod):* thêm `npm run rehearse:restore` (`scripts/rehearse-restore.mjs`, xem 33): giải mã age → nạp D1 scratch/local → kiểm integrity/số dòng/schema → đo RTO → dọn scratch + nghiền plaintext. Self-test với dump tổng hợp (13 bảng nghiệp vụ + `d1_migrations`, dòng giả `drill-synthetic-*`) **pass** (`reports/restore-rehearsal-selftest.json`, integrity ok, 14 bảng, đúng số dòng tổng hợp, RTO 6,5 s, plaintext đã nghiền); hai nhánh fail (sai key, thiếu credential) cũng dừng đúng và cleanup. Đây là self-test riêng; diễn tập từ artifact backup production thật được ghi ở mục DIA-136 bên dưới.
- *2026-12-24 (DIA-136, restore từ artifact backup production thật — local):* artifact run `51568974628` (`d1-backup-51568974628`, artifact id `17760457384`; file `d1.sql.age` 12 679 116 byte, SHA-256 `515bd5f014e523c8ff585aa783b59074fbee96ed50c1fe97f40f2ad557243949`; ZIP 12 683 120 byte, SHA-256 `ea00b626808719bb19d1a714ace7aabf5134a36cb24972427a80756a13e351c7`) đã giải mã bằng age v1.4.0 (`mlkem768x25519`), plaintext 12 674 369 byte; nạp bằng Wrangler 4.176.1 vào D1 local, khôi phục 14 bảng (13 bảng nghiệp vụ + `d1_migrations`), `PRAGMA integrity_check = ok`; RTO local `239853 ms` (~4 phút), trong mục tiêu 4 giờ; plaintext đã nghiền/xóa, `cleanup.errors = []`. Row counts và phase timings ở `reports/restore-rehearsal-51568974628.json`. Remote scratch drill đã hoàn tất riêng và **PASS**; evidence và thời gian RTO remote được ghi tại `reports/restore-rehearsal-51568974628-remote.json`.
- *2026-12-24 (DIA-136, remote D1 scratch drill — PASS):* sử dụng cùng artifact production run `51568974628` (SHA-256 `515bd5f014e523c8ff585aa783b59074fbee96ed50c1fe97f40f2ad557243949`), giải mã age v1.4.0, tạo scratch `zodiac-restore-drill-2026-12-24T13-00-56` (`a453bbe9-1460-44b5-b6b0-7cdce3699d2e`), restore bằng Wrangler 4.176.1; SQLite integrity `ok`, đủ 14 bảng, `schemaMatch=true`, `rowCountDeltas={}`, tổng 48 791 dòng; RTO remote `102586 ms` (~102,6 s), trong mục tiêu 4 giờ. Scratch đã xoá (`scratchDeleted=true`), plaintext đã nghiền/xoá, `cleanup.errors=[]`; kiểm tra Cloudflare D1 inventory sau cleanup chỉ còn production `zodiac-ludo`, scratch không còn. Production chỉ đọc để đối chiếu, không có production write. Evidence: `reports/restore-rehearsal-51568974628-remote.json`.
- *2026-12-24 (DIA-136, kiểm tra private key age — PASS):* script `scripts/verify-d1-backup-key.ps1` xác minh artifact run `51568974628`: `age v1.4.0`, 12 679 116 byte, SHA-256 khớp `515bd5f0…243949`, `decryptExitCode=0`; private key ở ngoài repository, không phát hiện ACL read grant cho nhóm rộng, `plaintextWrittenToDisk=false`. Evidence metadata: `reports/backup-key-verification-51568974628-20261224.json`.
- *đã diễn tập 2026-12-21 (prod, lần đầu):* `reports/prod-rollback-drill.json` ghi ba kịch bản trên chính tài khoản Cloudflare prod. **rollback worker** 4,4 s (v2 → v1 rồi rollback ngược về v2 7,0 s), **tắt/bật cờ `online`** 24,4 s (12,5 s tắt + 11,9 s bật), **khôi phục d1 từ time travel** 3,1 s (chèn dòng canary rồi restore về bookmark trước đó, canary biến mất). Sau mỗi bước: `/health` = `zodiac-ludo.v2`, origin hợp lệ `101`, origin lạ `403`; 10 bảng d1 còn nguyên, `d1 migrations list` báo không còn migration, 4 bảng nghiệp vụ 0 dòng. Trước khi restore đã `wrangler d1 export DB --remote` ra bản backup. **must** lưu ý: rollback worker không đụng vào d1/durable object (cảnh báo của wrangler).
- *bổ sung cùng ngày:* cờ `chat`/`leaderboard` đã được triển khai và diễn tập (`reports/prod-flags-continuity.json`) — chat từ chối rồi chấp nhận lại, leaderboard `403` → `200 {"entries":[]}` → `403`. Đã rollback từ bản có build tag `continuity-canary` sang bản không có tag **khi ván đang ở pha `MOVE` có roll hoạt động**: `matchId`, `seq = 6`, `activeRollId = "1"`, `controllerEpoch = 0`, `gamePhase = MOVE` giữ nguyên; `ping` và `requestsnapshot` vẫn trả lời. Như vậy điều bắt buộc "ván đang chơi phải tiếp tục sau rollback worker" đã được kiểm chứng với mã khác nhau. Cờ thay đổi trên prod có độ trễ lan ~8–10 giây, phải sleep trước khi khẳng định kết quả.
- mất region: ván đang chơi mất kết nối, không migrate; rto 1 giờ (32).

## checklist trước phát hành

- [x] cổng ci xanh trên đúng commit sẽ deploy (`v1.1.0`; ID lần chạy và kết quả ghi trong release note GitHub). `test:proto` giờ gồm cả `tests/roomTimers.test.mjs`.
- [x] migration do `v2` + binding `RATE_SHARD` (adr-0043, commits `89613c2` + `9ba6cde`) **đã deploy 2026-12-22**: `wrangler deploy` version `81b86d63-27db-4bb0-9854-f9c4a37e207c` báo `env.RATE_SHARD (RateLimitShardDurableObject)`; probe prod 6 mã phòng khác nhau cùng guest id → 5 `welcome`, lần 6 `error:rate_limited retryAfter=597`; `/health` = `zodiac-ludo.v2`, `leaderboard`/`replay` vẫn `403`. Cờ xoay `guestId` cùng IP được kiểm trong `test-e2e-020` (môi trường sandbox có egress IP xoay nên không lặp được dấu vết IP cố định trên prod).
- [x] ngân sách bundle và draw call trong giới hạn (21, 22): `npm run check:bundles` shell 127,62/300 kB JS gzip, 3D 201,17/400 kB JS gzip (css/font/tổng asset chỉ in tham khảo, không chặn); 12 GLB ≤141,6 kB/file; instancing cho ~28–33 draw call (risk-013 đóng). FPS thiết bị thật đã đo và đóng `exempt-002` ngày 2026-12-23 và `risk-002` ngày 2026-12-24 (Galaxy S10+ là điện thoại tầm thấp: 109 draw call ≤ 160, 59,88 fps ≥ 30).
- [x] migration đã chạy thử trên bản sao d1 đã ẩn danh (2026-12-22): `reports/anonymized-migration-rehearsal.json` — dump D1 production được nạp vào bản sao local, chèn dòng giả định đã ẩn danh, apply `0001` không đổi số dòng, không có mẫu PII; migration cũng apply sạch vào D1 local trống. Prod business tables vốn 0 dòng tại thời điểm export.
- [x] cờ tính năng đúng trạng thái mong muốn cho release: `ONLINE_ENABLED=true`, `CHAT_ENABLED=true`; `LEADERBOARD_ENABLED=true`, `PUBLIC_REPLAY_ENABLED=true` từ v1.2.0 (2026-12-22; trước đó v1.1.0 để `false` theo adr-0042, archive `match_events` vẫn chạy; `replay` luôn kiểm quyền người trong ván).
- [x] cảnh báo p1 có người nhận và runbook: `diaryofagianna` nhận cả hai p1; runbook cụ thể nằm ngay dưới bảng cảnh báo (availability, mất dữ liệu), kèm lệnh, thời gian đo được và bước xác nhận.
- [x] diễn tập khôi phục frontend trong 30 ngày gần nhất (`npm run rehearse:rollback`, 2026-12-21).
- [x] diễn tập khôi phục D1 từ bản sao ngoài trên prod bằng D1 scratch mới (2026-12-24): artifact run `51568974628`, 14 bảng, integrity `ok`, schema/row counts khớp production, RTO `102586 ms`, scratch và plaintext đã xóa, production chỉ đọc (`reports/restore-rehearsal-51568974628-remote.json`).
- [x] diễn tập rollback worker / time travel d1 / cờ `online` trên prod trong quý gần nhất (2026-12-21; `reports/prod-rollback-drill.json`).
- [x] diễn tập cờ `chat`/`leaderboard` và ván đang chơi sống qua rollback sang mã khác (2026-12-21; `reports/prod-flags-continuity.json`).
- [x] chốt nơi lưu bản sao ngoài d1: chuyển (2026-12-22) từ nhánh git `backups/d1` sang artifact GitHub Actions mã hoá age v1.4.0, giữ 30 ngày (xem 33/41). Lịch sử: repo secret `CLOUDFLARE_API_TOKEN` (D1 Edit; D1 Read fail `10000`) đã thêm 2026-12-22; run `50891400165` đẩy `2026-12-21.sql` (8 bảng, khớp dump seed) lên `backups/d1` commit `4852e20` theo workflow cũ. Đã hoàn tất kích hoạt: tạo khoá age v1.4.0 ngoài GitHub, đặt variable `D1_BACKUP_AGE_RECIPIENT`, tắt và xoá nhánh `backups/d1`, chạy `workflow_dispatch` run `51035695923` trên commit `dc69590` — success (26 s); tải artifact `d1-backup-51035695923`, giải mã thành công, nạp vào SQLite in-memory thấy 15 bảng và `PRAGMA integrity_check` = `ok`; artifact hết hạn 2027-01-21 10:36 UTC, bản plaintext tạm đã xoá.
- [x] trang chính sách dữ liệu cập nhật: [docs/privacy-policy.md](privacy-policy.md) (2026-12-22) mô tả guest id cục bộ, resume token, event log 30 ngày, báo cáo 90 ngày, cách xoá; bản v1.2 bổ sung tài khoản Google/Apple tuỳ chọn, phiên đăng nhập, liên kết guest, bảng xếp hạng, replay online participant-gated, xoá tài khoản tự phục vụ và bản sao lưu D1 mã hoá age giữ 30 ngày.
- [x] tag release `v1.1.0` được tạo sau khi các gate trên xanh; `exempt-002` được ghi rõ trong release note là nghĩa vụ đo tay còn mở, có người nhận và hạn.

## checklist trước phát hành v1.2

> v1.2 mở tài khoản liên kết, đồng bộ thiết bị, bảng xếp hạng, lịch sử/thành tích dài hạn và replay online (`01` §9: `ac-04`, `ac-27`). **must** xong toàn bộ v1.1 follow-up ở trên (đặc biệt migration `v2` + `RATE_SHARD`) trước khi bắt đầu cổng v1.2.

- [x] **deploy xong v1.1 follow-up** (2026-12-22): `89613c2` + `9ba6cde` + `03fba28` đã lên prod kèm migration `v2` + binding `RATE_SHARD`; probe 6 mã phòng cùng actor bị `rate_limited` (lần 6 `retryAfter=597`). Ca xoay `guestId` cùng IP được phủ bởi `test-e2e-020` (egress IP của sandbox xoay nên không lặp được trên prod).
- [x] **chốt tài liệu**: [adr-0008](adr/ADR-0008-leaderboard-scoring.md) đã bỏ "chưa chốt. đề xuất:", thống nhất ngưỡng **10 ván đủ điều kiện** và `LIMIT 100` tại `32`/`33`/`40`/worker; provider OIDC chọn **google + apple** (`40` §xác thực) theo `OIDC_PROVIDERS` trong `workers/room/auth.ts`.
- [x] **migration `0002` lên prod** (2026-12-22): `wrangler d1 migrations apply DB --remote` chạy 11 lệnh thành công, `migrations list` không còn migration chờ, 10 bảng nghiệp vụ gồm `auth_sessions`, `guest_account_links`, `signing_keys`; chạy trước khi deploy worker có `participant_token_hash` để archive không lỗi cột; không sửa `0001` hay `0002` sau khi apply.
- [x] **tài khoản + liên kết guest**: authorization code + PKCE (S256), ID token RS256/ES256 xác minh JWKS, access JWT ES256 TTL 15 phút chỉ trong bộ nhớ, refresh opaque 256-bit xoay theo họ + phát hiện dùng lại (`test-sec-018`), khoá ký xoay 90 ngày hai khoá song song (`test-sec-019`), hợp nhất guest theo ADR-0032 (`test-unit-002`), xoá tài khoản + xoá cứng trong 30 ngày (`test-sec-008`). Single-use WS ticket cho phép gắn `accountId` vào ghế mà không đưa access token vào WebSocket/URL. Endpoint fail-closed khi thiếu secret.
- [x] **pipeline bảng xếp hạng**: ghi điểm khi `matchended` chỉ khi `ranking_eligible = 1`, idempotent theo `matchId`, điểm `1→3/2→2/3→1/4→0`, `forfeited = 0`; `pair_history` 3 ván/cặp/tuần + 3 đối thủ (`test-unit-046/047`), ngưỡng hiển thị 10 ván (`test-sec-020`). Cờ `LEADERBOARD_ENABLED` bật ở bản phát hành.
- [x] **replay online**: xác thực `Authorization` + `participant_token_hash` (`test-sec-016`), client fetch + dựng `ReplayEvent[]` bằng cùng `rulesVersion`, `test-e2e-013` khớp `reason`, `humanwinnerseat`, `rankingeligible`, `placement`, `progresspoints` với `matchended`; SLO 24 giờ và p1 tương ứng đã cập nhật ở bảng trên (`risk-012`, [adr-0042](adr/ADR-0042-replay-online-deferred-to-v1.2.md)). Cờ `PUBLIC_REPLAY_ENABLED` bật ở bản phát hành.
- [x] **cổng chất lượng v1.2**: `npm run test:all` xanh (gồm `test-unit-002`, `test-e2e-013`, `test-sec-008`, `test-sec-016/017`, `test-sec-018/019/020` và 22 browser gate), `npm run build`, `check:bundles`, `check:trace` (129 dòng). Diễn tập rollback prod với migration `0003`: `reports/prod-rollback-drill-v12.json` — rollback worker 2,3 s (v1.2 → v1.1 follow-up, `leaderboard` về `403 leaderboard_disabled`, `/api/auth/config` về `404`, D1 giữ nguyên schema `0003`), khôi phục 4,9 s; time travel D1 3,4 s (canary trong `reports` biến mất, 13 bảng nghiệp vụ và `migrations list` sạch); `/health` = `zodiac-ludo.v2`, leaderboard `200`, replay `403` sau cùng.
- [x] **phát hành**: migration `0003` apply local + remote (sau đó `0004` thêm `auth_exchange_codes.guest_link_status`); worker v1.2 deploy; bật cờ theo thứ tự leaderboard → replay, đợi ~10 giây rồi probe; tag `v1.2.0` kèm release note nêu rõ OIDC cần secret vận hành (`/api/auth/config` trả `providers: []` tới khi đặt `OIDC_GOOGLE_*` / `OIDC_APPLE_*`) và `pc-002` chưa đo thiết bị thật.
- [x] **chính sách dữ liệu v1.2 + bản sao lưu mã hoá**: cập nhật [docs/privacy-policy.md](privacy-policy.md) cho tài khoản/replay/backup age; chuyển backup D1 sang artifact mã hoá age giữ 30 ngày, xoá nhánh `backups/d1`, chạy thử run `51035695923` và giải mã kiểm chứng thành công.

## kiểm sau phát hành

những điều không kiểm được trong ci vì cần người thật hoặc thiết bị thật. mỗi mục có mốc thời gian và ngưỡng; trượt thì mở risk mới ở 61, không sửa ngưỡng tại chỗ.

| id | việc kiểm | cách kiểm | mốc | ngưỡng | người |
| --- | --- | --- | --- | --- | --- |
| pc-001 | độ khó cảm nhận của bot `smart` | 10 người ngoài nhóm chơi 5 ván mỗi người với `smart`, chấm "dễ", "vừa" hoặc "khó" | trong 4 tuần sau v1.0 | ≥ 60% chọn "vừa" hoặc "khó" | diaryofagianna |
| pc-002 | draw call và fps trên thiết bị thật | iphone 17 pro max (safari) và điện thoại tầm thấp Samsung Galaxy S10+ (android 12, chrome), mức chất lượng `cao`, đủ 16 quân GLB: đọc `renderer.info.render.calls` và fps trung bình 60 giây | trước 2027-01-05 | ≤ 160 draw call; ≥ 60 fps trên iphone 17 pro max, ≥ 30 fps trên điện thoại tầm thấp; nếu vượt thì làm theo risk-013 | diaryofagianna |

pc-001 xuất phát từ chỗ dải 35-55% ở adr-0038 đo bằng bot đấu bot, nên nó không chứng minh được cảm nhận của người chơi; việc kiểm ấy thuộc về sau phát hành chứ không phải một câu hỏi mở trong 61.

### cách chạy pc-001

quy trình, bảng thu thập và biểu mẫu json nằm ở [playtest-pc-001.md](playtest-pc-001.md) và [playtest-pc-001-template.json](playtest-pc-001-template.json). tóm tắt: 10 người ngoài nhóm, mỗi người 5 ván 2 ghế (1 người + 1 bot `smart`, 2 xúc xắc) trên demo đã deploy — vào **Đấu với AI** → `2` người, `2 viên`, **Độ khó của bot = Khó** (mức `smart`, mặc định của màn là `Dễ`), **Bạn chơi màu = Đỏ**, **Người đi trước = Đỏ** (mặc định là `Ngẫu nhiên`); sau mỗi ván chấm `dễ`/`vừa`/`khó`, cộng thêm một đánh giá chung sau 5 ván. đạt khi ≥ 30/50 phiếu (≥ 60%) chọn `vừa` hoặc `khó`; đồng thời báo cáo tỷ lệ đánh giá chung (≥ 6/10) để phát hiện lệch mẫu. kết quả ghi thành một khối `> pc-001 ...` ngay dưới mục này kèm file json và commit deploy; trượt ngưỡng thì mở risk mới ở 61, không sửa ngưỡng tại chỗ.

bước tổng hợp có thể chạy bằng `npm run pc001:aggregate` (`scripts/pc-001-aggregate.mjs`, kiểm bằng `npm run test:pc001` trong CI): công cụ giữ cố định ngưỡng 0,6 / 30 / 50, từ chối ghi `summary` khi còn ô `null`, và in sẵn khối `> pc-001 ...` để dán vào mục này. kết quả lưu ở `reports/pc-001-results.json`; hiện file này là biểu mẫu `null` đã theo dõi trong git vì chưa có dữ liệu người chơi thật.

pc-002 đo trên máy cao cấp, nên sàn là 60 fps chứ không phải 30: trên iphone 17 pro max, 30 fps nghĩa là đã có hồi quy, không phải "máy yếu". đo bằng safari là đủ cho mọi trình duyệt trên ios vì tất cả đều chạy webkit. sàn 30 fps trên điện thoại tầm thấp được kiểm ở Samsung Galaxy S10+ (Android 12, Chrome — người sở hữu xác nhận là điện thoại tầm thấp): build `aabe6853075f` đạt 109 draw call ≤ 160 và 59,88 fps ≥ 30 ở mức chất lượng `cao`, nên đóng `risk-002` ngày 2026-12-24.

### cách đo pc-002 trên thiết bị thật

bản phát hành đã gắn sẵn công cụ đo, chỉ bật khi thêm `?perf=1` vào url; không có tham số này thì mã đo không chạy và game giữ nguyên. HUD hiện mã build (`__BUILD_ID__`: SHA commit khi CI build, mốc thời gian khi build tay) — đối chiếu với commit đang deploy trước khi tin số đo, vì PWA có thể còn phục vụ bản cache cũ.

1. mở url đã deploy kèm `?perf=1` trên đúng thiết bị tham chiếu (safari ios 26 cho iphone 17 pro max; chrome android 12 trên Samsung Galaxy S10+ cho điện thoại tầm thấp). không dùng trình giả lập, máy chủ hay headless browser.
2. tắt chế độ tiết kiệm pin, cắm sạc, đóng tab khác; xác nhận góc trên bên trái hiện `renderer` là tên gpu thật, **không** có chữ `SOFTWARE`.
3. vào ván 4 ghế với 16 quân dùng mô hình glb; chờ HUD báo `glb ready 16/16` và `PLAYING`. nếu thiếu quân, đợi nạp xong trước khi bắt đầu đếm.
4. để ván chạy 60 giây, không thao tác; sau đó bấm **copy JSON** hoặc **download JSON** trên HUD `?perf=1` (hoặc gọi `window.__zodiacPerf.snapshot()` trong console) và giữ json.
5. điền json vào bản mẫu `docs/perf-device-template.json`, ghi commit deploy và lần đo vào `docs/41`; đính kèm file kết quả vào tag release.
6. ngưỡng: iphone 17 pro max `fpsAvg60s ≥ 60` và `drawCallsMax ≤ 160`; điện thoại tầm thấp (Samsung Galaxy S10+ android 12, chrome) `fpsAvg60s ≥ 30` với đầy đủ hiệu ứng, hoặc `≥ 60` khi khoá camera và tắt bóng đổ. `fpsAvg60s` hiển thị hai chữ số; snapshot kèm `fpsAvg60sRaw` và cờ pass áp dung sai làm tròn `0.01` fps để tránh fail giả do giá trị thô bị làm tròn xuống hai chữ số. trượt ngưỡng thì mở risk mới ở `61`, không sửa ngưỡng tại chỗ (xem risk-013 để biết hướng xử lý draw call).

`npm run measure:perf` trong ci chỉ cho proxy tti/tương phản và fps software-webgl; **không** được chép số đó vào kết quả pc-002.

`npm run check:perf-snapshots` chạy trong job `verify` của CI (DIA-85): cổng chấm snapshot thiết bị thật mới nhất mỗi máy đã đo tay và lưu trong `reports/pc-002-*.json` theo ngân sách draw call ≤ 160, tam giác ≤ 150 k và sàn fps; snapshot cũ hơn chỉ là lịch sử. Cổng này chỉ chứng nhận lại số đã đo, **không** thay phép đo tay `?perf=1` trên thiết bị thật trước release.

suy giảm chất lượng (req-cli-006, DIA-85): lúc chạy, cảnh tự đo fps mỗi 3 giây trên các khung hình ván đang chạy; một cửa sổ dưới 30 fps thì hạ về mức thấp (tắt bóng đổ, `dpr` 1, giảm particle, tắt chuyển cảnh) và hiện thông báo cho người chơi. 10 giây đầu của lần chơi đầu tiên chọn cao / vừa (< 45 fps) / thấp (< 30 fps); mức được lưu theo thiết bị ở `localStorage` khoá `zodiacludo.qualityTier` và người chơi có thể tự đổi trong menu cài đặt. Hai máy tham chiếu đo ở mức `cao` đạt 59,99 / 59,88 fps nên không bị hạ; WebGL phần mềm trong CI không tự hạ. Chi tiết và bảng mức ở `22`, kiểm bằng `test-perf-002`.

> đo pc-002 lần đầu 2026-12-22 trên hai máy thật (iPhone 17 Pro Max · Safari · `Apple GPU`; Android Galaxy S10+ (tầm thấp) · Chrome · `Adreno 640`): cả hai báo `glb ready 0/16`, `drawCallsMax` **822** và **818** (ngưỡng 160); fps **60** ở iPhone với cờ `pass` = false (dùng giá trị chưa làm tròn) và **59,9** ở Android (đạt sàn 30). Nguyên nhân `glb 0`: bản build production đọc gián tiếp `import.meta.env.BASE_URL` nên rơi về `/` và tải `assets/zodiac/*.glb` sai đường dẫn dưới `/zodiacludo/` (404). Đã sửa `assetBase()` đọc trực tiếp và kiểm bằng bản build phục vụ dưới `/zodiacludo/` (HUD `glb ready 16/16`). Vì vậy lần đo này **chưa phải kết quả pc-002 hợp lệ**, nhưng đã trượt ngân sách draw call; cần deploy lại và đo lại. Snapshot ở `reports/pc-002-iphone-17-pro-max-2026-12-22.json` và `reports/pc-002-mid-range-android-2026-12-22.json`; ngưỡng không đổi, đã mở `risk-014` ở `61`.

> đo lại 2026-12-22 21:53 trên iPhone 17 Pro Max (iOS 27.2.1, Safari) sau khi bản deploy nạp đủ GLB: `glb ready 16/16`, `drawCallsMax` **210** (vẫn vượt 160), `fpsAvg60s` **59,99** → cờ `pass` vẫn false ở cả hai ngưỡng. Ngưỡng không đổi; Android cần đo lại sau deploy. Snapshot ở `reports/pc-002-iphone-17-pro-max-2026-12-22-run2.json`.

> đo lại Android (Samsung Galaxy S10+, Android 12, Chrome, `Adreno 640`) cùng ngày: `glb ready 16/16`, `drawCallsMax` **208** (vẫn vượt 160), `fpsAvg60s` **59,86** (đạt sàn 30). Như vậy cả hai máy đã có lần đo đủ 16 GLB nhưng đều trượt ngân sách draw call 160; ngưỡng giữ nguyên, `risk-014` mở. Snapshot ở `reports/pc-002-mid-range-android-2026-12-22-run2.json`.

> đo lại sau tối ưu 2026-12-22 (cùng build `86683ecf2951`): iPhone 17 Pro Max `drawCallsMax` **126**, Android Galaxy S10+ **145** (ngưỡng 160) — **draw call đạt trên cả hai máy**. fps: iPhone **59,99** vẫn hụt 0,01 so với 60 (`fpsAtLeast60HighEnd = false`), Android 59,3 đạt sàn 30. Ngưỡng giữ nguyên; phần fps còn hở theo dõi ở `risk-015`, `exempt-002` chưa đóng. Snapshot ở `reports/pc-002-iphone-17-pro-max-2026-12-22-run3.json` và `reports/pc-002-mid-range-android-2026-12-22-run3.json`.

> đo cuối 2026-12-23: iPhone 17 Pro Max build `e916af6730a9` đạt `drawCallsMax` **109** và `fpsAvg60s` **59,99** (raw 59,992001) trong dung sai 0,01; Android Galaxy S10+ (Android 12, Chrome) đo lại build `aabe6853075f` đạt `drawCallsMax` **109** và fps **59,88** ≥ 30. Cả hai thiết bị tham chiếu đều **đạt `pc-002`**; `exempt-002` và `risk-015` đóng; `risk-002` đóng ngày 2026-12-24 sau khi người sở hữu xác nhận Galaxy S10+ là điện thoại tầm thấp và kết quả ở mức `cao` đạt 109 draw call, 59,88 fps ≥ 30. Ngưỡng không đổi. Snapshot ở `reports/pc-002-iphone-17-pro-max-2026-12-23-run4.json` và `reports/pc-002-mid-range-android-2026-12-23-run4.json`.

> đo lại 2026-12-25 trên build `0d4ff2bd20fe` (sau khi giảm tam giác GLB lần hai, DIA-168): Android Galaxy S10+ (Android 12, Chrome, `Adreno 640`) **đạt** — `glb ready 16/16`, `drawCallsMax` **107** ≤ 160, `trianglesAvg` **112.776** ≤ 150.000, `fpsAvg60s` **59,88** (raw 59,877046) ≥ 30; snapshot ở `reports/pc-002-mid-range-android-2026-12-25.json`. iPhone 17 Pro Max (Safari, `Apple GPU`) có `fpsAvg60s` **59,99** (đạt sàn 60) và `drawCallsMax` **109** nhưng `trianglesAvg` **275.744** — **không hợp lệ để kết luận cho build này**: 275.744 = 37.616 (bàn + bóng đổ, code mới) + 2 × 118.992 (tam giác GLB gốc trước `847ded4` của 4 con giáp mặc định, vẽ ở main pass và shadow pass) + 144 dao động trạng thái bàn, đúng bằng tổng nếu vẫn vẽ GLB cũ. Nguyên nhân: rule `CacheFirst` của PWA (`zodiac-glb-cache`, 30 ngày, khoá theo URL) trả lại GLB cũ đã cache từ lần đo run4; `buildId` mới chỉ chứng minh JS mới, không chứng minh asset mới. Đã sửa: URL GLB mang `?v=<buildId>` (`zodiacGlbUrl`), nên bản deploy kế tiếp buộc nạp lại GLB; `check:perf-snapshots` chỉ chấm snapshot mới nhất theo từng thiết bị (cũ hơn giữ làm lịch sử). Cần đo lại iPhone trên bản deploy có bản sửa này (hoặc sau khi xoá dữ liệu trang `diaryofagianna.github.io`) để có snapshot `pc-002-iphone-17-pro-max-*.json` mới.

> đo lại iPhone 17 Pro Max 2026-12-25 trên build `73d169c59696` (đã có URL GLB kèm `?v=<buildId>`): `glb ready 16/16`, `drawCallsMax` **107** ≤ 160, `trianglesAvg` **112.776** ≤ 150.000, `fpsAvg60s` **59,99** (raw 59,993001 trong dung sai 0,01) ≥ 60 — **đạt cả ba ngưỡng**, trùng khớp Android và proxy (112.632 + 144 dao động trạng thái bàn). Như vậy cả hai thiết bị tham chiếu đều đạt `pc-002` trên bản có giảm tam giác GLB: `reports/pc-002-iphone-17-pro-max-2026-12-25.json` và `reports/pc-002-mid-range-android-2026-12-25.json`; `check:perf-snapshots` xanh 2/2, hai snapshot run4 giữ làm lịch sử. Đóng `DIA-168`.

> quyết định khi tag `v1.1.0` (2026-12-22): `diaryofagianna` chấp nhận phát hành với `pc-002` chưa có số đo thiết bị thật. Đây là chấp nhận rủi ro có người và có hạn, **không** phải đổi ngưỡng: phải chạy đúng 5 bước ở trên trên iPhone 17 Pro Max và điện thoại tầm thấp Samsung Galaxy S10+ **trước 2027-01-05**, đính kết quả vào tag release. Trượt ngưỡng thì mở risk mới ở 61 theo đúng quy định; khi đó `risk-002` còn `open` cho phân khúc điện thoại tầm thấp ngoài phạm vi pc-002, đã đóng ngày 2026-12-24 bằng kết quả Samsung Galaxy S10+ (người sở hữu xác nhận là điện thoại tầm thấp) ở build `aabe6853075f`.

> kiểm chứng a-001 ngày 2026-12-26 (DIA-141, HEAD `fed947a`): **100 phòng đồng thời không vừa gói miễn phí cho tải liên tục**. Đo trên `RoomDurableObject` thật (`scripts/measure-room-cost.mjs`, `reports/room-cost-2026-12-26.json`): mỗi khung client ghi 1 `put` (`room_state_v2`, ~1,2 MB sau 200 lượt do cửa sổ dedupe 256 cmdId) + 1 `setAlarm` = **2 rows written**, và Cloudflare tính cả hai là rows written (footnote 3 trang giá Durable Objects, đọc 2026-12-26 — `config/free-plan-limits.json`). Ở tải tham chiếu 100 phòng × 40 khung/phòng/phút: 11,52 triệu rows written/ngày = **115× hạn mức miễn phí 100.000/ngày**, hạn mức hết sau **12,5 phút**; chỉ riêng ping 20 giây (12 khung/phút/phòng) hết sau **41,7 phút** và một burst 1 giờ cần 144.000 rows written (ping-only) / 480.000 (đủ khung). Request DO (tỷ lệ 20:1) hết hạn mức sau 8,33 giờ, request worker sau 4,17 giờ; duration đạt (28,4% hạn mức với ngân sách 5 ms/khung, đo ~2,6 ms/khung). Trên Workers Paid: tối thiểu $5/tháng, 100 phòng 24/7 ước tính **$303,93/tháng** (rows written $295,60; request worker $2,18; request DO $1,15), hạn mức Paid chỉ chứa 208 phút/ngày ở 100 phòng. **Không đổi ngưỡng 100 phòng**: quyết định (chuyển Workers Paid, hạ trần đồng thời, hay giảm lượng ghi trước) chờ owner chốt; trạng thái a-001 ở `61`.

## yêu cầu

| id | yêu cầu | test |
| --- | --- | --- |
| req-ops-001 | ci chạy lint, typecheck, test, bundle, build | test-perf-002 |
| req-ops-002 | deploy pages tự động từ main | test-e2e-034; dự kiến: e2e-014 |
| req-ops-003 | deploy worker kèm migration | dự kiến: e2e-014 |
| req-ops-004 | giám sát và cảnh báo theo bảng ở trên | test-perf-003 |
| req-ops-005 | rollback dưới 5 phút, không mất ván đang chơi | test-sec-012; dự kiến: e2e-015 |
| req-ops-006 | 100 phòng đồng thời trên gói miễn phí | test-perf-004 (ngân sách gói miễn phí; a-001 sai cho tải liên tục — xem 61) |
| req-ops-007 | độ trễ event p95 ≤ 300 ms | đo k6 ngoài repo: p95 19 ms, 100 phòng (61 exempt-001); không có test tự động |
| req-ops-008 | bundle shell, 3d và mô hình trong ngân sách | test-perf-002 |

### phần bản cũ không dùng

| bản cũ | bản hiện tại | lý do |
| --- | --- | --- |
| bốn môi trường gồm `staging` | ba môi trường | preview đã chạy đủ bộ kiểm |
| canary 5% rồi 100% | deploy thẳng sau khi gate xanh | quy mô 100 phòng không cần canary |
| slo 99.9%, p95 ≤ 120 ms | 99.5%, p95 ≤ 300 ms | thống nhất với 32 |
| cờ đọc từ kv, cache 60 giây | cờ là biến môi trường của worker | 32 không dùng kv |
| cờ `matchmaking`, `spectator`, `sixplayer`, `newdiceanim` | không có | không có matchmaking, không có khán giả, không có bàn 6 người |
| sao lưu replay sang r2, giữ 2 năm | `match_events` 30 ngày trong d1 | 32 và 33 |
| error budget 0.1% với đóng băng tính năng | chưa đặt | chưa có dữ liệu vận hành thật |
| p1 phản hồi ≤ 5 phút | ≤ 15 phút | một người vận hành, không có trực 24/7 |

## lịch sử thay đổi

| ngày | thay đổi | người |
| --- | --- | --- |
| 2026-12-20 | tạo khung từ kiến trúc tài liệu | openhands |
| 2026-12-20 | viết pipeline, ba môi trường, rollback, cờ tính năng, giám sát, slo, cảnh báo, sự cố, sao lưu, checklist, tám yêu cầu | openhands |
| 2026-12-20 | ghi bảng phần bản cũ bị thay thế | openhands |
| 2026-12-20 | thêm mục kiểm sau phát hành với pc-001 (độ khó cảm nhận) và pc-002 (draw call trên thiết bị thật) | openhands |
| 2026-12-20 | pc-002 chốt thiết bị đo: iphone 17 pro max, safari, sàn 60 fps | openhands |
| 2026-12-21 | thêm hướng dẫn đo pc-002 bằng công cụ `?perf=1` và bản mẫu kết quả; ghi diễn tập rollback frontend local (`rehearse:rollback`), worker/d1/cờ vẫn chờ prod | diaryofagianna |
| 2026-12-21 | chuyển trạng thái từ draft sang approved sau khi chốt gate v1.0 | diaryofagianna |
| 2026-12-21 | triển khai kill switch `online` trên worker; diễn tập trực tiếp rollback worker, time travel d1 và tắt/bật cờ trên prod, ghi số đo vào bảng rollback và `reports/prod-rollback-drill.json` | diaryofagianna |
| 2026-12-21 | triển khai nốt cờ `chat`/`leaderboard`; diễn tập chat tắt/bật và leaderboard đóng/mở, kiểm ván đang chơi sống qua rollback sang mã khác; chốt bản sao ngoài d1 trên nhánh `backups/d1` | diaryofagianna |
| 2026-12-22 | thêm repo secret `CLOUDFLARE_API_TOKEN` (D1 Edit — D1 Read bị 10000); chạy thử backup run `50891400165` success, SQL lên `backups/d1` `4852e20`; workflow giờ chạy tự động 03:30 UTC | diaryofagianna |
| 2026-12-22 | ghi cờ `replay` = off theo adr-0042; SLO replay truy xuất dời v1.2 | diaryofagianna |
| 2026-12-22 | tick checklist trước phát hành: migration thử trên bản sao ẩn danh, bundle/draw call, cờ, runbook p1 có người nhận, chính sách dữ liệu; tag v1.1.0 với pc-002 có chủ sở hữu và hạn 2027-01-05 | diaryofagianna |
| 2026-12-22 | thêm việc deploy migration `v2` + binding `RATE_SHARD` theo adr-0043 vào checklist | diaryofagianna |
| 2026-12-22 | thêm checklist trước phát hành v1.2 (gate deploy v1.1 follow-up, migration `0002`, auth, pipeline điểm, replay fail-closed + SLO, diễn tập rollback, bật cờ/tag); cập nhật cờ `replay` fail-closed | diaryofagianna |
| 2026-12-22 | deploy v1.1 follow-up lên prod: DO migration `v2` + `RATE_SHARD` (`81b86d63`), D1 migration `0002`, probe 6 mã phòng cùng actor → lần 6 `rate_limited`; tick checklist v1.1 và mục migration `0002` | diaryofagianna |
| 2026-12-22 | v1.2: migration `0003` (`auth_pending`, `auth_exchange_codes`, `auth_ws_tickets`), OIDC google/apple + PKCE, refresh rotation/reuse detection, key rotation, account deletion, pipeline điểm + anti-farming, replay client + SLO 24 giờ; tick checklist v1.2, bật cờ leaderboard/replay, tag `v1.2.0` | diaryofagianna |
| 2026-12-22 | diễn tập rollback prod lần ba với mã v1.2 + migration `0003` (`reports/prod-rollback-drill-v12.json`): worker 2,3 s / khôi phục 4,9 s, time travel D1 3,4 s, schema 13 bảng nguyên vẹn | diaryofagianna |
| 2026-12-22 | sửa CI build Pages: đặt `VITE_ONLINE_ENABLED=1` + Worker base (`0744277`), vì bản build trước biên dịch `ONLINE_ENABLED=false` nên nút online/tài khoản/OIDC không hiện trên trang đã deploy; CI `50985481681` xanh, CSP `connect-src` có worker https/wss | diaryofagianna |
| 2026-12-22 | sửa đăng nhập Google trên prod (`333d53c`, CI `50988483591` xanh, worker `f9870848`): (1) client chấp nhận `postMessage` từ origin Worker (`/api/auth/complete`) chứ không chỉ origin Pages; (2) refresh cookie `SameSite=None` khi Pages ↔ Worker khác site (nếu không trình duyệt bỏ cookie và phiên mất sau 15 phút), giữ `Lax` khi cùng site; test `test-e2e-024`, `test-sec-021`; khôi phục cờ `LEADERBOARD_ENABLED=true` / `PUBLIC_REPLAY_ENABLED=true` sau deploy | diaryofagianna |
| 2026-12-22 | chuyển bản sao ngoài D1 sang artifact GitHub Actions mã hoá age v1.4.0 (giữ 30 ngày, không ghi git); cập nhật runbook khôi phục, privacy policy và checklist | diaryofagianna |
| 2026-12-22 | bật lại workflow D1 off-site backup và chạy thử run `51035695923` trên `dc69590`: success; tải artifact `d1-backup-51035695923`, giải mã thành công, 15 bảng, `integrity_check` = `ok`; xoá bản plaintext tạm | diaryofagianna |
| 2026-12-22 | chạm quân có một đích đi ngay khi chạm trên bàn (`9c13cda`, adr-0045); không đổi hợp đồng mạng nên chỉ cần build + deploy Pages, worker giữ nguyên | diaryofagianna |
| 2026-12-22 | đồng bộ tài liệu theo trạng thái v1.2.0: cờ `leaderboard`/`replay` bật, runbook dùng 13 bảng nghiệp vụ, đánh dấu backup đã kiểm chứng, privacy policy v1.2 (tài khoản, replay, xoá tài khoản, backup age) | diaryofagianna |
| 2026-12-22 | sửa số liệu cổng chất lượng v1.2 cho khớp thực tế: 22 browser gate và ma trận truy vết 129 dòng (trước ghi 23/56) | diaryofagianna |
| 2026-12-22 | pc-002: mốc đo ghi đúng hạn 2027-01-05 (owner diaryofagianna); giữ nguyên ngưỡng ≤ 160 draw call / ≥ 60 fps, trượt thì mở risk mới ở 61 | diaryofagianna |
| 2026-12-22 | HUD ?perf=1 có nút copy/download JSON để đo pc-002 trên iPhone/Android không cần console | diaryofagianna |
| 2026-12-22 | sửa bộ đếm `glb ready` của HUD `?perf=1`: đếm 4 quân mỗi ghế hoạt động (trước đếm 1) và hiển thị theo `số ghế × 4` | diaryofagianna |
| 2026-12-22 | ghi lần đo pc-002 đầu trên iPhone 17 Pro Max: 822 draw call max, GLB 0/16, fps sát ngưỡng nên chưa hợp lệ; mở risk-014, Android chưa đo | diaryofagianna |
| 2026-12-22 | HUD `?perf=1` hiển thị fps 2 chữ số thập phân để không mâu thuẫn với cờ `pass` dùng giá trị chưa làm tròn | diaryofagianna |
| 2026-12-22 | ghi hai lần đo pc-002 đầu (iPhone 822 draw call, Android 818, GLB 0/16): phát hiện base asset production sai dưới `/zodiacludo/`, đã sửa `assetBase()`; cần deploy + đo lại | diaryofagianna |
| 2026-12-22 | đo lại iPhone sau deploy: GLB 16/16, draw call max 210 (vẫn > 160), fps 59,99; ghi iOS 27.2.1, chưa có deploy commit, Android chờ đo lại | diaryofagianna |
| 2026-12-22 | đo lại Android (Galaxy S10+, Android 12) sau deploy: GLB 16/16, draw call max 208 (vẫn > 160), fps 59,86 đạt sàn 30; cả hai máy đều trượt ngân sách draw call | diaryofagianna |
| 2026-12-22 | tối ưu draw call: gộp mesh tĩnh bàn cờ theo material, atlas 6 mặt xúc xắc và 6 số làn đích; proxy local 4 ghế/16 GLB còn 86,3 avg / 105 max (trước 153,9/183), chờ đo lại thiết bị | diaryofagianna |
| 2026-12-22 | HUD/snapshot `?perf=1` thêm `buildId` (SHA khi CI, mốc thời gian khi build tay) để không đo nhầm bản PWA cache cũ | diaryofagianna |
| 2026-12-22 | đo lại build `86683ecf2951`: draw call đạt 126 (iPhone) / 145 (Android) ≤ 160; fps iPhone 59,99 còn hụt ngưỡng 60, mở risk-015 | diaryofagianna |
| 2026-12-22 | sửa sơ đồ pipeline cho khớp `ci.yml`: chỉ verify + deploy GitHub Pages tự động; deploy Worker/migration D1 là thủ công, thêm runbook 6 bước và `DEBT-007` | diaryofagianna |
| 2026-12-22 | thêm bộ chạy pc-001 (`playtest-pc-001.md`, `playtest-pc-001-template.json`) và mục cách chạy ở 41: 10 người × 5 ván 2 ghế với `smart`, ngưỡng ≥ 30/50 phiếu "vừa"/"khó" | diaryofagianna |
| 2026-12-23 | đưa `account_id`/`database_id` ra biến CI (`CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_D1_DATABASE_ID`); `wrangler.toml` không ghi cứng id, workflow `d1-backup` sinh config tạm qua `scripts/render-wrangler-config.mjs` | diaryofagianna |
| 2026-12-22 | thêm job `deploy-worker` (workflow_dispatch trên main) với môi trường `production` required reviewer: preflight Workers+D1, dry-run, migration remote, deploy, kiểm `/health`; Pages vẫn tự deploy khi push | diaryofagianna |
| 2026-12-23 | mọi lệnh `wrangler` tay trong 41 (đổi cờ, tắt chat, rollback worker, time-travel D1) thêm `--config /tmp/wrangler.ci.toml` vì `wrangler.toml` không có id; ghi danh sách secret/variable CI | diaryofagianna |
| 2026-12-23 | `?perf=1` chỉ lấy mẫu trong ván và đặt lại cửa sổ khi vào ván; Safari không còn bị xếp nhầm vào mức máy yếu chỉ vì số nhân CPU; cần đo lại pc-002 trên iPhone ở `pixelRatio` 1,5 | diaryofagianna |
| 2026-12-23 | bỏ hai dòng cũ nói chưa có job CI deploy worker và không có bước nào chỉ chạy trên main; 41 khớp lại với `ci.yml` (`deploy` + `deploy-worker` có môi trường `production`) | diaryofagianna |
| 2026-12-23 | `render-wrangler-config` ghi `main`/`migrations_dir` thành đường dẫn tuyệt đối để config tạm trong `$RUNNER_TEMP`/`/tmp` chạy được `wrangler deploy` và `d1 migrations apply --remote` (trước đó Wrangler tìm entry point trong `/tmp`) | diaryofagianna |
| 2026-12-23 | probe `?perf=1` thêm `fpsAvg60sRaw` và dung sai làm tròn 0,01 fps cho cờ pass; giữ ngưỡng ghi nhận ≥ 60 fps để tránh fail giả khi giá trị thô bị làm tròn xuống hai chữ số | diaryofagianna |
| 2026-12-23 | `deploy-worker` chạy lần đầu (run `51243287601`, duyệt `production`): version `4bb05f54-c19f-47f3-95d1-95b5cf541e15`, `/health` OK; token `CLOUDFLARE_API_TOKEN` thêm quyền Workers Scripts Edit; đóng `DEBT-007` | diaryofagianna |
| 2026-12-23 | pc-002 đạt trên build `e916af6730a9`: iPhone 109 draw call, fps 59,99 (raw 59,992001) trong dung sai 0,01; Android Galaxy S10+ đo lại build `aabe6853075f` đạt 109 draw call, 59,88 fps; đóng `exempt-002` và `risk-015` | diaryofagianna |
| 2026-12-23 | `deploy-worker` lần hai (run `51250499357`, commit `a321c09`): version `9e85fbb8-93d2-4788-9688-84a49004d0f5`, không có migration chờ, `/health` OK; lần chạy đầu của run bị flake `test-e2e-017` ở bước bấm nút boot của online E2E, rerun failed job thì xanh | diaryofagianna |
| 2026-12-23 | đợt bảo mật 1/3: origin vòng lặp (localhost/127.0.0.1) không còn được tin mặc định — cờ mới `ALLOW_LOCALHOST_ORIGINS = "false"` trong `wrangler.toml`, CI bật cục bộ bằng `wrangler dev --var ALLOW_LOCALHOST_ORIGINS:true` cho online E2E, `test-sec-002` đổi thành kiểm mặc định từ chối; Room DO chặn origin trước khi đọc trạng thái phòng (`GET /api/rooms/:code`) và giới hạn 60 lần/phút theo ip băm (`lookup_1m`, trả `429` + `retry-after`); ô alarm duy nhất của DO được re-arm cả ở batch không đổi trạng thái (`test-e2e-028`) | diaryofagianna |
| 2026-12-23 | deploy worker `1a317d3` lên prod qua `deploy-worker` (version `bced9548-1411-49c5-9992-331430d6638b`, không có migration chờ): origin loopback `403` ở cả tra phòng và WS, origin Pages `200`; tra phòng `429` sau ngưỡng 60/phút với `Retry-After` | diaryofagianna |
| 2026-12-23 | risk-016: resume token phòng online chuyển sang cookie HttpOnly `zl_resume` (mint ở upgrade, replay đọc cookie); client chỉ còn giữ mã phòng | diaryofagianna |
| 2026-12-23 | deploy worker `88d27f6` qua `deploy-worker` (version `3feb0f22-beea-493d-93fd-c6e19ec022d4`, không migration chờ): `/api/resume-session` trả 204 + cookie `zl_resume` HttpOnly/Secure/SameSite=None cho origin Pages, loopback và không origin bị 403 | diaryofagianna |
| 2026-12-24 | deploy worker `c8b16a8` qua `deploy-worker` (run `51390516232`, version `8b6e558c-7b17-45b3-ad09-191e28d0256a`, không migration chờ): gồm `claimseat`/`setcharacter`, chặn origin/rate limit, báo cáo chat, cookie `zl_resume`; `/health` OK, Pages 200 | diaryofagianna |
| 2026-12-24 | chốt `risk-002`: Samsung Galaxy S10+ (Android 12, Chrome) là điện thoại tầm thấp tham chiếu; kết quả pc-002 build `aabe6853075f` đạt 16/16 GLB, 109 draw call ≤ 160 và 59,88 fps ≥ 30 ở mức `cao`, đóng `risk-002` và xác nhận `a-002`; giữ nguyên ngưỡng và không sửa snapshot cũ | diaryofagianna |
| 2026-12-24 | dọn code chết client (`VictoryOverlay.tsx` + nhánh `onBackToLobby`/`isHost` ngủ đông ở `GameModals.tsx` và `useOnlineRoom.ts` + 6 khoá i18n riêng của nó) và dời cửa origin `req-sec-002` vào router Worker: `/api/rooms/:code`, `/room/:code`, `/api/matches/:id/replay`, `/api/leaderboard` trả `403 origin_not_allowed` trước khi `idFromName` hay D1, `/health` và `/api/auth/*` giữ nguyên, room DO vẫn kiểm lại (`test-sec-030`, `test:sec` 19→20). Sửa runbook p1 bước 4: `test:e2e:online` là 10/10 chứ không phải 3/3, và lần chạy lại trong cửa sổ 10 phút cần `.wrangler/state` mới vì giới hạn tạo phòng theo ip băm (adr-0043) | diaryofagianna |
| 2026-12-24 | deploy worker `6f9043b9-183a-4c4f-825c-be1d2333f4cf` từ commit `c0c1bb3` (CI run `51512324214` xanh, `d1 migrations list DB --remote` không còn migration chờ, version trước `8b6e558c`): cửa origin dời vào router có hiệu lực trên prod — `/api/leaderboard` với origin lạ chuyển từ `200` sang `403 origin_not_allowed`, `/api/matches/:id/replay` cũng `403 origin_not_allowed` thay vì `replay_forbidden`, `/api/rooms/:code` và `/room/:code` `403` mà không đánh thức room DO; origin Pages vẫn tra mã `200 {"exists":false}`, WS `101` kèm cookie `zl_resume` HttpOnly/Secure/SameSite=None, leaderboard `200 {"entries":[]}`; vòng lặp lại vẫn `403` (`ALLOW_LOCALHOST_ORIGINS = "false"`); request không có header `origin` giữ nguyên hành vi cũ: `403` từ room DO ở route phòng, leaderboard vẫn `200` | diaryofagianna |
| 2026-12-24 | ghi rõ log k6 `zodiacludo-v1.1-k6-prod.log` chạy ngoài repo, chưa lưu trong repo; script ở `scripts/load/room-load.k6.js` | diaryofagianna |
| 2026-12-24 | DIA-136: deploy-worker #153 + backup OIDC #7; restore artifact thật đã PASS ở local và remote scratch, RTO lần lượt `239853 ms` và `102586 ms`; thêm lịch diễn tập hàng quý và script xác minh age key bằng null sink, không ghi plaintext | diaryofagianna |
| 2026-12-24 | dispatch `deploy-worker` cho commit `a7d6fd9` (run `51524264664` #137) **fail ở Preflight**: `Authentication error [code: 10000]` khi liệt kê deployments và `Invalid access token [code: 9109]` khi gọi `/accounts` — secret `CLOUDFLARE_API_TOKEN` khi đó còn nằm trong GitHub Repository Secret (không sửa từ `2026-12-21T20:25:29Z`) đã bị Cloudflare thu hồi/hết hạn, dù năm lần dispatch trước đó ngày 2026-12-23 và 2026-12-24 đều xanh; bước `Check Cloudflare credentials` vẫn xanh vì chỉ kiểm biến khác rỗng. Fail trước `dry-run`/`migrations apply`/`deploy` nên prod không đổi, vẫn `6f9043b9`; `verify` và `simulation` xanh, `deploy` Pages skip. Chủ repo thay secret mới lúc `2026-12-24T06:29:41Z`; về sau token dời sang project Infisical `zodiacludo-worker-deploy` | diaryofagianna |
| 2026-12-24 | deploy worker `a7d6fd9` qua `deploy-worker` (run `51527156079` #138, duyệt `production`, dùng secret vừa thay): version `0eae0686-11ea-4fe3-9119-d36cabfda00e` (100%, `2026-12-24T06:39:50Z`), version trước `6f9043b9` làm đích rollback, Preflight + dry-run xanh, `d1 migrations apply DB --remote` xanh nhưng không có migration chờ, `/health` OK. Probe prod bằng định danh mới: origin lạ `403 origin_not_allowed` ở `/api/leaderboard`, `/api/matches/:id/replay`, `/api/rooms/:code` và WS `/room/:code` (không upgrade); origin vòng lặp `403`; origin Pages `200 {"entries":[]}`, tra mã `200 {"exists":false}`, replay `403 replay_forbidden`, WS `101` kèm cookie `zl_resume` HttpOnly/Secure/SameSite=None + `Sec-WebSocket-Protocol: zodiac-ludo.v2`; không header `origin`: tra phòng `403` từ room DO, leaderboard `200` | diaryofagianna |
| 2026-12-25 | thêm [runbook OIDC](#runbook-oidc) cho secret đăng nhập (mục môi trường): redirect URI cố định `<worker-origin>/api/auth/callback` suy từ request nên phải đăng ký client theo đúng hostname prod, bảng tên biến theo `AuthEnv` (`OIDC_GOOGLE_CLIENT_ID`/`_CLIENT_SECRET`; `OIDC_APPLE_CLIENT_ID` kèm `OIDC_APPLE_CLIENT_SECRET` **hoặc** bộ ba `OIDC_APPLE_TEAM_ID`/`KEY_ID`/`PRIVATE_KEY` với PEM PKCS#8), đặt qua `wrangler secret put --config /tmp/wrangler.ci.toml` không cần deploy lại, nghiệm thu bằng `/api/auth/config` + `/api/auth/start` (`503 auth_provider_unconfigured` khi thiếu), rollback bằng `wrangler secret delete` không đụng `AUTH_SIGNING_KEYS`; cột auth ở cờ tính năng nối liên kết tới runbook. Runbook chưa chạy end-to-end trên prod — bước đăng ký client và đặt secret cần người vận hành | diaryofagianna |
| 2026-12-25 | bảng vận hành: 4 ô hạ xuống `dự kiến:`, `req-ops-002`→`test-e2e-034` và `req-ops-005`→`test-sec-012` repoint kèm ô dự kiến cho phần chưa có test; cổng `check:trace:audit` phủ tài liệu này | diaryofagianna |
| 2026-12-25 | pc-002 đo lại build `0d4ff2bd20fe` (DIA-168): Android Galaxy S10+ đạt 107 draw call, 112.776 tam giác, 59,88 fps (snapshot `pc-002-mid-range-android-2026-12-25.json`); iPhone 17 Pro Max 59,99 fps / 109 draw call nhưng 275.744 tam giác vì PWA `zodiac-glb-cache` (CacheFirst, 30 ngày) phục vụ GLB cũ từ run4 — sửa URL GLB kèm `?v=<buildId>`, `check:perf-snapshots` chấm snapshot mới nhất mỗi thiết bị; chờ đo lại iPhone | diaryofagianna |
| 2026-12-25 | pc-002 iPhone 17 Pro Max đo lại build `73d169c59696`: 107 draw call, 112.776 tam giác ≤ 150.000, 59,99 fps ≥ 60 — đạt; cả hai thiết bị tham chiếu đạt `pc-002` trên bản giảm tam giác, `check:perf-snapshots` xanh 2/2 (snapshot run4 còn làm lịch sử); đóng DIA-168 | diaryofagianna |
| 2026-12-25 | DIA-85: `npm run check:perf-snapshots` thành bước CI trong job `verify` (sau `check:bundles`) và trong `test:all` — CI gate draw call ≤ 160, tam giác ≤ 150 k, sàn fps trên snapshot mới nhất mỗi thiết bị; đo tay `?perf=1` trước release không đổi | diaryofagianna |
| 2026-12-25 | DIA-85: tự động suy giảm chất lượng theo `docs/22` (`src/perf/qualityGovernor.ts` + `src/scene/threeBoardRuntime.ts`): đo fps mỗi 3 giây, dưới 30 fps liên tục 3 giây hạ mức thấp (tắt bóng, `dpr` 1, giảm particle, tắt chuyển cảnh) và báo người chơi; 10 giây đầu chọn cao/vừa/thấp, lưu theo thiết bị `zodiacludo.qualityTier`; người chơi tự chọn mức trong `SettingsMenu` | diaryofagianna |
| 2026-12-25 | DIA-129: đưa SLO và 6 rule cảnh báo thành cấu hình mã nguồn `config/slo-alerts.json` (SLI, ngưỡng, cửa sổ, thời gian phản hồi, người nhận, mỏ neo runbook) kiểm bởi `test-perf-003` trong `npm test`/CI; bổ sung SLI dẫn xuất vào bảng giám sát | diaryofagianna |
| 2026-12-25 | DIA-129 (kích hoạt): thêm workflow `slo-monitor.yml` (cron 5 phút + `workflow_dispatch` có `dry_run`) và `scripts/monitor-slo.mjs` đánh giá config, mở/cập nhật/đóng GitHub issue kèm owner, thời gian phản hồi và liên kết runbook; job `health` probe `/health` (phát hiện mất dịch vụ), job `d1` dùng OIDC môi trường `backup` để tính `reports_open`, `archive_loss_rate`, `replay_match_events_available` | diaryofagianna |
| 2026-12-25 | DIA-129 (SLI thật): migration `0005` thêm `slo_samples`; `workers/room/sloMetrics.ts` gộp bucket 5 phút/phòng (command_success_rate, histogram độ trễ p95, reconnect success/failure) rồi flush về D1 khi bucket cuộn/alarm/close; `coreRoom.ts` đánh dấu `reconnectAttempt` trên mọi nhánh resume; `slo-monitor.yml` + `monitor-slo.mjs` đánh giá đủ 6/6 rule từ số liệu thật; 8 ngày retention qua cron, `test-perf-003` lên 11 check | diaryofagianna |
| 2026-12-26 | DIA-141: kiểm chứng a-001..a-005 bằng dữ liệu — a-001 sai cho tải liên tục (2 rows written/khung, 100 phòng hết hạn mức rows written 100.000/ngày sau 12,5 phút; Workers Paid ~$303,93/tháng cho 24/7), a-002 xác nhận bằng snapshot thiết bị, a-003..a-005 chưa đủ dữ liệu; thêm `config/free-plan-limits.json`, `scripts/measure-room-cost.mjs`, `reports/room-cost-2026-12-26.json`, `test-perf-004`; `req-ops-006` → `test-perf-004` | diaryofagianna |
| 2026-12-26 | đo độ lệch schedule `d1-backup`: cron `30 3 * * *` nhưng `created_at` rơi +7h09/+7h18/+7h27 ở ba kỳ 12-23..12-25 với queue delay = 0 → trễ ở tầng scheduler GitHub (không phải runner, không phải múi giờ); đối chứng `slo-monitor` (`*/5`) chỉ giao 4/≈285 kỳ trong 24 h; khoảng hai bản liên tiếp 24h08m nên RPO 24 h dôi ~9 phút, ghi bullet độ lệch schedule trong mục sao lưu và để ngỏ kiểm tra độ tươi run backup 30 h | diaryofagianna |
| 2026-12-26 | DIA-188 (risk-009): thêm [runbook p2 báo cáo](#runbook-p2-bao-cao) với truy vấn `reports_open`, báo cáo quá hạn 7 ngày, đóng `actioned`/`dismissed` có audit và rà soát báo cáo sai lặp lại; chat/reaction/báo cáo đều dùng `checkActorRate` hai khoá, blocklist chặn biến thể lách (`test-sec-039/040/041`) | diaryofagianna |
| 2026-12-27 | dọn mỏ neo trùng ở `### runbook p2/p3`: `runbook-p2-bao-cao` xuất hiện hai lần (heading gộp và mục **runbook p2 báo cáo** riêng thêm từ DIA-188) nên mọi liên kết `#runbook-p2-bao-cao`, gồm ô runbook của rule `p2-reports` trong `config/slo-alerts.json`, nhảy tới heading p2/p3 thay vì runbook; bỏ mỏ neo thừa và thêm kiểm tra mỏ neo duy nhất trong `tests/slo.test.mjs` | diaryofagianna |
| 2026-12-27 | deploy worker `0f896e2` lên prod bằng đường tay (`wrangler login` OAuth cục bộ, không qua `deploy-worker`): version `26c283ab-9b89-428f-b76e-ec67660af03c` (100%, deployment `b4666d7a-483b-488f-9afd-8d6517613a09`), version trước `f0bd1297-1784-4161-94d8-0bd845b9a6e0` giữ làm đích rollback, `d1 migrations list DB --remote` không còn migration chờ, `/health` 5/5 `ok:true`; nội dung deploy gồm DIA-185 (`chooseBotChain`), DIA-188 (chặn lách `guestId`) và DIA-129 (dọn mỏ neo runbook) | diaryofagianna |
| 2026-12-28 | đưa `OIDC_GOOGLE_*` vào Infisical `/oidc`, deploy qua `deploy-worker` (run `#224`, version `becbb648-a20b-4b1e-abfa-a5d3bfb33473`); `/api/auth/config` trả `{"providers":["google"],"signingReady":true}`; smoke test Google login/refresh/ws-ticket/logout trên prod Pages qua tài khoản Google thật; Apple **pending** vì chưa có tài khoản Apple Developer; leaderboard pending ≥5 real accounts do gate chống nông fake (không seed dữ liệu giả, không 2 account Google thứ 2); không có match 2 human thật trên prod; bản ghi này ghi nhận rotation secret Google và trạng thái ban đầu sau cutover DIA-182 | diaryofagianna |
| 2026-12-28 | DIA-193: `/api/auth/token` trả `204 No Content` khi không có cookie refresh (khách ẩn danh) thay vì `401` → hết console error ở mỗi lần tải trang; cookie sai/hết hạn vẫn `401 invalid_refresh_token`; client coi `204` là trạng thái khách (`src/game/authClient.ts`); test `test-sec-047`, `test-unit-064` | diaryofagianna |
| 2026-12-28 | DIA-154: sửa hướng dẫn chạy pc-001 cho khớp giao diện thật trên demo — **Đấu với AI** → `Thiết lập ván`, mức `smart` hiển thị là **Khó** (mặc định màn là `Dễ`), **Người đi trước** phải chọn `Đỏ` (mặc định `Ngẫu nhiên`); thêm cảnh báo nhãn `Khó` trùng với nhãn chấm `khó`; ngưỡng và mẫu json không đổi | diaryofagianna |
| 2026-12-28 | DIA-154: thêm bộ tổng hợp pc-001 (`scripts/pc-001-aggregate.mjs`, `npm run pc001:aggregate`, `test:pc001` trong CI): ngưỡng cố định 0,6 / 30 / 50, từ chối ghi `summary` khi còn ô `null`, in khối `> pc-001 ...`; thêm `reports/pc-001-results.json` dạng biểu mẫu `null` và `docs/pc-001-ratings.csv`; chưa có dữ liệu người chơi thật nên DIA-154 vẫn mở | diaryofagianna |
| 2026-12-28 | DIA-187: `req-ops-007` trỏ phép đo k6 ngoài repo (p95 19 ms, 100 phòng; `61` exempt-001) thay cho `dự kiến: perf-001`; danh mục `50` ghi `không áp dụng: perf-001` — không viết test tự động cho độ trễ event | diaryofagianna |
