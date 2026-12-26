# Bloom「搭子」本机封闭验证服务 (`server/dazi`)

> **仅用于本机开发与封闭联调验证，严禁部署至公网。**
>
> - 默认仅监听 loopback（`127.0.0.1`），拒绝非回环地址。
> - 不记录任何请求详情、请求体、查询参数或明文令牌。
> - 数据库仅保存身份码与邀请令牌的 SHA-256 摘要，不接受客户端自报身份或付费状态。
> - 仅在开发者本机生成随机测试身份码，不接真实云服务、支付或邮件/短信发送。

## 邮箱账号模式

[开发版账号小窝与消息](../../docs/dazi/16-M5-M7账号小窝与消息.md)使用独立账号服务。开启远程通知后会保存推送令牌并连接 Expo 推送服务。下方身份码流程仅供旧版联调。

V3 邮箱新账号默认为免费。创建、加入、互动、发布、同步、匹配和接续均需服务端 Pro。使用 `seed-fixture --alice-tier free` 可验证到期后的隐私管理，使用 `--alice-tier pro` 验证正常业务。以下 V1/V2 身份码规则仅用于旧版回归，不能用于公开会员授权。

## 环境要求

- Node.js 22+（内置 `node:sqlite` 与 `node:http`）
- 仓库已安装的 `tsx` 与 `typescript`

## 1. 生成随机测试身份码

确保与服务端使用同一个 `--db` 路径（默认指向系统临时目录中的 `bloom-dazi-dev.sqlite`）：

```bash
# 生成免费测试身份
npx tsx server/dazi/cli.ts issue-user --db /tmp/bloom-dazi-dev.sqlite

# 仅测试用：生成 Pro 测试身份
npx tsx server/dazi/cli.ts issue-user --db /tmp/bloom-dazi-dev.sqlite --pro
```

身份额度说明：

- **V2「搭子小窝」（`/v2/dazi`）**：
  - 免费身份与 Pro 身份均可自由建窝与加窝（服务防滥用上限：单账号同时最多参与 10 个小窝、单窝最多 8 人）；
  - **跨组分享差异**：免费身份的同一本机项目同一时间只能分享到 1 个小窝；Pro 测试身份可将同一本机项目同时分享到多个小窝（每窝独立设置可见范围）。
- **V1 封闭验证（`/v1/dazi`，保留旧规则）**：
  - 免费身份最多同时创建 1 队、每队最多 3 席；Pro 测试身份最多同时创建 5 队、每队最多 8 席。

命令会在标准输出打印一次性的 `token`（以及非敏感随机 `subject`）。数据库仅保存 `token` 的 SHA-256 摘要，请将 `token` 仅保存在测试客户端内存中。

## 2. 启动本机 HTTP 服务

```bash
npx tsx server/dazi/cli.ts serve --db /tmp/bloom-dazi-dev.sqlite --port 8787
```

- 仅监听 `http://127.0.0.1:8787`
- 接口地址：
  - V2「搭子小窝」：`POST http://127.0.0.1:8787/v2/dazi`
  - V1 封闭验证（保留兼容）：`POST http://127.0.0.1:8787/v1/dazi`
- 可选 `--db :memory:` 使用纯内存临时库（此时需通过测试或同一进程注入身份）。

## 3. 客户端接入配置

在启动 Expo / 客户端联调前设置环境变量（新客户端「搭子小窝」会去除末尾斜杠并拼接 `/v2/dazi`；旧版 V1 验证模块拼接 `/v1/dazi`）：

```bash
EXPO_PUBLIC_DAZI_URL=http://127.0.0.1:8787
```

注意：

- iOS 模拟器可直接访问 `http://127.0.0.1:8787`。
- Android 模拟器访问宿主机回环服务通常需先执行 `adb reverse tcp:8787 tcp:8787` 后使用 `http://127.0.0.1:8787`（服务端仍只绑定 loopback）。
- 默认未配置 `EXPO_PUBLIC_DAZI_URL` 时客户端不联网。

## 4. 运行测试与类型检查

```bash
# V2 搭子小窝 HTTP/SQLite 联调测试（node:test + tsx）
npx tsx --test server/dazi/nest.test.ts

# 全部服务端测试（V1 + V2）
npx tsx --test server/dazi/*.test.ts

# 独立 TypeScript 类型检查
npx tsc -p server/dazi/tsconfig.json
```

## 5. 共用规则说明

- V2「搭子小窝」静态导入共享协议 `src/domain/dazi/nest.ts`（含 `encouragements`、`ShareInfo`、`NestRequest`、`NestReply` 等）。
- V1 保留兼容：服务端校验与时间窗判定直接静态导入共享纯函数模块 `src/domain/dazi/rules.ts`（含 `validatePlan`、`validateProgress`、`canSubmit`、`phaseAt` 等）。
