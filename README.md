# Live Scores · Even G2 实时体育比分插件 & 看板小组件

专为 **Even Realities G2** 智能眼镜打造的 **0 费用、按开赛时间智能调度** 的体育实时比分应用，基于 ESPN 公开免费数据源 + Cloudflare Workers 免费边缘聚合层（同时支持前端直连 ESPN 兜底）。

## 默认关注列表（全部英文缩写 + F1 通用 3 字母车手代码）

- **NBA**：`BOS` (Celtics)、`SAS` (Spurs)
- **Soccer（自动覆盖联赛 + 欧冠/欧联 + 国内杯赛）**：`BVB` (Dortmund)、`ARS` (Arsenal)、`CHE` (Chelsea)、`BOU` (Bournemouth)、`SUN` (Sunderland)、`BAR` (Barcelona)
- **NFL**：`BAL` (Ravens)、`SEA` (Seahawks)、`SF` (49ers)、`WAS` (Commanders)
- **MLB**：`BOS` (Red Sox)、`LAD` (Dodgers)
- **F1**：整个 F1 赛季（FP / Sprint / Qual / Race，`VER` / `NOR` / `LEC` / `PIA` / `HAM` 等通用缩写）

## 智能开赛时间调度策略（`worker/src/scheduler.ts`）

每个体育项目独立运行一个状态机，不浪费上游调用：

- **LIVE（开赛前 5 分钟 → 状态确认为 FINAL）**：仅对该项目每 **30 秒** 拉取 `/scoreboard`（自动兼容加时赛、延长局、补时与红旗）
- **PRE（开赛前 5~30 分钟）**：每 **5 分钟** 检查一次
- **SLEEP（距开赛 > 30 分钟或已完赛）**：**0 次实时比分请求**，每 6 小时同步一次赛程
- **OFFSEASON（休赛期，如冬季 MLB / F1）**：**0 次实时比分请求**，每 12 小时查一次赛程

眼镜插件端还会根据 Worker 返回的 `nextPollSec` 自动调整轮询频率（直播中 `25s`、赛前 `120s`、休眠 `600s`），切后台自动暂停。

---

## 快速上线步骤（全免费、无需信用卡、无需本地装 Node.js）

### 方式一：纯云端部署（GitHub Actions 一键部署 Worker + 打包 `.ehpk`，推荐）

1. 在 GitHub 新建仓库 `even-g2-sports` 并推送本目录代码到 `main` 分支。
2. 前往 [Cloudflare Dashboard](https://dash.cloudflare.com/) 免费注册/登录：
   - 左侧 **Workers & Pages → Overview** 右侧复制你的 **Account ID**；
   - 点击右上角头像 → **My Profile → API Tokens → Create Token**，选择模板 **Edit Cloudflare Workers**，复制生成的 **API Token**；
   - （可选，推荐）左侧 **Storage & Databases → KV → Create a namespace**，新建 `SPORTS_KV`，复制其 **Namespace ID**（用于手机端改关注球队免重打包）。
3. 在 GitHub 仓库 **Settings → Secrets and variables → Actions** 中添加：
   - **Secrets**：`CLOUDFLARE_API_TOKEN`、`CLOUDFLARE_ACCOUNT_ID`
   - **Variables（可选）**：`SPORTS_KV_ID`（填入刚才的 KV ID）
4. 打开仓库 **Actions → Deploy Cloudflare Worker → Run workflow**，约 30 秒完成云端部署！在日志最后会看到你的 Worker 地址（如 `https://even-g2-sports.<你的子域>.workers.dev`）。
5. 用手机浏览器访问 `https://even-g2-sports.<你的子域>.workers.dev/feed` 确认能看到实时比分 JSON（如代理为黑名单模式打不开，加一条 `DOMAIN-SUFFIX,workers.dev` 走代理规则）。
6. 回到 GitHub 仓库 **Settings → Secrets and variables → Actions → Variables**，新增变量 `WORKER_URL` = 你的 Worker 地址，再运行 **Actions → Build Even G2 Package (.ehpk)**，即可在 Artifacts 下载 `live-scores.ehpk` 和 `icon.png` 上传到 Even Hub Beta 通道安装！

---

### 方式二：本地命令行部署（如本地已装 Node.js v20+）

#### 1. 安装依赖 & 本地验证
```bash
npm install
npm run gen-icon
npm run fetch-fallback
npm run validate
```

#### 2. 部署免费 Cloudflare Worker（实时小组件聚合层）
```bash
npx wrangler login
npx wrangler kv namespace create SPORTS_KV
# 将终端输出的 id 填入 worker/wrangler.toml 取消注释 [[kv_namespaces]]
npm run worker:deploy
```

#### 3. 一键写入 Worker 地址并打包 `.ehpk`
```bash
python3 scripts/configure_worker.py https://even-g2-sports.<你的子域>.workers.dev
npm run validate
npm run build
npm run pack
```

#### 4. 本地扫码预览 / 个人 Beta 通道安装
```bash
npm run dev
npx evenhub qr --url http://<你的电脑局域网IP>:5174/

npx evenhub login
npx evenhub create live-scores.ehpk --name "Live Scores" --tagline "NBA Soccer NFL MLB F1 Live" --icon icon.png
npx evenhub testers add <你的Even账号邮箱>
npx evenhub promote 1.0.0 --to beta
```
