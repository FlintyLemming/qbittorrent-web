# qbittorrent-web 设计说明

A WebUI for qBittorrent (Web API v2, qBittorrent 4.6 – 5.3: Web API 2.9 – 2.16) with the look and feel of
[openlist-web](../../openlist-web) — same author, same stack, same design tokens. This document is the contract every
part of the app is built against. Read it whole before writing code.

## 1. Stack and commands

- SolidJS 1.9 + TypeScript (strict) + Vite 8, no UI framework. Plain CSS with design tokens (`src/styles/tokens.css`).
- `pnpm dev` proxies `/api` to a real qBittorrent (`QBT_BACKEND`, default `http://localhost:8080`);
  `pnpm dev:mock` serves a simulated qBittorrent from `mock/server.ts` (default login `admin` / `adminadmin`).
- `pnpm typecheck`, `pnpm test` (vitest + jsdom + @solidjs/testing-library), `pnpm build` → `dist/public/`,
  `pnpm package` → zip for qBittorrent's "Use alternative WebUI" option.
- Path alias `~/` = `src/`. Tests in `tests/<area>/*.test.ts(x)`.

## 2. Visual language (copy openlist-web, do not invent)

openlist-web is a Synology-DSM-like file manager: white canvas, light grey-blue side panels, 13px text, 28px rows,
46px top bar with underlined tabs, 42px toolbars of bordered 28px buttons (one blue primary on the left), a 28px status
bar at the bottom, small radii (3–6px), thin separators, blue `#057feb` accent, full dark theme through tokens.
Reference screenshots: `../openlist-web/docs/screenshots/*.png` (transfer-tasks.png is the closest to the torrents page;
manage-settings.png to the settings page; mobile-*.png for phones). Reference source: `../openlist-web/src/`.

Rules:
- Only colours from tokens (`var(--blue)`, `--t1/t2/t3`, `--line`, `--line2`, `--row-line`, `--panel`, `--head`,
  `--sel`, `--sel-text`, `--hover`, `--ok`, `--danger`, `--warn`, `--teal`, `--track`…). Every screen must work in
  `[data-theme="dark"]` — never hard-code `#fff`/`#000` except text on a filled `--blue-fill`/`--danger-fill`.
- Sizes from tokens: `--h-top`, `--h-tool`, `--h-row`, `--h-ctl`, `--radius*`. Numbers use `font-variant-numeric:
  tabular-nums`.
- Narrow screens (`narrow()` from `~/state/viewport`, CSS `@media (max-width: 767.98px)`) get a phone layout: side
  panels become a `Drawer`, menus become bottom sheets (`openSheet`), tables become compact rows, controls ≥ 36px on
  coarse pointers. Put a feature's phone rules at the end of that feature's own CSS file.
- Keyboard and screen readers: real buttons, `aria-label`s on icon buttons, focus returns after dialogs, Escape closes.
- Chinese is the primary language; write natural, concise zh-CN (界面用语参考 qBittorrent 官方中文翻译), and English.
- No external network resources (fonts, CDNs, images): qBittorrent serves the WebUI under a strict CSP. No `eval`.

## 3. Shared foundation (read-only for feature work)

Only the integrator edits these. If you need something they lack, build it inside your own folder.

