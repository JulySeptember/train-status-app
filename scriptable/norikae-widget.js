// NORIKAE AI（非公式）の運行情報ウィジェット
// アプリ内で実行: 路線の登録とプレビュー / ウィジェット: 登録した路線の運行情報を表示

const BASE_URL = "https://d2ck0n8si4rgsn.cloudfront.net";
const REFRESH_MINUTES = 10;

// 判定は Web 版のホーム（frontend/src/pages/Home.tsx）と同じ
const NORMAL_WORDS = ["遅延はありません", "平常"];
const OUT_OF_HOURS_PREFIXES = ["ただいまの時間は運行を終了", "情報提供時間は"];

const COLOR = {
  bg: Color.dynamic(new Color("#ffffff"), new Color("#1c1c1e")),
  text: Color.dynamic(new Color("#111111"), new Color("#f5f5f5")),
  sub: Color.dynamic(new Color("#6b7280"), new Color("#9ca3af")),
  ok: Color.dynamic(new Color("#15803d"), new Color("#4ade80")),
  bad: Color.dynamic(new Color("#c2410c"), new Color("#fb923c")),
};

const fm = FileManager.local();
const LINES_FILE = fm.joinPath(fm.documentsDirectory(), "norikae-lines.json");
const CACHE_FILE = fm.joinPath(fm.documentsDirectory(), "norikae-status.json");

function readJSON(path, fallback) {
  try {
    return fm.fileExists(path) ? JSON.parse(fm.readString(path)) : fallback;
  } catch {
    return fallback;
  }
}

function writeJSON(path, value) {
  fm.writeString(path, JSON.stringify(value));
}

async function getJSON(path) {
  const req = new Request(BASE_URL + path);
  req.timeoutInterval = 15;
  const body = await req.loadJSON();
  if (req.response.statusCode !== 200 || !Array.isArray(body)) {
    throw new Error(`取得に失敗しました（${req.response.statusCode}）`);
  }
  return body;
}

// 取得できなければ、前回の結果を stale: true で返す
async function loadStatus() {
  try {
    const data = { at: Date.now(), items: await getJSON("/api/status") };
    writeJSON(CACHE_FILE, data);
    return { ...data, stale: false };
  } catch {
    const cached = readJSON(CACHE_FILE, null);
    return cached ? { ...cached, stale: true } : null;
  }
}

// level: bad（遅れなど）/ ok（平常）/ none（情報なし・運行時間外）
function judge(item) {
  if (!item) return { level: "none", label: "情報なし", text: "運行情報がありません" };
  const text = item.status.trim();
  if (item.unavailable) return { level: "none", label: "取得不可", text };
  if (OUT_OF_HOURS_PREFIXES.some((p) => text.startsWith(p))) {
    return { level: "none", label: "時間外", text };
  }
  if (text === "" || NORMAL_WORDS.some((w) => text.includes(w))) {
    return { level: "ok", label: "平常", text: "平常運転" };
  }
  return { level: "bad", label: "遅れなど", text };
}

// 遅れのある路線を先に、それ以外は登録した順に並べる
function buildRows(lines, status) {
  const byId = new Map(status.items.map((s) => [s.railwayId, s]));
  const rows = lines.map((line) => ({ line, ...judge(byId.get(line.id)) }));
  return [
    ...rows.filter((r) => r.level === "bad"),
    ...rows.filter((r) => r.level !== "bad"),
  ];
}

function levelColor(level) {
  return level === "bad" ? COLOR.bad : level === "ok" ? COLOR.ok : COLOR.sub;
}

function timeText(ms) {
  const f = new DateFormatter();
  f.dateFormat = "H:mm";
  return f.string(new Date(ms));
}

function addText(parent, text, font, color, lineLimit = 1) {
  const t = parent.addText(text);
  t.font = font;
  if (color) t.textColor = color;
  t.lineLimit = lineLimit;
  return t;
}

function addBadge(parent, line, size) {
  const badge = parent.addStack();
  badge.size = new Size(size, size);
  badge.cornerRadius = size / 4;
  badge.backgroundColor = new Color(line.color || "#6b7280");
  badge.centerAlignContent();
  const t = addText(
    badge,
    line.lineCode || line.name.slice(0, 1),
    Font.boldSystemFont(size * 0.5),
    Color.white(),
  );
  t.minimumScaleFactor = 0.5;
}

function addRow(widget, row, small) {
  const stack = widget.addStack();
  stack.centerAlignContent();
  stack.spacing = 6;
  addBadge(stack, row.line, small ? 18 : 24);

  if (small) {
    const name = addText(stack, row.line.name, Font.mediumSystemFont(12), COLOR.text);
    name.minimumScaleFactor = 0.7;
    stack.addSpacer();
    addText(stack, row.label, Font.semiboldSystemFont(10), levelColor(row.level));
    return;
  }

  // 小サイズは iOS の制限で行ごとのリンクを持てない
  stack.url = `${BASE_URL}/routes/${encodeURIComponent(row.line.id)}`;
  const body = stack.addStack();
  body.layoutVertically();
  addText(body, row.line.name, Font.semiboldSystemFont(12), COLOR.text);
  addText(body, row.text, Font.systemFont(10), levelColor(row.level));
  stack.addSpacer();
}

function messageWidget(text) {
  const w = new ListWidget();
  addText(w, text, Font.systemFont(12), null, 4);
  return w;
}

