'use strict';
// Hyper 상단 탭을 오른쪽 세로 세션 사이드바로 바꾼다.
// 세션 데이터는 Hyper Redux 상태(sessions, termGroups)를 그대로 읽고,
// 조작은 Hyper가 쓰는 액션과 rpc 이벤트로만 한다. Hyper 본체는 건드리지 않는다.
const {execFile} = require('child_process');
const fs = require('fs');
const path = require('path');
const os = require('os');

const DEFAULT_WIDTH = 220;
const MIN_WIDTH = 160;
const MAX_WIDTH = 480;
// 사이드바가 오른쪽이라 macOS 신호등 버튼은 터미널 위에 남는다. 그 자리에 창 드래그용 바를 둔다.
const TOP_BAR = 28;
const POLL_MS = 2000;
const LAYOUT_KEY = 'hyper-session-sidebar:layout';
const TOGGLE_EVENT = 'hyper-session-sidebar:toggle';
const NEXT_WAITING_EVENT = 'hyper-session-sidebar:next-waiting';
const ACCENT = '#CCFF00';
const AMBER = '#FFB020';
const RED = '#FF5A4F';
const SLEEP_AFTER_MS = 15 * 60 * 1000;
const USAGE_EVERY = 5; // 사용량은 조회 5번에 한 번(약 10초)

const REORDER = 'SESSION_SIDEBAR_REORDER';
const SET_META = 'SESSION_SIDEBAR_SET_META';
const SET_AGENT = 'SESSION_SIDEBAR_SET_AGENT';

// 에이전트 훅이 자기 tty에 쓰는 상태 시퀀스: ESC ] 7777 ; agent=<tool> ; state=<state> BEL
// 쓰는 쪽은 hooks/agent-state.sh. 새 도구는 AGENTS에 이름만 더하면 된다.
const AGENT_SEQ = /\x1b\]7777;agent=([\w.-]+);state=(\w+)\x07/g;
const AGENTS = {claude: 'Claude', codex: 'Codex'};
const AGENT_STATES = {
  running: {label: '실행 중', rank: 1, color: ACCENT},
  done: {label: '완료', rank: 2, color: null},
  waiting: {label: '입력 대기', rank: 3, color: AMBER}
};

// 10x10 픽셀 캐릭터. 상태마다 프레임 1~2장을 번갈아 보여 준다.
// o 몸통 e 눈 w 감은 눈 g 로봇 몸통 d 로봇 패널 n 안테나 l 포인트 색 q 대기 표시 z 잠
const PALETTE = {o: '#E8875F', e: '#2B1810', w: '#9C4A2E', g: '#C8CCD4', d: '#4A505C', n: '#8A909C', l: ACCENT, q: AMBER, z: '#8A909C'};
const CLAUDE_SIT = ['..........', '..........', '...oooo...', '..oooooo..', '..oeooeo..', '..oooooo..', '..oooooo..', '...oooo...', '...o..o...', '..........'];
const ROBOT_SIT = ['.....n....', '.....n....', '..gggggg..', '..glgglg..', '..gggggg..', '..gddddg..', '..gggggg..', '...g..g...', '...g..g...', '..........'];
const with_ = (base, rows) => base.map((r, i) => (rows[i] !== undefined ? rows[i] : r));
const SPRITES = {
  claude: {
    idle: [CLAUDE_SIT],
    running: [
      ['..........', '...oooo..l', '..oooooo..', '..oeooeo..', '..oooooo..', '..oooooo..', '...oooo...', '..o....o..', '..........', '..........'],
      with_(CLAUDE_SIT, {3: '..oooooo.l'})
    ],
    waiting: [
      with_(CLAUDE_SIT, {0: '.........q', 1: '.........q', 3: '..oooooo.o', 4: '..oeooeoo.'}),
      with_(CLAUDE_SIT, {1: '.........q', 2: '...oooo..q', 4: '..oeooeooo'})
    ],
    done: [
      with_(CLAUDE_SIT, {0: '.l......l.', 1: '.o......o.', 2: '.o.oooo.o.'}),
      ['..l....l..', '.o.oooo.o.', '..oooooo..', '..oeooeo..', '..oooooo..', '..oooooo..', '...oooo...', '..o....o..', '..........', '..........']
    ],
    sleep: [with_(CLAUDE_SIT, {0: '.......z..', 1: '......z...', 4: '..owoowo..'})]
  },
  codex: {
    idle: [ROBOT_SIT],
    running: [
      with_(ROBOT_SIT, {0: '.....l....', 5: '..gdldlg..', 7: '..g....g..', 8: '..g....g..'}),
      with_(ROBOT_SIT, {5: '..gldldg..'})
    ],
    waiting: [
      with_(ROBOT_SIT, {0: '.....q....', 3: '..glgglg.g', 4: '..gggggggg'}),
      with_(ROBOT_SIT, {4: '..gggggggg'})
    ],
    done: [
      with_(ROBOT_SIT, {0: '.l...n..l.', 1: '.g...n..g.', 2: '.gggggggg.'}),
      with_(ROBOT_SIT, {0: 'l....n...l', 1: '.g...n..g.', 2: '.gggggggg.'})
    ],
    sleep: [with_(ROBOT_SIT, {0: '.....n.z..', 1: '.....nz...', 3: '..gdggdg..'})]
  }
};

// 24px 그리드 stroke 아이콘
const ICONS = {
  terminal: 'M4 17l6-6-6-6M12 19h8',
  code: 'M16 18l6-6-6-6M8 6l-6 6 6 6',
  sparkle: 'M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z',
  server: 'M3 4h18v7H3zM3 13h18v7H3zM7 7.5h.01M7 16.5h.01',
  database: 'M4 6c0-1.7 3.6-3 8-3s8 1.3 8 3-3.6 3-8 3-8-1.3-8-3zM4 6v12c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3',
  globe: 'M12 3a9 9 0 1 0 0 18 9 9 0 1 0 0-18M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18',
  folder: 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z',
  box: 'M21 8l-9-5-9 5 9 5 9-5zM3 8v8l9 5 9-5V8M12 13v8',
  bolt: 'M13 2L3 14h9l-1 8 10-12h-9l1-8z',
  flask: 'M9 3h6M10 3v6l-6 10a1 1 0 0 0 1 2h14a1 1 0 0 0 1-2l-6-10V3'
};
const UI_ICONS = {
  branch: 'M6 3v12M18 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM18 9a9 9 0 0 1-9 9',
  plus: 'M12 5v14M5 12h14',
  pencil: 'M4 20h4L19 9l-4-4L4 16v4z',
  sidebar: 'M3 5h18v14H3zM9 5v14'
};

// ---------- 상태 ----------

const collectSessions = (groups, uid, out = []) => {
  const g = groups[uid];
  if (!g) return out;
  if (g.sessionUid) out.push(g.sessionUid);
  (g.children || []).forEach(c => collectSessions(groups, c, out));
  return out;
};

exports.middleware = store => next => action => {
  if (action.type === 'SESSION_PTY_DATA' && typeof action.data === 'string' && action.data.includes('\x1b]7777;agent=')) {
    let m;
    AGENT_SEQ.lastIndex = 0;
    while ((m = AGENT_SEQ.exec(action.data))) {
      store.dispatch({type: SET_AGENT, uid: action.uid, tool: m[1], state: m[2], at: Date.now()});
    }
    action = Object.assign({}, action, {data: action.data.replace(AGENT_SEQ, '')});
  }
  return next(action);
};