| Module | What it gives |
|---|---|
| `src/api/http.ts` | `getJSON/getText/post/postJSON/postForm/postBlob`, `ApiError {status}` (0 = unreachable), `apiUrl()` |
| `src/api/*.ts` (`app`, `auth`, `sync`, `torrents`, `transfer`, `log`, `rss`, `search`), `src/api/index.ts` (`import * as api`) | every Web API v2 call, version-aware (`api/version.ts`: `apiAtLeast('2.11.0')`, `usesStop()`) |
| `src/api/types.ts` | `Torrent`, `TorrentState`, `ServerState`, `Category`, `TorrentProperties`, `Tracker`, `Peer`, `TorrentFile`, `WebSeed`, `LogEntry`, `RssFolder/RssFeed/RssArticle/RssRule`, `SearchPlugin/SearchResult`… |
| `src/state/sync.ts` | live store from `sync/maindata`: `sync.torrents[hash]`, `sync.categories`, `sync.tags`, `sync.trackers` (url → hashes, `sync.hasTrackerMap`), `sync.server` (ServerState), `sync.ready`, `sync.offline`; `torrentList()`, `categoryList()`, `tagList()`, `torrentByHash()`; **`syncNow()` after every change you make**. Paused states arrive normalised to `stoppedDL/stoppedUP`. |
| `src/state/session.ts` | `auth()`, `appVersion()`, `webapiVersion()`, `username()`, `signOut()` |
| `src/state/qbprefs.ts` | server preferences: `loadQbPrefs()`, `qbPrefs()`, `pref(key, fallback)`, `saveQbPrefs(changed)` |
| `src/state/router.ts` | hash routes `#/`, `#/settings/<group>`, `#/log/<view>`, `#/rss/<view>`, `#/search/<view>`: `route()` → `{name, sub, query}`, `navigate()`, `navigateGuarded()`, `hrefFor()`, `setLeaveGuard()` |
| `src/state/persist.ts` | `persisted(key, fallback, valid?, legacyKey?)` → localStorage-backed signal (`qbw.<key>`; `legacyKey` migrates an old key once): column layouts, sorts, panel sizes, filters. Keys: `<part>.<view>.<prop>` in full words (`rss.tree.width`, `search.results.sort`) |
| `src/state/poll.ts` | `startPolling(run, everyMs, {allowed})` → stop fn (pauses in background tabs) |
| `src/state/viewport.ts`, `theme.ts` | `narrow()`; theme |
| `src/lib/format.ts` | `formatSize` (IEC), `formatSpeed`, `formatLimit`, `formatEta`, `formatDuration`, `formatRatio`, `formatPercent`, `formatDate`, `formatDateTime`, `formatPeers`, `parseSize` |
| `src/lib/torrent.ts` | `stateInfo(state)` → `{phase, key}` (label: `t('state.'+key)`), `STATUS_FILTERS`, `matchesStatus`, `tagList`, `trackerHost`, `inCategory`, `isStopped`… |
| `src/lib/selection.ts` | Explorer-style selection reducer (`reduceSel`, `pointerAction`, `selSummary`) |
| `src/lib/copytext.ts`, `storage.ts` | clipboard; safe localStorage JSON |
| `src/lib/errors.ts` | **`errorText(e)`** (the one way to word a failed request: unreachable / server's short message / HTTP status; never raw HTML or `bad_json`) and `reportError(e)` (error toast, silent on 403) |
| `src/lib/paths.ts` | server paths (POSIX or Windows): `sepOf`, `joinPath`, `baseName`, `splitForCompletion`, `completions`, `rememberPath`, `categorySavePath` |
| `src/lib/units.ts` | `durationLabels()` for `formatDuration` / `formatEta` in the current language |
| `src/lib/torrent.ts` (also) | `validTagName`, `splitTagInput` |
| `src/i18n/index.ts` | `t(key, params)` (typed keys, `{n|one|other}` plurals in English), `locale()` |
| `src/ui/*` | `Button`, `IconButton`, `Dialog`/`openModal`/`confirmDialog`/**`promptDialog({…, submit})`** (with `submit` the request runs inside the dialog and a failure stays in it), **`createSubmit` + `DialogFoot`** (busy/error footer for form dialogs), `Drawer`, `InfoBar`/`Spinner`/`Badge`/`ProgressBar`/`StatusDot` (`tone`), **`Counted`** (status-bar counts with bold numbers), **`LoadError`** (a view that failed to load), `TextInput`/`Select`/`Checkbox`/`Radio`/`Switch` (aria-label / aria-describedby / aria-invalid), **`PathInput`** (server path with completion, `mode`, `suggestions`), **`TagPicker`** (tag chips + new tags), `Icon`/`SvgIcon`, `openMenu`/`openMenuFrom`/`openSheet`/`closeMenu` + **`openContextMenu(e, items, {label})`** (the one way to open a context menu: sheet on phones and touch, menu at the pointer, keyboard-highlighted from the Menu key) + `MenuItem` (`shortcut` hint), `Segmented`, `Tabs` (`panel` → aria-controls), `Splitter`, `SearchBox`, `toast.{info,success,error}`, `VirtualList` (api `el`), **`DataTable`** (the one table look: sortable/resizable header, `Column.header` slot, virtual rows memoised per index, selection classes, `multiselectable`) + `nextSort` |
| `src/styles/*.css` (all but the feature files below) | tokens, base, components (`.btn`, `.seg` + `.n`, `.input`, `.select`, `.ck/.rd/.sw`), controls (`[aria-invalid]` fields, `[aria-pressed]` toggle buttons, `.counted`, `.dlg-foot-msg`, `.path-*`, `.tag-picker`, `.chip`), overlay (dialogs `.dlg*`, menus, toasts), shell, layout (`.side`, `.ti`, `.stat`, `.empty*`, `.splitter`, `.tabs`), table (`.ft-*`, `.dt`), toolbar (`.bar2`, `.vsep`, `.search`, `.dlg-cap`), manage (`.mg*` page shell, cards, forms), touch, mobile |

`MenuItem` has no sub-menus: where qBittorrent nests (Category ▸, Tags ▸, Queue ▸, Copy ▸) use a dialog or flatten
with separators. A missing icon: draw it with `SvgIcon` (16-unit viewBox, stroke `currentColor`) in your own module.

## 4. Ownership

Each part has its own files; never edit another part's files or the shared foundation. Strings go in your own
`src/i18n/zh-CN.<part>.ts` + `en.<part>.ts` (same keys, prefixed `<part>.`), styles in `src/styles/<part>.css`.

| Part | Files |
|---|---|
| torrents | `src/pages/torrents/*.ts(x)` except `actions.ts`; `src/styles/torrents.css`; `i18n/*.torrents.ts`; `tests/torrents/` |
| actions | `src/pages/torrents/actions.ts`, `src/pages/torrents/dialogs/**`; `src/styles/dialogs.css`; `i18n/*.actions.ts`; `tests/actions/` |
| details | `src/pages/torrents/details/**`; `src/styles/details.css`; `i18n/*.details.ts`; `tests/details/` |
| settings | `src/pages/settings/**`; `src/styles/settings.css`; `i18n/*.settings.ts`; `tests/settings/` |
| log | `src/pages/log/**`; `src/styles/log.css`; `i18n/*.log.ts`; `tests/log/` |
| rss | `src/pages/rss/**`; `src/styles/rss.css`; `i18n/*.rss.ts`; `tests/rss/` |
| search | `src/pages/search/**`; `src/styles/search.css`; `i18n/*.search.ts`; `tests/search/` |
| mock | `mock/**`; `tests/mock/` |

Cross-part imports allowed only through these entry points (their signatures are fixed; the stubs already exist):
- `src/pages/torrents/actions.ts` — `openAddDialog({urls?, files?})`, `confirmDelete(hashes)`, `startTorrents(hashes)`,
  `stopTorrents(hashes)`, `torrentMenu(hashes): MenuItem[]`, `openCategoryDialog(name?)`,
  `confirmRemoveCategories(names)`, `openCreateTagDialog()`, `confirmDeleteTags(names)`,
  `openGlobalLimitDialog('dl'|'ul')`, `toggleAltSpeed()`. The actions part may add exports but never change these.
- `src/pages/torrents/details/DetailsPanel.tsx` — `DetailsPanel(props: { hash: string; onClose?: () => void })`.
- Pages: `default export` of `TorrentsPage()`, `SettingsPage({sub})`, `LogPage({sub})`, `RssPage({sub})`, `SearchPage({sub})`.

## 5. Parts

### 5.1 torrents — the main page (`#/`)
Model: openlist-web's transfer page (`../openlist-web/src/pages/transfer/*`, `styles/transfer.css`, screenshot
transfer-tasks.png) and file table.
- Layout: left `.side` panel (≈210px, resizable with `Splitter`, width persisted) | main column: toolbar (`.bar2`, 42px),
  the torrent `DataTable`, an optional bottom details split (`Splitter` 'y', height persisted, toggle on the toolbar,
  shows `DetailsPanel` for the cursor/last-clicked torrent), and the `.stat` status bar.
- Side panel sections with `.tr-sh`-style headings (collapsible, state persisted), items `.ti` with icon, label, count:
  **状态** (all `STATUS_FILTERS`, with counts), **分类** (全部 / 未分类 / each category, subcategory tree when
  `sync.server.use_subcategories`), **标签** (全部 / 无标签 / each tag), **跟踪器** (全部 / 无跟踪器 / by host; from
  `sync.trackers` when `hasTrackerMap`, else from each torrent's `tracker`). Right-click (and a `⋯` button on touch) on
  category/tag items: new / edit / remove / remove unused, start / stop the torrents in it (via actions.ts).
- Filters combine (status ∧ category ∧ tag ∧ tracker ∧ name text); persisted.
- Toolbar: primary `添加` (opens `openAddDialog()`; caret menu: 添加种子链接 / 添加种子文件), `开始`, `停止`, `删除`,
  `更多 ▾` (`torrentMenu(selected)`), spacer, `SearchBox` (filter by name), column chooser (menu of checkable columns
  + 恢复默认), details toggle. Disabled states follow the selection.
- Table columns (id → field): name (state icon tinted by phase + name), size, total_size, progress (bar + %), state,
  num_seeds `seeds (swarm)`, num_leechs, dlspeed, upspeed, eta, ratio, category, tags (chips), added_on,
  completion_on, tracker (host), dl_limit, up_limit, downloaded, uploaded, downloaded_session, uploaded_session,
  amount_left, time_active, save_path, completed, ratio_limit, seen_complete, last_activity, availability, priority
  (queue position, `*` when not queued), popularity (if present), reannounce, infohash_v1, infohash_v2. Default
  visible: name, size, progress, state, seeds, peers, dlspeed, upspeed, eta, ratio, category, tags, added_on. Visible
  set, order, widths and sort are persisted. Stable sort with name as tie-breaker.
- Selection like openlist (click, Ctrl/⌘, Shift, Ctrl+A, arrows; checkbox column), right-click = `torrentMenu`,
  double-click/Enter = open details, Delete = `confirmDelete`. Prune selection when torrents disappear.
- Status bar: count / selection summary on the left; right: connection status (dot + text), DHT nodes, free space,
  `↓ speed (limit)` and `↑ speed (limit)` (click → `openGlobalLimitDialog`), alternative-speed toggle (turtle icon,
  blue when on → `toggleAltSpeed()`).
- Empty states: no torrents (art + 添加种子), nothing matches (清除筛选), not ready (spinner), offline (InfoBar).
- Drop `.torrent` files anywhere on the page → `openAddDialog({files})`; paste text with magnet/URLs outside inputs →
  `openAddDialog({urls})`.
- Phone: side panel in a `Drawer` (toolbar menu button), two-line rows (name; progress bar; state · speed · ETA),
  long-press multi-select with a selection bar, details as a full-screen drawer, actions in a sheet.

### 5.2 actions — every change to torrents (`actions.ts`, `dialogs/`)
Model: openlist-web's NewDownloadDialog / file dialogs, `styles/transfer-forms.css`, `ops.css`.
- `torrentMenu(hashes)`: 开始, 停止, 强制开始 (checked when all are), — 删除…, — 设置保存位置…, 重命名… (single),
  设置分类… , 设置标签…, — 自动管理 (checked), 限制下载速度…, 限制上传速度…, 限制分享率…, — 超级做种 (when
  complete), 按顺序下载 (checked), 先下载首尾文件块 (checked), — 强制重新校验, 强制重新汇报, — queue moves (移至顶部 /
  上移 / 下移 / 移至底部, only when `sync.server.queueing`), — 复制名称, 复制哈希 (v1/v2), 复制磁力链接, 导出 .torrent.
  Multi-selection everywhere it makes sense.
- Add dialog: links textarea (magnet / http(s) / info-hash, one per line) and .torrent files (picker + drop; show name
  and size, parsed client-side — openlist-web has `lib/bencode.ts`), options: 自动管理 (default `pref('auto_tmm_enabled')`),
  保存路径 (default category's path or `pref('save_path')`; disabled under auto management), 分类 (select + create),
  标签 (multi), 重命名 (single), 内容布局 (`pref('torrent_content_layout')`), 停止条件, 添加后不开始
  (`add_stopped_enabled` / older `start_paused_enabled`), 跳过哈希校验, 按顺序下载, 先下载首尾文件块, 添加到队列顶部,
  limits (collapsible “更多选项”). Remember the last used choices sensibly. "Fails." → error in the dialog.
- Delete dialog (“同时删除文件”, remembered), location (path field; `api.app.directoryContent` completion on 5.0+),
  rename, set category (radio list + new), tags (tri-state checkboxes + new), share limits (global / unlimited / custom
  ratio, seeding minutes, inactive minutes → -2/-1/value), per-torrent speed limits (current values from
  `downloadLimits`/`uploadLimits`), global speed limits (normal and alternative; tells which is in force), category
  create/edit, tag create, removals with confirmation.
- Every action: `await api…; await syncNow()`; errors → `toast.error(t('common.failed', {msg}))`.

### 5.3 details — `DetailsPanel({hash})`
Model: openlist-web table look; tabs via `Tabs`.
- Tabs: 常规 / 跟踪器 / 用户 / HTTP 源 / 内容. Poll the visible tab only (`startPolling`, ≈ refresh interval), stop
  when hidden/unmounted, restart on hash change, cancel stale responses.
- 常规: pieces bar (from `pieceStates`, canvas or CSS, downloaded/downloading/missing colours), 传输 grid (time active,
  ETA, connections, downloaded / uploaded (session), seeds, peers, speeds (avg), ratio, reannounce, last seen
  complete, popularity) and 信息 grid (total size, pieces count × size (have), created by, added / completed / created
  on, info hash v1 / v2 (copyable), save path, download path, private, comment (links clickable, text only)).
- 跟踪器: DataTable (tier, URL, status text, peers, seeds, leeches, downloaded, message); DHT/PeX/LSD rows first;
  add (textarea), edit URL, remove, copy URL, reannounce.
- 用户: `sync/torrentPeers` with its own rid merge; country flag (emoji from code), IP:port, connection, flags
  (title = flags_desc), client, progress, speeds, downloaded / uploaded, relevance, files; add peers, ban (confirm),
  copy.
- HTTP 源: list; add / edit / remove when the API has them (4.6+).
- 内容: file tree from `torrents/files` paths (folders aggregate size, progress, priority “混合”), expand/collapse,
  checkbox = download or not (0 ↔ 1), priority select (不下载 / 普通 / 高 / 最高), rename file/folder, name filter.
  Waits for metadata (`has_metadata === false` → note).
- Phone: tabs scroll, tables become stacked rows; the panel is shown full-screen by the torrents page.

### 5.4 settings — `#/settings/<group>`
Model: openlist-web manage settings (`pages/manage/settings/*`, ManageSide, screenshot manage-settings.png).
- Side nav groups like qBittorrent's options: 行为 (behavior: log file…), 下载 (downloads), 连接 (connection),
  速度 (speed, incl. schedule of alternative limits), BitTorrent, RSS, Web UI, 高级 (advanced: libtorrent tuning).
  Phone: nav becomes a `Select` bar.
- Declarative field tables (key, label, kind: switch / number+unit / text / password / select / path / time / days,
  help, dependsOn) rendered into `.mg-card`s. Show only keys present in the loaded `qbPrefs()` (version tolerant).
- Dirty tracking against the loaded values; sticky save bar (保存更改 / 撤销); `saveQbPrefs(onlyChanged)`; leave guard
  via `setLeaveGuard` + confirm. Units: speed limits (`dl_limit`, `up_limit`, `alt_dl_limit`, `alt_up_limit`) are
  bytes/s in the API (0 = unlimited) and shown/edited in KiB/s as qBittorrent's own WebUI does (÷/× 1024); times in
  minutes or seconds per key. Validate ports and numbers.

### 5.5 log — `#/log/<view>`
- Views (`Tabs`): 常规日志 (`log/main`), 封禁 IP (`log/peers`), 统计 (from `sync.server`: all-time
  download/upload, global ratio, session waste, connected peers, cache and queue figures).
- Incremental polling by `last_known_id`, keep ≤ 10 000 rows, DataTable (time, type badge coloured by level,
  message), level filter (普通 / 信息 / 警告 / 严重, persisted), text filter, copy selected rows, clear view,
  follow-tail toggle.

### 5.6 rss — `#/rss` and `#/rss/rules`
- Feeds view: left tree (folders, feeds with unread counts, an “未读” node, error/loading marks), article list (title,
  date, read state), article view (title, date, author, link; description HTML sanitized with DOMPurify, links open in
  a new tab with `rel="noopener noreferrer"`, no remote images/iframes). Actions: 新建订阅, 新建文件夹, 刷新, 全部标为
  已读, 删除, 重命名/移动, 编辑 URL, 下载 (`openAddDialog({urls: torrentURL || link})`), 打开链接. Splitters persisted.
- Rules view: rule list (enabled checkbox) + editor (must contain / not contain, regex, episode filter, smart filter,
  affected feeds, ignore days, category, tags, save path, add stopped, content layout) with matching-articles preview;
  add / rename / delete. Write both `torrentParams` (API ≥ 2.9) and the legacy fields.
- When `rss_processing_enabled` / `rss_auto_downloading_enabled` are off, an InfoBar offers to turn them on.

### 5.7 search — `#/search` and `#/search/plugins`
- Search bar: pattern, category (from enabled plugins), plugin (全部 / 已启用 / one), 搜索 / 停止. Several searches as
  tabs (pattern + result count + close). Results DataTable (name → descrLink, size, seeders, leechers, engine,
  published), sort, filter (text, size range, min seeders), download (double-click / button →
  `openAddDialog({urls: fileUrl})`). Poll while running.
- Plugins view: table (name, version, url, enabled switch), install (URL), uninstall, update all. Explain when search
  is unavailable (no Python → 409 / errors).

### 5.8 mock — `mock/server.ts`
In-process Connect middleware (`createMockHandler()`), Node-only TypeScript, used by `pnpm dev:mock`. Emulates
qBittorrent 5.3 / Web API 2.16.2 by default (`QBT_MOCK_API=2.15.1` → 5.2, `2.11.2` → 5.0, `2.9.3` → 4.6: pause/resume,
paused* states, no tracker map). Cookie auth (admin / adminadmin; `QBT_SID_<port>` from 2.14, SID before; 403
without it; 5 wrong tries → banned). `sync/maindata` with true
rid-based diffs. ~30 realistic torrents (Linux ISOs, open datasets, public-domain films/music, Creative Commons media
— nothing infringing) in every state, categories (some nested), tags, several trackers, multi-file trees, web seeds,
peers; speeds and progress evolve over time; every action endpoint changes the state; preferences = a complete
default set of the emulated version with setPreferences; logs grow; RSS feeds/articles/rules; search plugins and fake results;
directory listing for path completion.

## 6. Conventions

- Version differences: branch on `apiAtLeast('x.y.z')` (src/api/version.ts) or send parameters older servers ignore.
  Ground truth is qBittorrent's `WebAPI_Changelog.md` and controllers at the matching release tag. Releases ↔ API:
  4.6 = 2.9.3, 5.0 = 2.11.2, 5.1 = 2.11.4, 5.2 = 2.15.1, 5.3 = 2.16.2.

- Side panels default to 210px. Sub-views of a page use the shared `Tabs` strip at the top (with icons).
- Strings: use `common.*` keys for words every part shares (取消, 关闭, 清除, 全选, 新名称, 复制失败, 处理中…); torrents
  are 种子 (never 任务), 跟踪器 (never Tracker), 停止/开始 (never 暂停/继续), 信息哈希值; in English torrents, categories and
  tags are *removed*, only files are *deleted*. Typographic quotes “ ” in both languages.

- CSS class prefixes per part: `tp-` torrents, `ta-` actions dialogs, `td-` details, `st-` settings, `lg-` log,
  `rs-` rss, `sr-` search. Reuse shared classes first.
- Persisted keys: `persisted('<part>.<name>', …)`.
- Never block the UI on a request without feedback: buttons disable while busy, `Spinner` for loads > 300ms.
- No `any`. Small pure helpers in `.ts` files with unit tests (filters, sorting, trees, merges, parsers).
- `pnpm typecheck` and `pnpm test` must pass for your files; other parts may be mid-work — fix only your own errors.