// ロック画面（長方形・円形・時計の上の1行）。
// 取得できなかったときは、前回の結果が今の状況に見えないように、その時刻を添える
function lockWidget(rows, status, family) {
  const w = new ListWidget();
  const bad = rows.filter((r) => r.level === "bad");
  const unknown = rows.filter((r) => r.level === "none");
  const summary =
    bad.length > 0
      ? `遅れなど ${bad.length}路線`
      : unknown.length > 0
        ? `情報なし ${unknown.length}路線`
        : "すべて平常";
  const at = status.stale ? `${timeText(status.at)}時点 ` : "";

  if (family === "accessoryCircular") {
    w.addAccessoryWidgetBackground = true;
    const mark = bad.length > 0 ? `${bad.length}` : unknown.length > 0 || status.stale ? "−" : "✓";
    addText(w, mark, Font.boldSystemFont(20)).centerAlignText();
    const label = status.stale ? timeText(status.at) : bad.length > 0 ? "遅れ" : "運行";
    addText(w, label, Font.systemFont(9)).centerAlignText();
  } else if (family === "accessoryInline") {
    const text = bad.length === 1 ? `${bad[0].line.name} 遅れなど` : summary;
    addText(w, at + text, Font.systemFont(12));
  } else {
    addText(w, at + summary, Font.boldSystemFont(13));
    for (const r of (bad.length > 0 ? bad : rows).slice(0, 2)) {
      addText(w, `${r.line.name} ${r.label}`, Font.systemFont(11));
    }
  }
  return w;
}

function homeWidget(rows, status, family) {
  const w = new ListWidget();
  w.backgroundColor = COLOR.bg;
  w.setPadding(12, 12, 12, 12);

  const small = family === "small";
  const limit = { small: 4, medium: 3, large: 8, extraLarge: 8 }[family] || 3;

  const head = w.addStack();
  head.centerAlignContent();
  addText(head, "運行情報", Font.boldSystemFont(12), COLOR.text);
  head.addSpacer();
  const rest = rows.length - limit;
  const time = `${timeText(status.at)}${status.stale ? " 更新失敗" : ""}`;
  addText(
    head,
    rest > 0 ? `ほか${rest}・${time}` : time,
    Font.systemFont(9),
    status.stale ? COLOR.bad : COLOR.sub,
  );
  w.addSpacer(8);

  rows.slice(0, limit).forEach((row, i) => {
    if (i > 0) w.addSpacer(6);
    addRow(w, row, small);
  });
  w.addSpacer();
  return w;
}

async function createWidget(family) {
  const lines = readJSON(LINES_FILE, []);
  let w;
  if (lines.length === 0) {
    w = messageWidget("Scriptable でこのスクリプトを実行して、路線を登録してください");
  } else {
    const status = await loadStatus();
    if (!status) {
      w = messageWidget("運行情報を取得できませんでした");
    } else {
      const rows = buildRows(lines, status);
      w = family.startsWith("accessory")
        ? lockWidget(rows, status, family)
        : homeWidget(rows, status, family);
    }
  }
  if (lines.length > 0) w.url = BASE_URL;
  w.refreshAfterDate = new Date(Date.now() + REFRESH_MINUTES * 60 * 1000);
  return w;
}

// 路線の一覧を出し、タップで登録・解除する。閉じると終わる
async function editLines() {
  const railways = await getJSON("/api/routes");
  let lines = readJSON(LINES_FILE, []);
  const table = new UITable();
  table.showSeparators = true;

  const render = () => {
    table.removeAllRows();
    let operator = null;
    for (const r of railways) {
      if (r.operatorName !== operator) {
        operator = r.operatorName;
        const header = new UITableRow();
        header.isHeader = true;
        header.addText(operator || "その他");
        table.addRow(header);
      }
      const selected = lines.some((l) => l.id === r.id);
      const row = new UITableRow();
      row.dismissOnSelect = false;
      row.addText(`${selected ? "✅" : "⬜️"}  ${r.name}`);
      row.onSelect = () => {
        lines = selected
          ? lines.filter((l) => l.id !== r.id)
          : [...lines, { id: r.id, name: r.name, lineCode: r.lineCode, color: r.color }];
        writeJSON(LINES_FILE, lines);
        render();
        table.reload();
      };
      table.addRow(row);
    }
  };

  render();
  await table.present();
}

async function menu() {
  const alert = new Alert();
  alert.title = "運行情報ウィジェット";
  alert.message = `登録中: ${readJSON(LINES_FILE, []).length}路線`;
  alert.addAction("路線を登録・解除");
  alert.addAction("プレビュー（小）");
  alert.addAction("プレビュー（中）");
  alert.addAction("プレビュー（大）");
  alert.addCancelAction("閉じる");

  const choice = await alert.presentSheet();
  if (choice === 0) {
    await editLines();
  } else if (choice > 0) {
    const family = ["small", "medium", "large"][choice - 1];
    const w = await createWidget(family);
    if (family === "small") await w.presentSmall();
    if (family === "medium") await w.presentMedium();
    if (family === "large") await w.presentLarge();
  }
}

if (config.runsInWidget || config.runsInAccessoryWidget) {
  Script.setWidget(await createWidget(config.widgetFamily || "medium"));
} else {
  try {
    await menu();
  } catch (e) {
    const alert = new Alert();
    alert.title = "エラー";
    alert.message = String(e.message || e);
    alert.addCancelAction("閉じる");
    await alert.present();
  }
}
Script.complete();