exports.reduceUI = (state, action) => {
  switch (action.type) {
    case SET_META:
      return state.setIn(['sessionSidebar', 'meta', action.uid], action.meta);
    case SET_AGENT: {
      if (!AGENT_STATES[action.state]) {
        return state.updateIn(['sessionSidebar', 'agents'], (a = {}) => a.without ? a.without(action.uid) : a);
      }
      // 같은 상태가 반복해서 오면(도구 호출마다 running) 처음 시각을 유지한다.
      const prev = state.sessionSidebar && state.sessionSidebar.agents && state.sessionSidebar.agents[action.uid];
      const since = prev && prev.state === action.state ? prev.since : action.at;
      return state.setIn(['sessionSidebar', 'agents', action.uid], {tool: action.tool, state: action.state, since});
    }
    case 'SESSION_SET_ACTIVE':
    case 'SESSION_USER_DATA': {
      // 완료 표시는 사용자가 그 세션을 열거나 입력하면 지운다.
      const uid = action.type === 'SESSION_SET_ACTIVE' ? action.uid : state.activeUid;
      const a = state.sessionSidebar && state.sessionSidebar.agents && state.sessionSidebar.agents[uid];
      if (a && a.state === 'done') return state.setIn(['sessionSidebar', 'agents', uid], {tool: a.tool, state: 'idle', since: Date.now()});
      return state;
    }
    default:
      return state;
  }
};

exports.reduceTermGroups = (state, action) => {
  if (action.type !== REORDER) return state;
  // 루트 그룹 키 순서가 곧 탭 순서다. Hyper의 탭 이동 단축키도 이 순서를 쓴다.
  const groups = state.termGroups;
  const next = {};
  action.uids.forEach(uid => {
    if (groups[uid]) next[uid] = groups[uid];
  });
  Object.keys(groups).forEach(uid => {
    if (!(uid in next)) next[uid] = groups[uid];
  });
  return state.set('termGroups', next);
};

exports.mapHyperState = (state, map) =>
  Object.assign({}, map, {
    sidebarSessions: state.sessions.sessions,
    sidebarActiveUid: state.sessions.activeUid,
    sidebarTermGroups: state.termGroups,
    sidebarState: state.ui.sessionSidebar,
    sidebarActivity: state.ui.activityMarkers,
    sidebarColors: state.ui.colors,
    sidebarFg: state.ui.foregroundColor,
    sidebarBg: state.ui.backgroundColor,
    sidebarBorder: state.ui.borderColor
  });

exports.mapHyperDispatch = (dispatch, map) =>
  Object.assign({}, map, {
    sidebarActivate: sessionUid => dispatch({type: 'SESSION_SET_ACTIVE', uid: sessionUid}),
    sidebarReorder: uids => dispatch({type: REORDER, uids}),
    sidebarSetMeta: (uid, meta) => dispatch({type: SET_META, uid, meta})
  });

// ---------- 단축키 ----------

exports.decorateKeymaps = keymaps =>
  Object.assign({}, keymaps, {'session-sidebar:toggle': 'command+b', 'session-sidebar:next-waiting': 'command+shift+j'});

exports.decorateTerms = (Terms, {React}) =>
  class extends React.Component {
    constructor(props) {
      super(props);
      this.onDecorated = this.onDecorated.bind(this);
    }
    onDecorated(terms) {
      if (this.props.onDecorated) this.props.onDecorated(terms);
      if (terms)
        terms.registerCommands({
          'session-sidebar:toggle': () => window.dispatchEvent(new Event(TOGGLE_EVENT)),
          'session-sidebar:next-waiting': () => window.dispatchEvent(new Event(NEXT_WAITING_EVENT))
        });
    }
    render() {
      return React.createElement(Terms, Object.assign({}, this.props, {onDecorated: this.onDecorated}));
    }
  };

// ---------- cwd / git ----------

function readCwds(pids) {
  return new Promise(resolve => {
    if (!pids.length) return resolve({});
    execFile('/usr/sbin/lsof', ['-a', '-d', 'cwd', '-p', pids.join(','), '-Fpn'], (err, stdout) => {
      const out = {};
      let pid = null;
      String(stdout || '').split('\n').forEach(line => {
        if (line[0] === 'p') pid = line.slice(1);
        else if (line[0] === 'n' && pid) out[pid] = line.slice(1);
      });
      resolve(out);
    });
  });
}

function gitBranch(dir) {
  for (let d = dir; d; ) {
    try {
      let gitDir = path.join(d, '.git');
      if (fs.statSync(gitDir).isFile()) {
        gitDir = path.resolve(d, fs.readFileSync(gitDir, 'utf8').replace(/^gitdir:\s*/, '').trim());
      }
      const head = fs.readFileSync(path.join(gitDir, 'HEAD'), 'utf8').trim();
      return head.startsWith('ref: ') ? head.replace(/^ref: refs\/heads\//, '') : head.slice(0, 7);
    } catch (e) {
      const up = path.dirname(d);
      if (up === d) return null;
      d = up;
    }
  }
  return null;
}

const HOME = os.homedir();

// ---------- Claude Code 세션 제목 ----------
// statusline과 같은 출처: 대화 기록(jsonl)의 /rename 제목(custom-title), 없으면 자동 제목(ai-title).

const CLAUDE_DIR = path.join(HOME, '.claude');
const transcripts = {}; // sessionId -> {file, offset, custom, ai}

function readProcs() {
  return new Promise(resolve => {
    execFile('/bin/ps', ['-A', '-o', 'pid=,ppid=,comm='], (err, stdout) => {
      const kids = {};
      const comm = {};
      String(stdout || '').split('\n').forEach(line => {
        const m = line.trim().match(/^(\d+)\s+(\d+)\s+(.*)$/);
        if (!m) return;
        (kids[m[2]] = kids[m[2]] || []).push(m[1]);
        comm[m[1]] = m[3];
      });
      resolve({kids, comm});
    });
  });
}

function findChild(pid, procs, re, depth = 0) {
  for (const child of procs.kids[pid] || []) {
    if (re.test(procs.comm[child])) return child;
    if (depth < 2) {
      const found = findChild(child, procs, re, depth + 1);
      if (found) return found;
    }
  }
  return null;
}
const CLAUDE_RE = /(^|\/)claude(\.exe)?$/;
const CODEX_RE = /(^|\/)codex$/;

function findTranscript(sessionId) {
  try {
    for (const dir of fs.readdirSync(path.join(CLAUDE_DIR, 'projects'))) {
      const file = path.join(CLAUDE_DIR, 'projects', dir, sessionId + '.jsonl');
      if (fs.existsSync(file)) return file;
    }
  } catch (e) {}
  return null;
}

// 지난번에 읽은 위치 이후에 추가된 줄만 읽는다.
async function readTitles(t) {
  const {size} = await fs.promises.stat(t.file);
  if (size < t.offset) Object.assign(t, {offset: 0, custom: null, ai: null});
  if (size === t.offset) return;
  const fh = await fs.promises.open(t.file, 'r');
  try {
    const buf = Buffer.alloc(size - t.offset);
    await fh.read(buf, 0, buf.length, t.offset);
    const end = buf.lastIndexOf(0x0a);
    if (end < 0) return;
    t.offset += end + 1;
    buf
      .slice(0, end)
      .toString('utf8')
      .split('\n')
      .forEach(line => {
        if (line.includes('"type":"custom-title"')) {
          try {
            t.custom = JSON.parse(line).customTitle || t.custom;
          } catch (e) {}
        } else if (line.includes('"type":"ai-title"')) {
          try {
            t.ai = JSON.parse(line).aiTitle || t.ai;
          } catch (e) {}
        } else if (line.includes('"type":"assistant"') && line.includes('"type":"text"')) {
          try {
            const m = JSON.parse(line).message;
            const text = (m.content || [])
              .filter(c => c.type === 'text')
              .map(c => c.text)
              .join('\n')
              .trim();
            if (text) t.last = text.slice(-600);
          } catch (e) {}
        }
      });
  } finally {
    await fh.close();
  }
}

const sessionInfo = {}; // claude pid -> 마지막으로 읽은 세션 파일

async function claudeInfo(claudePid) {
  // Claude Code가 세션 파일을 다시 쓰는 중이면 비어 있거나 잘린 내용이 읽힌다. 그때는 직전 값을 쓴다.
  try {
    sessionInfo[claudePid] = JSON.parse(fs.readFileSync(path.join(CLAUDE_DIR, 'sessions', claudePid + '.json'), 'utf8'));
  } catch (e) {}
  const info = sessionInfo[claudePid];
  if (!info) return {};
  const named = info.nameSource && info.nameSource !== 'derived' ? info.name : null;
  let t = transcripts[info.sessionId];
  if (!t) {
    const file = findTranscript(info.sessionId);
    if (!file) return {title: named, sessionId: info.sessionId};
    t = transcripts[info.sessionId] = {file, offset: 0, custom: null, ai: null, last: null};
  }
  try {
    await readTitles(t);
  } catch (e) {}
  return {title: t.custom || named || t.ai, sessionId: info.sessionId, last: t.last};
}

// ---------- 사용량 ----------
// Claude: ~/.claude/statusline.sh(terminal-setup)가 세션별로 남기는 statusline 입력 (rate_limits, context_window)
// Codex: 가장 최근 대화 기록(rollout-*.jsonl)의 rate_limits

const STATUS_DIR = path.join(HOME, '.cache', 'claude-statusline');
const statusCache = {}; // file -> {mtime, data}

async function readClaudeStatus() {
  const bySession = {};
  let rate = null;
  let rateAt = 0;
  let files = [];
  try {
    files = (await fs.promises.readdir(STATUS_DIR)).filter(f => f.endsWith('.json'));
  } catch (e) {
    return {bySession, rate};
  }
  await Promise.all(
    files.map(async f => {
      const file = path.join(STATUS_DIR, f);
      try {
        const st = await fs.promises.stat(file);
        let c = statusCache[file];
        if (!c || c.mtime !== st.mtimeMs) c = statusCache[file] = {mtime: st.mtimeMs, data: JSON.parse(await fs.promises.readFile(file, 'utf8'))};
        const d = c.data;
        if (d.session_id) bySession[d.session_id] = {ctx: d.context_window ? d.context_window.used_percentage : null};
        if (d.rate_limits && st.mtimeMs > rateAt) {
          rate = d.rate_limits;
          rateAt = st.mtimeMs;
        }
      } catch (e) {}
    })
  );
  return {bySession, rate};
}

const CODEX_SESSIONS = path.join(HOME, '.codex', 'sessions');

async function latestDir(dir) {
  const names = (await fs.promises.readdir(dir)).filter(n => /^\d+$/.test(n)).sort();
  return names.length ? path.join(dir, names[names.length - 1]) : null;
}

function findKey(o, key) {
  if (!o || typeof o !== 'object') return null;
  if (o[key]) return o[key];
  for (const v of Object.values(o)) {
    const r = findKey(v, key);
    if (r) return r;
  }
  return null;
}

async function tailRateLimits(file) {
  const {size} = await fs.promises.stat(file);
  const len = Math.min(size, 256 * 1024);
  const fh = await fs.promises.open(file, 'r');
  try {
    const buf = Buffer.alloc(len);
    await fh.read(buf, 0, len, size - len);
    const lines = buf.toString('utf8').split('\n');
    for (let i = lines.length - 1; i >= 0; i--) {
      if (!lines[i].includes('"rate_limits":{')) continue;
      try {
        const rl = findKey(JSON.parse(lines[i]), 'rate_limits');
        if (rl && rl.primary) return rl;
      } catch (e) {}
    }
  } finally {
    await fh.close();
  }
  return null;
}

async function readCodexUsage() {
  try {
    let dir = CODEX_SESSIONS;
    for (let i = 0; i < 3 && dir; i++) dir = await latestDir(dir); // 연/월/일
    if (!dir) return null;
    const files = await Promise.all(
      (await fs.promises.readdir(dir))
        .filter(f => f.endsWith('.jsonl'))
        .map(async f => ({file: path.join(dir, f), mtime: (await fs.promises.stat(path.join(dir, f))).mtimeMs}))
    );
    files.sort((a, b) => b.mtime - a.mtime);
    for (const {file} of files.slice(0, 3)) {
      const rl = await tailRateLimits(file);
      if (rl) return rl;
    }
  } catch (e) {}
  return null;
}

const windowLabel = minutes => (minutes <= 300 ? '5h' : minutes >= 10080 ? '7d' : `${Math.round(minutes / 60)}h`);

function usageRows(claudeRate, codexRate) {
  const rows = [];
  if (claudeRate) {
    if (claudeRate.five_hour) rows.push({tool: 'Claude', label: '5h', pct: claudeRate.five_hour.used_percentage, resetsAt: claudeRate.five_hour.resets_at});
    if (claudeRate.seven_day) rows.push({tool: 'Claude', label: '7d', pct: claudeRate.seven_day.used_percentage, resetsAt: claudeRate.seven_day.resets_at});
  }
  if (codexRate) {
    [codexRate.primary, codexRate.secondary].filter(Boolean).forEach(w =>
      rows.push({tool: 'Codex', label: windowLabel(w.window_minutes), pct: w.used_percent, resetsAt: w.resets_at})
    );
  }
  return rows.filter(r => typeof r.pct === 'number');
}

const pctColor = pct => (pct >= 80 ? RED : pct >= 50 ? AMBER : ACCENT);

function resetLabel(sec) {
  if (!sec) return '';
  const d = new Date(sec * 1000);
  const pad = n => String(n).padStart(2, '0');
  return d.getTime() - Date.now() < 24 * 3600 * 1000 ? `${pad(d.getHours())}:${pad(d.getMinutes())}` : `${d.getMonth() + 1}/${d.getDate()}`;
}

function elapsed(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const pad = n => String(n).padStart(2, '0');
  const m = Math.floor(s / 60);
  return m < 60 ? `${m}:${pad(s % 60)}` : `${Math.floor(m / 60)}:${pad(m % 60)}:${pad(s % 60)}`;
}

function ago(ms) {
  const m = Math.floor(ms / 60000);
  if (m < 1) return '방금';
  if (m < 60) return `${m}분 전`;
  return `${Math.floor(m / 60)}시간 전`;
}
function shortPath(p) {
  if (!p) return '';
  const rel = p === HOME ? '~' : p.startsWith(HOME + '/') ? '~' + p.slice(HOME.length) : p;
  const parts = rel.split('/');
  return parts.length > 4 ? [parts[0], '…'].concat(parts.slice(-2)).join('/') : rel;
}

// 셸 기본 제목(user@host:path)은 경로와 겹치므로 폴더 이름으로 대신한다.
function autoTitle(session, cwd) {
  // Claude Code 등이 제목 앞에 붙이는 진행 표시 문자(◐, ✳ 등)는 상태 표시와 겹쳐서 뺀다.
  // Codex는 제목 뒤에 " | 폴더"를 붙인다.
  const t = (session.title || '').replace(/^[^\p{L}\p{N}~/.]+\s+/u, '').replace(/\s+\|\s+[^|]+$/, '');
  if (t && !/^[^@\s]+@[^:\s]+:/.test(t)) return t;
  if (cwd) return cwd.dir === HOME ? '~' : path.basename(cwd.dir);
  return session.shell || 'shell';
}

function loadLayout() {
  try {
    const v = JSON.parse(localStorage.getItem(LAYOUT_KEY));
    if (v && typeof v.width === 'number') return {width: v.width, collapsed: !!v.collapsed};
  } catch (e) {}
  return {width: DEFAULT_WIDTH, collapsed: false};
}
function saveLayout(layout) {
  try {
    localStorage.setItem(LAYOUT_KEY, JSON.stringify(layout));
  } catch (e) {}
}

// ---------- UI ----------

exports.decorateHyper = (Hyper, {React}) => {
  const h = React.createElement;
  const icon = (d, size = 14, extra) =>
    h(
      'svg',
      Object.assign(
        {width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round'},
        extra
      ),
      h('path', {d})
    );

  const spriteCache = {};
  const sprite = (tool, state) => {
    const key = tool + ':' + state;
    if (spriteCache[key]) return spriteCache[key];
    const set = SPRITES[tool] || SPRITES.claude;
    const frames = set[state] || set.idle;
    return (spriteCache[key] = h(
      'svg',
      {className: `hss_sprite hss_sprite_${state}`, width: 18, height: 18, viewBox: '0 0 10 10', shapeRendering: 'crispEdges'},
      frames.map((rows, fi) =>
        h(
          'g',
          {key: fi, className: frames.length > 1 ? `hss_f hss_f${fi}` : undefined},
          rows.reduce((acc, row, y) => {
            [...row].forEach((ch, x) => PALETTE[ch] && acc.push(h('rect', {key: `${x}-${y}`, x, y, width: 1, height: 1, fill: PALETTE[ch]})));
            return acc;
          }, [])
        )
      )
    ));
  };

  class Boundary extends React.Component {
    constructor(props) {
      super(props);
      this.state = {failed: false};
    }
    componentDidCatch(err, info) {
      console.error('[hyper-session-sidebar]', err);
      // 원인을 확인할 수 있도록 남기고, 2초 뒤 다시 그린다. 연달아 실패하면 5번까지만 다시 시도한다.
      try {
        fs.appendFileSync(path.join(__dirname, 'error.log'), `${new Date().toISOString()} ${err && err.stack}\n${info && info.componentStack}\n\n`);
      } catch (e) {}
      this.setState({failed: true});
      this.retries = (this.retries || 0) + 1;
      if (this.retries <= 5) setTimeout(() => this.setState({failed: false}), 2000);
    }
    render() {
      return this.state.failed ? null : this.props.children;
    }
  }

  class Sidebar extends React.Component {
    constructor(props) {
      super(props);
      this.state = Object.assign(loadLayout(), {cwds: {}, procInfo: {}, ctx: {}, claudeRate: null, codexRate: null, preview: null, now: Date.now(), editing: null, iconPicker: null, drag: null, drop: null, resizing: false});
      this.toggle = () => this.setLayout({collapsed: !this.state.collapsed});
      this.poll = this.poll.bind(this);
      this.onResizeStart = this.onResizeStart.bind(this);
      this.onResizeMove = this.onResizeMove.bind(this);
      this.onResizeEnd = this.onResizeEnd.bind(this);
      this.closePicker = () => this.state.iconPicker && this.setState({iconPicker: null});
      this.nextWaiting = this.nextWaiting.bind(this);
      this.tick = () => {
        const agents = (this.props.state && this.props.state.agents) || {};
        if (Object.values(agents).some(a => a.state === 'running' || a.state === 'waiting')) this.setState({now: Date.now()});
      };
      this.pollCount = 0;
    }
    componentDidMount() {
      window.addEventListener(TOGGLE_EVENT, this.toggle);
      window.addEventListener('mousedown', this.closePicker);
      document.addEventListener('visibilitychange', this.poll);
      window.addEventListener(NEXT_WAITING_EVENT, this.nextWaiting);
      this.timer = setInterval(this.poll, POLL_MS);
      this.ticker = setInterval(this.tick, 1000);
      this.poll();
    }
    componentDidUpdate(prev) {
      if (prev.activeUid !== this.props.activeUid || prev.sessions !== this.props.sessions) this.schedulePoll();
    }
    componentWillUnmount() {
      window.removeEventListener(TOGGLE_EVENT, this.toggle);
      window.removeEventListener('mousedown', this.closePicker);
      document.removeEventListener('visibilitychange', this.poll);
      window.removeEventListener(NEXT_WAITING_EVENT, this.nextWaiting);
      clearInterval(this.timer);
      clearInterval(this.ticker);
      clearTimeout(this.previewTimer);
      clearTimeout(this.soon);
      this.onResizeEnd();
    }
    schedulePoll() {
      clearTimeout(this.soon);
      this.soon = setTimeout(this.poll, 300);
    }
    poll() {
      if (document.hidden || this.polling) return;
      const pids = Object.values(this.props.sessions || {})
        .map(s => s.pid)
        .filter(Boolean);
      this.polling = true;
      this.pollOnce(pids)
        .catch(err => {
          console.error('[hyper-session-sidebar] poll', err);
        })
        .then(() => {
          this.polling = false;
        });
    }
    pollOnce(pids) {
      const withUsage = this.pollCount++ % USAGE_EVERY === 0;
      return Promise.all([readCwds(pids), readProcs(), readClaudeStatus(), withUsage ? readCodexUsage() : null]).then(async ([byPid, procs, status, codexRate]) => {
        const procInfo = {};
        await Promise.all(
          pids.map(async pid => {
            const claude = findChild(String(pid), procs, CLAUDE_RE);
            if (claude) {
              const c = await claudeInfo(claude);
              const prev = this.state.procInfo[pid] || {};
              procInfo[pid] = {tool: 'claude', title: c.title || prev.title, sessionId: c.sessionId, last: c.last};
            } else if (findChild(String(pid), procs, CODEX_RE)) {
              procInfo[pid] = {tool: 'codex'};
            }
          })
        );
        const ctx = {};
        Object.keys(procInfo).forEach(pid => {
          const sid = procInfo[pid].sessionId;
          if (sid && status.bySession[sid] && typeof status.bySession[sid].ctx === 'number') ctx[pid] = status.bySession[sid].ctx;
        });
        const cwds = {};
        const branches = {};
        Object.keys(byPid).forEach(pid => {
          const dir = byPid[pid];
          if (!(dir in branches)) branches[dir] = gitBranch(dir);
          cwds[pid] = {dir, branch: branches[dir]};
        });
        const next = {procInfo, ctx, cwds, claudeRate: status.rate || this.state.claudeRate};
        if (withUsage) next.codexRate = codexRate || this.state.codexRate;
        const changed = Object.keys(next).filter(k => JSON.stringify(next[k]) !== JSON.stringify(this.state[k]));
        if (changed.length) this.setState(changed.reduce((o, k) => Object.assign(o, {[k]: next[k]}), {}));
      });
    }
    setLayout(patch) {
      this.setState(patch, () => saveLayout({width: this.state.width, collapsed: this.state.collapsed}));
    }
    onResizeStart(e) {
      e.preventDefault();
      this.startX = e.clientX;
      this.startW = this.state.width;
      this.setState({resizing: true});
      window.addEventListener('mousemove', this.onResizeMove);
      window.addEventListener('mouseup', this.onResizeEnd);
    }
    onResizeMove(e) {
      const width = Math.round(Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, this.startW - (e.clientX - this.startX))));
      if (width !== this.state.width) this.setState({width});
    }
    onResizeEnd() {
      window.removeEventListener('mousemove', this.onResizeMove);
      window.removeEventListener('mouseup', this.onResizeEnd);
      if (this.state.resizing) this.setLayout({resizing: false});
    }
    tabs() {
      const {termGroups, sessions, state, activity, activeUid} = this.props;
      const meta = (state && state.meta) || {};
      const agents = (state && state.agents) || {};
      const groups = termGroups.termGroups;
      return Object.keys(groups)
        .filter(uid => !groups[uid].parentUid)
        .map(uid => {
          const sessionUids = collectSessions(groups, uid);
          const panes = sessionUids.map((s, i) => {
            const session = sessions[s] || {};
            const cwd = this.state.cwds[session.pid];
            const a = agents[s];
            const info = this.state.procInfo[session.pid] || {};
            const tool = info.tool || (a && a.tool) || null;
            // 훅 신호가 없으면 쉬는 중, 오래 쉬면 잠든 상태로 본다.
            let view = null;
            if (tool) {
              const live = a && AGENT_STATES[a.state] && (info.tool || a.state !== 'idle') ? a : null;
              const restingSince = a && a.state === 'idle' ? a.since : null;
              view = live
                ? {tool, state: a.state, since: a.since}
                : {tool, state: restingSince && this.state.now - restingSince > SLEEP_AFTER_MS ? 'sleep' : 'idle', since: restingSince};
            }
            return {
              uid: s,
              index: i + 1,
              name: (meta[s] && meta[s].name) || '',
              title: (meta[s] && meta[s].name) || info.title || autoTitle(session, cwd),
              cwd,
              view,
              ctx: this.state.ctx[session.pid],
              last: info.last,
              hasActivity: !!(activity && activity[s]),
              isActive: s === activeUid
            };
          });
          const activeSession = termGroups.activeSessions[uid] || sessionUids[0];
          const main = panes.find(p => p.uid === activeSession) || panes[0] || {};
          const m = meta[uid] || {};
          return {
            uid,
            activeSession,
            sessionUids,
            panes,
            name: m.name || '',
            icon: ICONS[m.icon] ? m.icon : 'terminal',
            title: m.name || (panes.length > 1 ? `분할 ${panes.length}` : main.title),
            cwd: main.cwd,
            view: main.view,
            ctx: main.ctx,
            last: main.last,
            hasActivity: panes.some(p => p.hasActivity),
            isActive: uid === termGroups.activeRootGroup
          };
        })
        .filter(t => t.sessionUids.length);
    }
    newSession() {
      // Hyper의 새 탭(cmd+t)과 같은 경로다.
      window.store.dispatch({
        type: 'TERM_GROUP_REQUEST',
        effect: () => {
          const {ui, sessions} = window.store.getState();
          window.rpc.emit('new', {isNewGroup: true, cwd: ui.cwd, activeUid: sessions.activeUid});
        }
      });
    }
    activate(tab) {
      if (tab.isActive) window.focusActiveTerm && window.focusActiveTerm();
      else this.props.activate(tab.activeSession);
    }
    commitName(tab, value) {
      const prev = ((this.props.state && this.props.state.meta) || {})[tab.uid] || {};
      this.props.setMeta(tab.uid, Object.assign({}, prev, {name: value.trim()}));
      this.setState({editing: null});
      setTimeout(() => window.focusActiveTerm && window.focusActiveTerm(), 0);
    }
    setIcon(tab, name) {
      const prev = ((this.props.state && this.props.state.meta) || {})[tab.uid] || {};
      this.props.setMeta(tab.uid, Object.assign({}, prev, {icon: name}));
      this.setState({iconPicker: null});
    }
    onDragOver(e, tab) {
      if (!this.state.drag) return;
      e.preventDefault();
      const r = e.currentTarget.getBoundingClientRect();
      const drop = {uid: tab.uid, after: e.clientY > r.top + r.height / 2};
      const cur = this.state.drop;
      if (!cur || cur.uid !== drop.uid || cur.after !== drop.after) this.setState({drop});
    }
    onDrop(e, tabs) {
      e.preventDefault();
      const {drag, drop} = this.state;
      this.setState({drag: null, drop: null});
      if (!drag || !drop || drag === drop.uid) return;
      const order = tabs.map(t => t.uid).filter(u => u !== drag);
      const i = order.indexOf(drop.uid) + (drop.after ? 1 : 0);
      order.splice(i, 0, drag);
      this.props.reorder(order);
    }
    nextWaiting() {
      const panes = [].concat(...this.tabs().map(t => t.panes)).filter(p => p.view && p.view.state === 'waiting');
      if (!panes.length) return;
      const i = panes.findIndex(p => p.isActive);
      this.activatePane(panes[(i + 1) % panes.length]);
    }
    showPreview(e, target) {
      clearTimeout(this.previewTimer);
      if (!target.last) return;
      const top = e.currentTarget.getBoundingClientRect().top;
      this.previewTimer = setTimeout(() => this.setState({preview: {uid: target.uid, text: target.last, top}}), 400);
    }
    hidePreview() {
      clearTimeout(this.previewTimer);
      if (this.state.preview) this.setState({preview: null});
    }
    activatePane(pane) {
      if (pane.isActive) window.focusActiveTerm && window.focusActiveTerm();
      else this.props.activate(pane.uid);
    }
    nameInput(target) {
      return h('input', {
        className: 'hss_input',
        autoFocus: true,
        defaultValue: target.name || target.title,
        placeholder: '자동 이름',
        onFocus: e => e.target.select(),
        onClick: e => e.stopPropagation(),
        onKeyDown: e => {
          e.stopPropagation();
          if (e.key === 'Enter') this.commitName(target, e.target.value);
          if (e.key === 'Escape') this.setState({editing: null});
        },
        onBlur: e => this.state.editing === target.uid && this.commitName(target, e.target.value)
      });
    }
    details(target, hideCwd) {
      const branch = target.cwd && target.cwd.branch;
      const v = target.view;
      const st = v && AGENT_STATES[v.state];
      let label = null;
      if (v) {
        const now = this.state.now;
        // 실행 중·대기·완료는 캐릭터가 도구를 알려 주므로 도구 이름을 빼고 짧게 쓴다.
        if (v.state === 'running') label = `실행 중 ${elapsed(now - v.since)}`;
        else if (v.state === 'waiting') label = `입력 대기 ${elapsed(now - v.since)}`;
        else if (v.state === 'done') label = `완료 ${ago(now - v.since)}`;
        else label = (AGENTS[v.tool] || v.tool) + (v.state === 'sleep' ? ' · 쉬는 중' : '');
      }
      return [
        !hideCwd && target.cwd && (branch || shortPath(target.cwd.dir) !== target.title)
          ? h(
              'div',
              {key: 'meta', className: 'hss_meta'},
              h('span', {className: 'hss_path'}, shortPath(target.cwd.dir)),
              branch ? h('span', {className: 'hss_branch'}, icon(UI_ICONS.branch, 11), h('span', null, branch)) : null
            )
          : null,
        v
          ? h(
              'div',
              {key: 'agent', className: `hss_agent hss_agent_${v.state}`},
              h('span', {className: 'hss_agentLabel', style: st && st.color ? {color: st.color} : undefined}, label),
              typeof target.ctx === 'number' ? h('span', {className: 'hss_ctx', style: {color: pctColor(target.ctx)}}, `ctx ${Math.round(target.ctx)}%`) : null
            )
          : null
      ];
    }
    actions(target) {
      return h(
        'div',
        {className: 'hss_actions'},
        h(
          'button',
          {
            className: 'hss_btn',
            title: '이름 변경',
            onClick: e => {
              e.stopPropagation();
              this.setState({editing: target.uid});
            }
          },
          icon(UI_ICONS.pencil, 12)
        )
      );
    }
    renderPane(pane, tab, hideCwd) {
      const isEditing = this.state.editing === pane.uid;
      return h(
        'div',
        {
          key: pane.uid,
          className: `hss_item hss_pane ${pane.isActive ? 'hss_active' : ''}`,
          title: pane.cwd ? pane.cwd.dir : undefined,
          onMouseDown: e => e.button === 1 && e.preventDefault(),
          onClick: () => !isEditing && this.activatePane(pane),
          onDoubleClick: () => this.setState({editing: pane.uid}),
          onMouseEnter: e => this.showPreview(e, pane),
          onMouseLeave: () => this.hidePreview()
        },
        h('span', {className: 'hss_bg'}),
        pane.view ? h('span', {className: 'hss_char'}, sprite(pane.view.tool, pane.view.state)) : h('span', {className: 'hss_num'}, `⌥${pane.index}`),
        h(
          'div',
          {className: 'hss_text'},
          h(
            'div',
            {className: 'hss_titleRow'},
            isEditing ? this.nameInput(pane) : h('span', {className: 'hss_title'}, pane.title),
            pane.hasActivity && !pane.isActive && !isEditing ? h('span', {className: 'hss_activity'}) : null,
            pane.view && !isEditing ? h('span', {className: 'hss_count'}, `⌥${pane.index}`) : null
          ),
          this.details(pane, hideCwd)
        ),
        isEditing ? null : this.actions(pane)
      );
    }
    // 분할 창이 모두 같은 위치면 그 위치를 돌려준다.
    sharedCwd(tab) {
      const first = tab.panes[0].cwd;
      return tab.panes.length > 1 && first && tab.panes.every(p => p.cwd && p.cwd.dir === first.dir && p.cwd.branch === first.branch) ? first : null;
    }
    renderItem(tab, tabs) {
      const {editing, iconPicker, drag, drop} = this.state;
      const isEditing = editing === tab.uid;
      const split = tab.panes.length > 1;
      // 분할 창이 모두 같은 위치면 경로·브랜치는 탭 행(탭이 하나면 맨 위)에 한 번만 보인다.
      const first = this.sharedCwd(tab);
      const sameCwd = !!first;
      // 탭이 하나뿐이면 탭 행 없이 창 목록만 보인다.
      const solo = split && tabs.length === 1;
      const groupCls = ['hss_group', drag === tab.uid && 'hss_dragging', drop && drop.uid === tab.uid && (drop.after ? 'hss_dropAfter' : 'hss_dropBefore')]
        .filter(Boolean)
        .join(' ');
      const row = h(
        'div',
        {
          className: `hss_item ${split ? 'hss_tabHead' : ''} ${tab.isActive ? (split ? 'hss_headActive' : 'hss_active') : ''}`,
          draggable: !isEditing,
          title: !split && tab.cwd ? tab.cwd.dir : undefined,
          onMouseDown: e => e.button === 1 && e.preventDefault(),
          onClick: () => !isEditing && this.activate(tab),
          onDoubleClick: () => this.setState({editing: tab.uid}),
          onMouseEnter: e => !split && this.showPreview(e, tab),
          onMouseLeave: () => this.hidePreview(),
          onDragStart: e => {
            e.dataTransfer.effectAllowed = 'move';
            e.dataTransfer.setData('text/plain', tab.uid);
            this.setState({drag: tab.uid});
          },
          onDragEnd: () => this.setState({drag: null, drop: null})
        },
        h('span', {className: 'hss_bg'}),
        h(
          'button',
          {
            className: 'hss_icon',
            title: '아이콘 변경',
            onMouseDown: e => e.stopPropagation(),
            onClick: e => {
              e.stopPropagation();
              this.setState({iconPicker: iconPicker === tab.uid ? null : tab.uid});
            },
            onDoubleClick: e => e.stopPropagation()
          },
          !split && tab.view ? sprite(tab.view.tool, tab.view.state) : icon(ICONS[tab.icon], 16)
        ),
        h(
          'div',
          {className: 'hss_text'},
          h(
            'div',
            {className: 'hss_titleRow'},
            isEditing ? this.nameInput(tab) : h('span', {className: 'hss_title'}, tab.title),
            !split && tab.hasActivity && !tab.isActive && !isEditing ? h('span', {className: 'hss_activity'}) : null
          ),
          split ? (sameCwd ? this.details({cwd: first, title: ''}) : null) : this.details(tab)
        ),
        isEditing ? null : this.actions(tab),
        iconPicker === tab.uid
          ? h(
              'div',
              {className: 'hss_picker', onMouseDown: e => e.stopPropagation(), onClick: e => e.stopPropagation()},
              Object.keys(ICONS).map(name =>
                h(
                  'button',
                  {key: name, className: `hss_pick ${name === tab.icon ? 'hss_pickOn' : ''}`, title: name, onClick: () => this.setIcon(tab, name)},
                  icon(ICONS[name], 16)
                )
              )
            )
          : null
      );
      return h(
        'div',
        {key: tab.uid, className: groupCls, onDragOver: e => this.onDragOver(e, tab), onDrop: e => this.onDrop(e, tabs)},
        solo ? null : row,
        split ? tab.panes.map(pane => this.renderPane(pane, tab, sameCwd)) : null
      );
    }
    render() {
      const {width, collapsed, resizing} = this.state;
      const {fg, bg, border} = this.props;
      const tabs = this.tabs();
      const {preview} = this.state;
      const waitingCount = tabs.reduce((n, t) => n + t.panes.filter(p => p.view && p.view.state === 'waiting').length, 0);
      const right = collapsed ? 0 : width;
      const css = `
        .header_header { display: none !important; }
        .terms_terms { left: 0 !important; right: ${right}px !important; margin-top: ${TOP_BAR}px !important; animation: none !important; }
        .hss_root { position: absolute; top: 0; right: 0; bottom: 0; width: ${width}px; display: flex; flex-direction: column;
          color: ${fg}; background: ${bg}; border-left: 1px solid ${border}; font-size: 12px; user-select: none; z-index: 10; }
        .hss_root::before { content: ''; position: absolute; inset: 0; background: ${fg}; opacity: .025; pointer-events: none; }
        .hss_top { height: ${TOP_BAR}px; flex: none; display: flex; align-items: center; justify-content: flex-end; gap: 4px; padding: 0 8px; -webkit-app-region: drag; }
        .hss_top button, .hss_bar button { -webkit-app-region: no-drag; }
        .hss_list { flex: 1; overflow-y: auto; padding: 0 8px 8px; }
        .hss_list::-webkit-scrollbar { width: 0; }
        .hss_section { padding: 8px 8px 4px; font-size: 11px; display: flex; align-items: center; justify-content: space-between; }
        .hss_sectionLabel { opacity: .45; }
        .hss_sectionCwd { display: flex; align-items: center; gap: 8px; min-width: 0; opacity: .45; }
        .hss_waiting { display: flex; align-items: center; gap: 6px; padding: 2px 8px; border: 0; border-radius: 10px; font: inherit; font-size: 11px; color: ${AMBER};
          background: rgba(255,176,32,.12); cursor: pointer; }
        .hss_waiting:hover { background: rgba(255,176,32,.2); }
        .hss_waiting .hss_dot { animation: hss_pulse 1.2s ease-in-out infinite; }
        .hss_usage { margin: 0 8px 4px; padding: 8px; border-radius: 6px; display: flex; flex-direction: column; gap: 4px; font-size: 11px; font-variant-numeric: tabular-nums; }
        .hss_usageRow { display: flex; align-items: center; gap: 8px; }
        .hss_usageTool { width: 40px; flex: none; opacity: .7; }
        .hss_usageLabel { width: 16px; flex: none; opacity: .45; }
        .hss_usageBar { flex: 1; height: 4px; border-radius: 2px; background: rgba(127,127,127,.2); overflow: hidden; }
        .hss_usageBar > span { display: block; height: 100%; border-radius: 2px; }
        .hss_usagePct { width: 28px; flex: none; text-align: right; opacity: .85; }
        .hss_usageReset { width: 34px; flex: none; text-align: right; opacity: .4; }
        .hss_char { flex: none; width: 18px; height: 18px; margin-top: 0; }
        .hss_sprite { display: block; }
        .hss_f1 { opacity: 0; }
        .hss_sprite_running .hss_f0 { animation: hss_fa .44s steps(1) infinite; }
        .hss_sprite_running .hss_f1 { animation: hss_fb .44s steps(1) infinite; }
        .hss_sprite_waiting .hss_f0 { animation: hss_fa .7s steps(1) infinite; }
        .hss_sprite_waiting .hss_f1 { animation: hss_fb .7s steps(1) infinite; }
        .hss_sprite_done .hss_f0 { animation: hss_fa .9s steps(1) infinite; }
        .hss_sprite_done .hss_f1 { animation: hss_fb .9s steps(1) infinite; }
        .hss_sprite_sleep, .hss_sprite_idle { opacity: .75; }
        @keyframes hss_fa { 0% { opacity: 1; } 50% { opacity: 0; } }
        @keyframes hss_fb { 0% { opacity: 0; } 50% { opacity: 1; } }
        @media (prefers-reduced-motion: reduce) { .hss_f { animation: none !important; } .hss_f0 { opacity: 1 !important; } .hss_f1 { display: none; } }
        .hss_active::before { content: ''; position: absolute; left: 0; top: 10px; bottom: 10px; width: 2px; border-radius: 1px; background: ${ACCENT}; }
        .hss_ctx { margin-left: auto; flex: none; font-size: 10px; font-variant-numeric: tabular-nums; opacity: .8; }
        .hss_preview { position: fixed; z-index: 30; width: 300px; max-height: 180px; overflow: hidden; padding: 8px 12px; border-radius: 8px; font-size: 12px; line-height: 1.5;
          white-space: pre-wrap; word-break: break-word; color: ${fg}; background: ${bg}; box-shadow: 0 0 0 1px ${border}, 0 8px 24px rgba(0,0,0,.45);
          -webkit-mask-image: linear-gradient(to bottom, #000 80%, transparent); pointer-events: none; }
        .hss_item { position: relative; display: flex; align-items: flex-start; gap: 8px; padding: 8px; border-radius: 6px; cursor: default; }
        .hss_bg { position: absolute; inset: 0; border-radius: 6px; background: ${fg}; opacity: 0; pointer-events: none; transition: opacity .12s; }
        .hss_item:hover .hss_bg { opacity: .04; }
        .hss_active .hss_bg, .hss_active:hover .hss_bg { opacity: .09; }
        .hss_dragging { opacity: .4; }
        .hss_group { position: relative; }
        .hss_tabHead { padding-bottom: 4px; }
        .hss_tabHead .hss_title { font-size: 12px; opacity: .5; }
        .hss_headActive .hss_title { opacity: .85; }
        .hss_num { flex: none; width: 16px; margin-top: 2px; font-size: 10px; opacity: .4; font-variant-numeric: tabular-nums; }
        .hss_active .hss_num { opacity: .8; }
        .hss_dropBefore::after, .hss_dropAfter::after { content: ''; position: absolute; left: 8px; right: 8px; z-index: 2; height: 2px; border-radius: 1px; background: ${fg}; opacity: .5; }
        .hss_dropBefore::after { top: -1px; } .hss_dropAfter::after { bottom: -1px; }
        .hss_icon { position: relative; flex: none; width: 16px; height: 16px; margin-top: 1px; padding: 0; border: 0; background: none; color: inherit; opacity: .55; cursor: pointer; }
        .hss_active .hss_icon { opacity: .9; }
        .hss_icon:hover { opacity: 1; }
        .hss_text { position: relative; flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
        .hss_titleRow { display: flex; align-items: center; gap: 4px; height: 18px; }
        .hss_title { flex: 1; min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; font-size: 13px; opacity: .7; }
        .hss_active .hss_title { opacity: 1; }
        .hss_item:hover .hss_title { padding-right: 20px; }
        .hss_count { font-size: 10px; opacity: .45; font-variant-numeric: tabular-nums; }
        .hss_item:hover .hss_count { visibility: hidden; }
        .hss_activity { width: 6px; height: 6px; border-radius: 3px; background: ${fg}; opacity: .5; flex: none; }
        .hss_meta { display: flex; align-items: center; gap: 8px; min-width: 0; font-size: 11px; opacity: .45; }
        .hss_path { min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
        .hss_branch { display: flex; align-items: center; gap: 4px; flex: none; max-width: 50%; overflow: hidden; white-space: nowrap; }
        .hss_branch svg { flex: none; }
        .hss_branch span { overflow: hidden; text-overflow: ellipsis; }
        .hss_agent { display: flex; align-items: center; gap: 6px; min-width: 0; font-size: 11px; }
        .hss_agentLabel { min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; opacity: .55; font-variant-numeric: tabular-nums; }
        .hss_agent_running .hss_agentLabel, .hss_agent_waiting .hss_agentLabel { opacity: 1; }
        .hss_dot { width: 6px; height: 6px; border-radius: 3px; background: currentColor; flex: none; }
        @keyframes hss_pulse { 50% { opacity: .25; } }
        @media (prefers-reduced-motion: reduce) { .hss_waiting .hss_dot { animation: none; } }
        .hss_actions { position: absolute; top: 6px; right: 6px; display: none; gap: 2px; }
        .hss_item:hover .hss_actions { display: flex; }
        .hss_btn { width: 20px; height: 20px; display: flex; align-items: center; justify-content: center; padding: 0; border: 0; border-radius: 4px; background: none; color: inherit; opacity: .5; cursor: pointer; }
        .hss_btn:hover { opacity: 1; background: rgba(127,127,127,.18); }
        .hss_input { flex: 1; min-width: 0; height: 18px; padding: 0 4px; margin-left: -4px; font: inherit; font-size: 13px; color: inherit; background: rgba(127,127,127,.15); border: 0; border-radius: 4px; outline: none; }
        .hss_picker { position: absolute; top: 32px; left: 4px; z-index: 20; display: grid; grid-template-columns: repeat(5, 28px); gap: 4px; padding: 8px; border-radius: 8px;
          background: ${bg}; box-shadow: 0 0 0 1px ${border}, 0 8px 24px rgba(0,0,0,.35); }
        .hss_pick { width: 28px; height: 28px; display: flex; align-items: center; justify-content: center; padding: 0; border: 0; border-radius: 6px; background: none; color: inherit; opacity: .6; cursor: pointer; }
        .hss_pick:hover { opacity: 1; background: rgba(127,127,127,.15); }
        .hss_pickOn { opacity: 1; background: rgba(127,127,127,.22); }
        .hss_resize { position: absolute; top: 0; left: -3px; width: 6px; bottom: 0; cursor: col-resize; z-index: 11; }
        .hss_resize:hover, .hss_resizing { background: ${fg}; opacity: .12; }
        .hss_bar { position: absolute; top: 0; left: 0; right: ${right}px; height: ${TOP_BAR}px; display: flex; align-items: center; justify-content: flex-end; padding: 0 8px; gap: 4px;
          -webkit-app-region: drag; color: ${fg}; z-index: 10; }
      `;
      const topButtons = [
        h('button', {key: 'toggle', className: 'hss_btn', title: '사이드바 접기 (⌘B)', onClick: this.toggle}, icon(UI_ICONS.sidebar, 14)),
        h('button', {key: 'new', className: 'hss_btn', title: '새 세션 (⌘T)', onClick: () => this.newSession()}, icon(UI_ICONS.plus, 14))
      ];
      if (collapsed) {
        return h('div', null, h('style', null, css), h('div', {className: 'hss_bar'}, topButtons));
      }
      return h(
        'div',
        null,
        h('style', null, css),
        h('div', {className: 'hss_bar'}),
        h(
          'div',
          {className: 'hss_root'},
          h('div', {className: 'hss_top'}, topButtons),
          this.renderUsage(),
          h(
            'div',
            {className: 'hss_section'},
            this.renderSection(tabs),
            waitingCount
              ? h(
                  'button',
                  {className: 'hss_waiting', title: '다음 입력 대기 창으로 이동 (⌘⇧J)', onClick: this.nextWaiting},
                  h('span', {className: 'hss_dot'}),
                  `입력 대기 ${waitingCount}`
                )
              : null
          ),
          h(
            'div',
            {className: 'hss_list', onDragOver: e => this.state.drag && e.preventDefault(), onDrop: e => this.onDrop(e, tabs)},
            tabs.map(tab => this.renderItem(tab, tabs))
          ),
          h('div', {className: `hss_resize ${resizing ? 'hss_resizing' : ''}`, onMouseDown: this.onResizeStart, onDoubleClick: () => this.setLayout({width: DEFAULT_WIDTH})})
        ),
        preview
          ? h('div', {className: 'hss_preview', style: {top: Math.max(TOP_BAR, Math.min(preview.top, window.innerHeight - 200)), right: width + 8}}, preview.text)
          : null
      );
    }
    renderSection(tabs) {
      if (tabs.length > 1) return h('span', {className: 'hss_sectionLabel'}, `탭 ${tabs.length}`);
      const shared = tabs[0] && this.sharedCwd(tabs[0]);
      if (!shared) return h('span', null);
      return h(
        'span',
        {className: 'hss_sectionCwd', title: shared.dir},
        h('span', {className: 'hss_path'}, shortPath(shared.dir)),
        shared.branch ? h('span', {className: 'hss_branch'}, icon(UI_ICONS.branch, 11), h('span', null, shared.branch)) : null
      );
    }
    renderUsage() {
      const rows = usageRows(this.state.claudeRate, this.state.codexRate);
      if (!rows.length) return null;
      return h(
        'div',
        {className: 'hss_usage'},
        rows.map((r, i) =>
          h(
            'div',
            {key: r.tool + r.label, className: 'hss_usageRow'},
            h('span', {className: 'hss_usageTool'}, i === 0 || rows[i - 1].tool !== r.tool ? r.tool : ''),
            h('span', {className: 'hss_usageLabel'}, r.label),
            h('span', {className: 'hss_usageBar'}, h('span', {style: {width: `${Math.min(100, r.pct)}%`, background: pctColor(r.pct)}})),
            h('span', {className: 'hss_usagePct'}, `${Math.round(r.pct)}%`),
            h('span', {className: 'hss_usageReset'}, resetLabel(r.resetsAt))
          )
        )
      );
    }
  }

  return class extends React.Component {
    render() {
      const p = this.props;
      if (!p.sidebarTermGroups) return h(Hyper, p);
      const sidebar = h(
        Boundary,
        {key: 'hyper-session-sidebar'},
        h(Sidebar, {
          sessions: p.sidebarSessions,
          activeUid: p.sidebarActiveUid,
          termGroups: p.sidebarTermGroups,
          state: p.sidebarState,
          activity: p.sidebarActivity,
          colors: p.sidebarColors || {},
          fg: p.sidebarFg,
          bg: p.sidebarBg,
          border: p.sidebarBorder,
          activate: p.sidebarActivate,
          reorder: p.sidebarReorder,
          setMeta: p.sidebarSetMeta
        })
      );
      return h(Hyper, Object.assign({}, p, {customInnerChildren: [].concat(p.customInnerChildren || [], sidebar)}));
    }
  };
};
