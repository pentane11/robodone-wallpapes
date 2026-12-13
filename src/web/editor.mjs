import { months, gifGrid, emptyBoard, resized, stroke, fit, placedLayer, dateRect, dateDefault, clamp, contains,
  formatTime, formatDate, Countdown, countdownLabel, timeColors } from './model.mjs';
import { Animation } from './gif.mjs';
import { PixelDisplay, outputRect, syncCanvas } from './pixels.mjs';

const $ = id => document.getElementById(id);
const findAll = query => document.querySelectorAll(query);
const preferences = await window.studio.settings();
const position = (value, fallback) => ({
  x: clamp(Number.isFinite(value?.x) ? value.x : fallback.x, -0.95, 0.95),
  y: clamp(Number.isFinite(value?.y) ? value.y : fallback.y, -0.95, 0.95),
});
const layer = (value, scale) => ({ ...position(value, { x: 0, y: 0 }), scale: clamp(Number(value?.scale) || scale, 20, 200) });
const validColor = value => typeof value === 'string' && /^#[a-f0-9]{6}$/i.test(value);
const clockColor = validColor(preferences.color) ? preferences.color : '#67e8be';
const prefs = {
  clock: layer(preferences.clock, 72),
  date: { ...position(preferences.date, dateDefault), scale: clamp(Number(preferences.date?.scale) || 100, 20, 150),
    font: typeof preferences.date?.font === 'string' ? preferences.date.font : 'mono',
    color: validColor(preferences.date?.color) ? preferences.date.color : clockColor,
    outline: preferences.date?.outline === true },
  background: { ...layer(preferences.background, 100), source: preferences.background?.source ?? null },
  font: typeof preferences.font === 'string' ? preferences.font : 'mono',
  color: clockColor,
  outline: preferences.outline !== false, warning: preferences.warning !== false,
  seconds: preferences.seconds === true, showDate: preferences.showDate !== false,
  clockVisible: preferences.clockVisible !== false, shape: preferences.shape === 'round' ? 'round' : 'square',
  gifScale: Number(preferences.gifScale) || 12, backgroundScale: Number(preferences.backgroundScale) || 12,
  soundMonth: Number.isInteger(preferences.soundMonth) && months[preferences.soundMonth - 1] ? preferences.soundMonth : null,
  volume: Number.isFinite(preferences.volume) ? clamp(preferences.volume, 0, 100) : 42,
};
let board = emptyBoard(), baseline = JSON.stringify(board), boardTitle = '名称未設定';
let undo = [], redo = [], tool = 'pen', mode = 'time', timing = 'clock', activeDisplay = null;
let output = { displays: [], active: false, wanted: false }, frame, hotArea, grabbing, previewRedraw = true, lastFrame = '';
let armed = false, cue, soundURL, soundGeneration = 0;
let text = '', textColor = '#67e8be', noticeTimer;
let monthDestination;
const countdown = new Countdown();
const gif = new Animation(), background = new Animation();
const pixelStage = document.createElement('canvas');
const ctx = pixelStage.getContext('2d', { willReadFrequently: true });
const preview = new PixelDisplay($('preview'));

function settingsChanged() { window.studio.saveSettings(prefs); }
function warn(error) {
  const message = $('notice');
  message.textContent = error instanceof Error ? error.message : String(error);
  message.hidden = false;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => { message.hidden = true; }, 5200);
}
const click = (id, action) => $(id).addEventListener('click', () => Promise.resolve().then(action).catch(warn));
const change = (id, action, event = 'change') => $(id).addEventListener(event, e => action(e.target));

function currentTime() {
  return timing === 'clock' ? formatTime(new Date(), prefs.seconds) : countdownLabel(countdown.remaining(performance.now()) / 1000);
}

function updateDisplay(info) {
  if (!info) return;
  const target = $('displays');
  const signature = info.displays.map(d => `${d.id}:${d.label}`).join('|');
  if (target.dataset.list !== signature) {
    target.dataset.list = signature;
    target.replaceChildren();
    if (!info.displays.length) target.add(new Option('拡張ディスプレイ未検出', ''));
    for (const display of info.displays) target.add(new Option(display.label, String(display.id)));
  }
  if (info.displays.some(display => display.id === info.selected)) activeDisplay = info.selected;
  else if (!info.displays.some(display => display.id === activeDisplay)) activeDisplay = info.displays[0]?.id ?? null;
  if (activeDisplay !== null) target.value = String(activeDisplay);
  target.disabled = info.displays.length === 0;
  output = info;
  const status = $('outputStatus');
  status.textContent = info.active ? '● 出力中' : info.wanted ? '○ 再接続待ち' : '待機中';
  status.toggleAttribute('data-live', info.active);
  const button = $('outputToggle');
  button.textContent = info.wanted ? '全画面出力を終了' : '全画面出力を開始';
  button.className = info.wanted ? 'live' : 'accent';
  button.disabled = activeDisplay === null && !info.wanted;
  $('outputHelp').textContent = info.active ? 'Escで終了' : info.wanted ? '画面が再接続されると出力を再開' : 'Windowsのディスプレイ設定で「拡張」を選びます';
  if (info.active && frame) window.studio.frame(frame);
  repaint();
}
window.studio.onDisplays(updateDisplay);
click('outputToggle', async () => updateDisplay(await window.studio.setOutput(output.wanted ? null : activeDisplay)));
change('displays', e => {
  activeDisplay = e.value ? Number(e.value) : null;
  if (output.wanted) window.studio.setOutput(activeDisplay).then(updateDisplay).catch(warn);
});

function changeMode(next) {
  if (mode === 'gif' && next !== mode && gif.playing) gif.toggle();
  mode = next;
  for (const button of findAll('[data-mode]')) button.setAttribute('aria-pressed', String(mode === button.dataset.mode));
  for (const panel of findAll('[data-panel]')) panel.hidden = panel.dataset.panel !== mode;
  preview.canvas.style.cursor = mode === 'drawing' ? 'crosshair' : '';
  $('coordinates').textContent = '';
  repaint();
}
for (const button of findAll('[data-mode]')) button.onclick = () => changeMode(button.dataset.mode);
function changeTiming(next) {
  timing = next;
  $('timerControls').hidden = next !== 'timer';
  $('dateOptions').hidden = next !== 'clock';
  $('clockVisibleLabel').textContent = next === 'clock' ? '時計を表示' : 'タイマーを表示';
  for (const button of findAll('[data-timing]')) button.setAttribute('aria-pressed', String(timing === button.dataset.timing));
  repaint();
}
for (const button of findAll('[data-timing]')) button.onclick = () => changeTiming(button.dataset.timing);
for (const button of findAll('[data-shape]')) button.onclick = () => {
  prefs.shape = button.dataset.shape;
  syncAppearance();
  settingsChanged();
  repaint();
};
for (const button of findAll('[data-tool]')) button.onclick = () => selectTool(button.dataset.tool);
function selectTool(next) {
  tool = next;
  for (const button of findAll('[data-tool]')) button.setAttribute('aria-pressed', String(tool === button.dataset.tool));
}
for (const color of timeColors) {
  const button = document.createElement('button');
  const swatch = document.createElement('span');
  const value = '#' + color.toString(16).padStart(6, '0');
  swatch.style.background = value;
  button.setAttribute('aria-label', value);
  button.className = 'swatch';
  button.append(swatch);
  button.onclick = () => { $('penColor').value = value; selectTool('pen'); };
  $('swatches').append(button);
}

function toHex(value) { return Number.parseInt(value.slice(1), 16); }
function currentSoundMonth() {
  return prefs.soundMonth || background.month || new Date().getMonth() + 1;
}
function updateSound() {
  $('soundEnabled').checked = armed;
  $('soundName').textContent = `${currentSoundMonth()}月  ${months[currentSoundMonth() - 1]}${prefs.soundMonth ? '' : '  ·  自動'}`;
  $('soundDialog').setAttribute('aria-pressed', String(armed));
  $('soundDialog').title = cue && !cue.paused ? '再生中' : armed ? '終了音オン' : '終了音オフ';
}
function stopSound() {
  soundGeneration++;
  if (cue) { cue.pause(); cue.removeAttribute('src'); cue = null; }
  if (soundURL) { URL.revokeObjectURL(soundURL); soundURL = null; }
  updateSound();
}
async function playEnd() {
  if (!armed) return;
  stopSound();
  const run = soundGeneration;
  const bytes = await window.studio.asset('sound', currentSoundMonth());
  if (!armed || run !== soundGeneration) return;
  soundURL = URL.createObjectURL(new Blob([bytes], { type: 'audio/wav' }));
  cue = new Audio(soundURL);
  cue.volume = prefs.volume / 100;
  cue.addEventListener('ended', stopSound, { once: true });
  await cue.play();
  updateSound();
}
change('soundEnabled', e => { armed = e.checked; if (!armed) stopSound(); updateSound(); });
change('soundVolume', e => { prefs.volume = Number(e.value); if (cue) cue.volume = prefs.volume / 100; settingsChanged(); }, 'input');
click('automaticSound', () => { prefs.soundMonth = null; settingsChanged(); updateSound(); });

async function loadAnimation(target, resource, month = null, remember = true) {
  if (!resource) return;
  if (!await target.load(resource, month ?? monthFromName(resource.title))) return;
  if (target === background && remember) {
    prefs.background.source = resource.source ?? 'file';
    if (prefs.background.source === 'file') window.studio.confirmGIF(resource.key);
    else window.studio.clearGIF();
    settingsChanged();
  }
  repaint();
}
function monthFromName(name) {
  const match = /^(\d{2})_/.exec(name ?? '');
  return months[Number(match?.[1]) - 1] ? Number(match[1]) : null;
}
async function bundled(target, month, remember = true) {
  const resource = await window.studio.asset(month ? 'gif' : 'christmas', month);
  await loadAnimation(target, { ...resource, source: month ? 'month:' + month : 'christmas' }, month || 12, remember);
}
click('pickGif', async () => loadAnimation(gif, await window.studio.pickGIF('gif')));
click('pickBackground', async () => loadAnimation(background, await window.studio.pickGIF('background')));
click('sampleGif', () => bundled(gif, null));
click('sampleBackground', () => bundled(background, null));
click('gifPlayback', () => { gif.toggle(); repaint(); });
click('backgroundPlayback', () => { background.toggle(); repaint(); });
click('clearBackground', () => {
  background.clear();
  prefs.background.source = null;
  window.studio.clearGIF();
  settingsChanged();
  repaint();
});
const monthList = $('monthsList');
for (const [index, title] of months.entries()) {
  const button = document.createElement('button');
  const sub = document.createElement('span');
  button.textContent = `${index + 1}月`;
  sub.textContent = title;
  button.append(sub);
  button.addEventListener('click', async () => {
    $('monthsDialog').close();
    try {
      if (monthDestination === 'sound') {
        prefs.soundMonth = index + 1;
        settingsChanged();
        updateSound();
        $('sound').showModal();
      } else await bundled(monthDestination === 'background' ? background : gif, index + 1);
    } catch (error) { warn(error); }
  });
  monthList.append(button);
}
for (const button of findAll('[data-months]')) button.onclick = () => {
  monthDestination = button.dataset.months;
  if ($('sound').open) $('sound').close();
  $('monthTitle').textContent = monthDestination === 'sound' ? '終了音を選ぶ' : '季節GIFを選ぶ';
  $('monthsDialog').showModal();
};

const scaleLabel = value => { const { width, height } = gifGrid(value); return `${width} × ${height}`; };
for (const [key, outputId] of [['gifScale','gifScaleValue'], ['backgroundScale','backgroundScaleValue']]) {
  $(key).value = prefs[key];
  $(outputId).textContent = scaleLabel(prefs[key]);
  change(key, e => {
    prefs[key] = Number(e.value);
    $(outputId).textContent = scaleLabel(prefs[key]);
    e.setAttribute('aria-valuetext', scaleLabel(prefs[key]));
    settingsChanged();
    repaint();
  }, 'input');
}

function syncAppearance() {
  $('timeFont').value = prefs.font;
  $('timeColor').value = prefs.color;
  $('timeSize').value = prefs.clock.scale;
  $('timeSizeValue').textContent = prefs.clock.scale + '%';
  $('outline').checked = prefs.outline;
  $('warning').checked = prefs.warning;
  $('clockSeconds').checked = prefs.seconds;
  $('showDate').checked = prefs.showDate;
  $('dateFont').value = prefs.date.font;
  $('dateColor').value = prefs.date.color;
  $('dateSize').value = prefs.date.scale;
  $('dateSizeValue').textContent = prefs.date.scale + '%';
  $('dateOutline').checked = prefs.date.outline;
  $('clockVisible').checked = prefs.clockVisible;
  $('soundVolume').value = prefs.volume;
  $('backgroundSize').value = prefs.background.scale;
  $('backgroundX').value = prefs.background.x * 100;
  $('backgroundY').value = prefs.background.y * 100;
  for (const button of findAll('[data-shape]')) button.setAttribute('aria-pressed', String(button.dataset.shape === prefs.shape));
}
for (const [selector, key] of [['outline','outline'], ['warning','warning'], ['clockSeconds','seconds'],
  ['showDate','showDate'], ['clockVisible','clockVisible']]) {
  change(selector, e => { prefs[key] = e.checked; settingsChanged(); repaint(); });
}
change('timeFont', e => { prefs.font = e.value; settingsChanged(); repaint(); });
change('timeColor', e => { prefs.color = e.value; prefs.warning = false; $('warning').checked = false; settingsChanged(); repaint(); }, 'input');
change('timeSize', e => { prefs.clock.scale = Number(e.value); $('timeSizeValue').textContent = e.value + '%'; settingsChanged(); repaint(); }, 'input');
change('dateFont', e => { prefs.date.font = e.value; settingsChanged(); repaint(); });
change('dateColor', e => { prefs.date.color = e.value; settingsChanged(); repaint(); }, 'input');
change('dateSize', e => { prefs.date.scale = Number(e.value); $('dateSizeValue').textContent = e.value + '%'; settingsChanged(); repaint(); }, 'input');
change('dateOutline', e => { prefs.date.outline = e.checked; settingsChanged(); repaint(); });
change('caption', e => { text = e.value; repaint(); }, 'input');
change('textColor', e => { textColor = e.value; repaint(); }, 'input');
for (const [id, key] of [['backgroundSize','scale'], ['backgroundX','x'], ['backgroundY','y']]) {
  change(id, e => { prefs.background[key] = Number(e.value) / (key === 'scale' ? 1 : 100); settingsChanged(); repaint(); }, 'input');
}
click('resetBackground', () => { Object.assign(prefs.background, { scale: 100, x: 0, y: 0 }); syncAppearance(); settingsChanged(); repaint(); });
click('centerClock', () => { Object.assign(prefs.clock, { x: 0, y: 0 }); settingsChanged(); repaint(); });
click('cornerDate', () => { Object.assign(prefs.date, dateDefault); settingsChanged(); repaint(); });

for (const button of findAll('[data-dismiss]')) button.onclick = () => button.closest('dialog').close();
for (const [button, dialog] of [['appearanceDialog','appearance'], ['dateAppearanceDialog','dateAppearance'],
  ['backgroundPlacement','placement'], ['soundDialog','sound']]) {
  click(button, () => { if (dialog === 'sound') updateSound(); $(dialog).showModal(); });
}

function durationInput() {
  const minutes = Number($('minutes').value), seconds = Number($('seconds').value);
  if (!['minutes','seconds'].every(id => $(id).value !== '' && $(id).validity.valid) || minutes + seconds < 1) {
    throw new Error('1秒〜99分59秒を入力してください。');
  }
  return minutes * 60 + seconds;
}
function finishTimer(now) { if (countdown.finish(now)) { repaint(); playEnd().catch(warn); return true; } return false; }
click('timerToggle', () => {
  const now = performance.now();
  if (finishTimer(now)) return;
  if (countdown.running) countdown.pause(now);
  else {
    const entered = durationInput();
    if (countdown.duration !== entered) countdown.reset(entered);
    stopSound();
    countdown.start(now);
  }
  repaint();
});
click('timerReset', () => { countdown.reset(durationInput()); stopSound(); repaint(); });

function checkWrite() {
  return JSON.stringify(board) === baseline || confirm('保存していない変更を破棄しますか？');
}
function boardLoaded(next, title) {
  board = next;
  undo = [];
  redo = [];
  baseline = JSON.stringify(board);
  boardTitle = title;
  boardChanged();
  changeMode('drawing');
}
function boardChanged() {
  const dirty = JSON.stringify(board) !== baseline;
  $('workName').textContent = boardTitle + (dirty ? '  •  未保存' : '');
  $('undo').disabled = !undo.length;
  $('redo').disabled = !redo.length;
  $('gridDialog').textContent = `${board.width} × ${board.height} を変更…`;
  window.studio.setDirty(dirty);
  repaint();
}
function snapshot() { return { ...board, pixels: [...board.pixels] }; }
function remember(previous) {
  undo.push(previous);
  if (undo.length > 80) undo.shift();
  redo = [];
}
click('undo', () => { if (undo.length) { redo.push(snapshot()); board = undo.pop(); boardChanged(); } });
click('redo', () => { if (redo.length) { undo.push(snapshot()); board = redo.pop(); boardChanged(); } });
click('newBoard', () => {
  if (!checkWrite()) return;
  window.studio.clearBoardPath();
  boardLoaded(emptyBoard(), '名称未設定');
});
click('openBoard', async () => {
  if (!checkWrite()) return;
  const result = await window.studio.openBoard();
  if (result) boardLoaded(result.board, result.title);
});
async function save(choose = false) {
  const title = await window.studio.saveBoard(board, choose);
  if (title) { baseline = JSON.stringify(board); boardTitle = title; boardChanged(); }
}
click('saveBoard', () => save());
click('gridDialog', () => { $('columns').value = board.width; $('rows').value = board.height; $('dimensions').showModal(); });
click('applyGrid', () => {
  const width = Number($('columns').value), height = Number($('rows').value);
  if (width !== board.width || height !== board.height) { const old = snapshot(); board = resized(board, width, height); remember(old); boardChanged(); }
  $('dimensions').close();
});

function fontStyle(size, family) {
  const styles = {
    mono: `700 ${size}px "Cascadia Mono", Consolas, monospace`,
    round: `700 ${size}px "Arial Rounded MT Bold", "Yu Gothic UI", sans-serif`,
    gothic: `800 ${size}px "Segoe UI", "Yu Gothic UI", sans-serif`,
    serif: `700 ${size}px "Yu Mincho", Georgia, serif`,
    light: `300 ${size}px "Segoe UI Light", "Yu Gothic UI", sans-serif`,
  };
  return Object.hasOwn(styles, family) ? styles[family] : styles.mono;
}

function layerText(value, rect, { color, font, outline }) {
  if (!value || rect.width <= 0 || rect.height <= 0) return;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const lines = value.split(/\r?\n/).slice(0, 24);
  let low = 2, high = Math.max(2, Math.ceil(rect.height / lines.length / 1.18));
  while (low < high) {
    const size = Math.ceil((low + high) / 2);
    ctx.font = font(size);
    if (lines.every(line => ctx.measureText(line).width <= rect.width * 0.96)) low = size;
    else high = size - 1;
  }
  ctx.font = font(low);
  ctx.fillStyle = color;
  ctx.strokeStyle = '#060405';
  ctx.lineJoin = 'round';
  ctx.lineWidth = Math.max(0.8, low * 0.085);
  const lineHeight = low * 1.16;
  lines.forEach((line, index) => {
    const y = rect.y + rect.height / 2 + (index - (lines.length - 1) / 2) * lineHeight;
    if (outline) ctx.strokeText(line, rect.x + rect.width / 2, y, rect.width);
    ctx.fillText(line, rect.x + rect.width / 2, y, rect.width);
  });
}

function toScreen(rect, width, height) {
  const bounds = outputRect(preview.canvas, { width, height });
  return { x: bounds.x + rect.x / width * bounds.width, y: bounds.y + rect.y / height * bounds.height,
    width: rect.width / width * bounds.width, height: rect.height / height * bounds.height };
}

function makeFrame() {
  const dimensions = mode === 'drawing' ? board : gifGrid(mode === 'gif' ? prefs.gifScale : mode === 'time' && background.frame ? prefs.backgroundScale : 12);
  const { width, height } = dimensions;
  if (pixelStage.width !== width || pixelStage.height !== height) { pixelStage.width = width; pixelStage.height = height; }
  const stage = { x: 0, y: 0, width, height };
  hotArea = {};
  let data;
  if (mode === 'drawing') {
    data = new Uint8ClampedArray(width * height * 4);
    board.pixels.forEach((color, i) => {
      if (color === null) return;
      data[i * 4] = color >> 16; data[i * 4 + 1] = color >> 8 & 255;
      data[i * 4 + 2] = color & 255; data[i * 4 + 3] = 255;
    });
  } else {
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, width, height);
    if (mode === 'gif' && gif.frame) {
      const r = fit(gif.frame.displayWidth, gif.frame.displayHeight, stage);
      ctx.drawImage(gif.frame, r.x, r.y, r.width, r.height);
    } else if (mode === 'text') {
      layerText(text, { x: width * 0.04, y: height * 0.06, width: width * 0.92, height: height * 0.88 },
        { color: textColor, font: size => `800 ${size}px "Yu Gothic UI", Meiryo, sans-serif` });
    } else if (mode === 'time') {
      if (background.frame) {
        const r = placedLayer(stage, prefs.background, background.frame.displayWidth, background.frame.displayHeight);
        ctx.drawImage(background.frame, r.x, r.y, r.width, r.height);
      }
      if (prefs.clockVisible) {
        const r = placedLayer(stage, prefs.clock);
        const labelBounds = { x: r.x, y: r.y + r.height * 0.19, width: r.width, height: r.height * 0.62 };
        let color = prefs.color;
        if (timing === 'timer' && prefs.warning && countdown.remaining(performance.now()) <= 10000) {
          color = countdown.remaining(performance.now()) === 0 ? '#ff6d6e' : '#ffbd61';
        }
        layerText(currentTime(), labelBounds, { color, font: size => fontStyle(size, prefs.font), outline: prefs.outline });
        hotArea.clock = toScreen(labelBounds, width, height);
      }
      if (timing === 'clock' && prefs.showDate) {
        const rect = dateRect(stage, prefs.date);
        layerText(formatDate(new Date()), rect, { color: prefs.date.color,
          font: size => fontStyle(size, prefs.date.font), outline: prefs.date.outline });
        hotArea.date = toScreen(rect, width, height);
      }
    }
    data = ctx.getImageData(0, 0, width, height).data;
  }
  return { width, height, shape: prefs.shape, data, drawing: mode === 'drawing' };
}

function hint(element, value) { if (element.textContent !== value) element.textContent = value; }
function repaint() { previewRedraw = true; }
function render() {
  syncCanvas(preview.canvas);
  frame = makeFrame();
  preview.paint(frame, true);
  if (grabbing?.kind && hotArea[grabbing.kind]) {
    const context = preview.canvas.getContext('2d');
    const r = hotArea[grabbing.kind];
    context.strokeStyle = '#67E8BE';
    context.lineWidth = Math.max(1, devicePixelRatio);
    context.setLineDash([4 * devicePixelRatio, 3 * devicePixelRatio]);
    context.strokeRect(r.x, r.y, r.width, r.height);
    context.setLineDash([]);
  }
  if (output.wanted) window.studio.frame(frame);
  hint($('stageTitle'), { drawing: 'キャンバス', gif: 'GIFプレビュー', text: '文字プレビュー', time: timing === 'clock' ? '時計' : 'カウントダウン' }[mode]);
  const stageText = mode === 'drawing' ? `${board.width} × ${board.height}   ·   ${board.pixels.filter(p => p !== null).length} 点灯`
    : mode === 'gif' ? (gif.playing ? '再生中' : '') : mode === 'time' ? (background.playing ? '背景GIF 再生中' : '') : '';
  hint($('stageStatus'), stageText);
  hint($('stageHint'), { drawing: 'クリック / ドラッグで描画', gif: gif.title || 'GIFを開くとここに表示します',
    text: '入力した文字を即時に反映', time: 'プレビューの時計・日付をドラッグして移動' }[mode]);
  hint($('timeValue'), currentTime());
  hint($('gifName'), gif.title || 'GIFを選択');
  hint($('backgroundName'), background.title || '背景なし');
  for (const [id, animation] of [['gifPlayback',gif], ['backgroundPlayback',background]]) {
    $(id).disabled = animation.count <= 1;
    hint($(id), animation.playing ? '一時停止' : '再生');
  }
  hint($('timerToggle'), countdown.running ? '一時停止' : countdown.held > 0 && countdown.held < countdown.duration * 1000 ? '再開' : '開始');
  $('minutes').disabled = $('seconds').disabled = countdown.running;
  previewRedraw = false;
}
new ResizeObserver(repaint).observe(preview.canvas);

function pointer(event) {
  const r = preview.canvas.getBoundingClientRect();
  return { x: (event.clientX - r.left) * preview.canvas.width / r.width,
    y: (event.clientY - r.top) * preview.canvas.height / r.height };
}
function cellAt(value) {
  const region = outputRect(preview.canvas, board);
  if (!contains(region, value)) return null;
  return { x: Math.floor((value.x - region.x) * board.width / region.width),
    y: Math.floor((value.y - region.y) * board.height / region.height) };
}
const display = preview.canvas;
display.addEventListener('pointerdown', e => {
  if (e.button !== 0) return;
  const point = pointer(e);
  if (mode === 'drawing') {
    const target = cellAt(point);
    if (!target) return;
    const color = tool === 'eraser' ? null : toHex($('penColor').value);
    grabbing = { last: target, color, before: snapshot(), changed: stroke(board, target, target, color) };
  } else if (mode === 'time') {
    const kind = ['date', 'clock'].find(key => hotArea?.[key] && contains(hotArea[key], point));
    if (!kind) return;
    grabbing = { kind, point, initial: { ...prefs[kind] } };
  } else return;
  display.setPointerCapture(e.pointerId);
  repaint();
});
display.addEventListener('pointermove', e => {
  const point = pointer(e);
  if (grabbing?.kind) {
    const r = outputRect(display);
    prefs[grabbing.kind].x = clamp(grabbing.initial.x + (point.x - grabbing.point.x) * 2 / r.width, -0.95, 0.95);
    prefs[grabbing.kind].y = clamp(grabbing.initial.y + (point.y - grabbing.point.y) * 2 / r.height, -0.95, 0.95);
    display.style.cursor = 'grabbing';
    repaint();
    return;
  }
  if (mode === 'drawing') {
    const target = cellAt(point);
    $('coordinates').textContent = target ? `列 ${target.x + 1} / 行 ${target.y + 1}` : '';
    if (target && grabbing?.before) {
      if (stroke(board, grabbing.last ?? target, target, grabbing.color)) { grabbing.changed = true; repaint(); }
    }
    if (grabbing?.before) grabbing.last = target;
  } else {
    display.style.cursor = hotArea && Object.values(hotArea).some(rect => contains(rect, point)) ? 'grab' : '';
  }
});
function finishDrag() {
  const previous = grabbing;
  grabbing = null;
  if (previous?.changed) { remember(previous.before); boardChanged(); }
  if (previous?.kind) { settingsChanged(); display.style.cursor = 'grab'; repaint(); }
}
display.addEventListener('pointerup', finishDrag);
display.addEventListener('pointercancel', finishDrag);
display.addEventListener('lostpointercapture', finishDrag);

window.addEventListener('keydown', event => {
  if (event.key === 'Escape' && output.wanted && !document.querySelector('dialog[open]')) {
    event.preventDefault();
    window.studio.setOutput(null).then(updateDisplay).catch(warn);
    return;
  }
  if (event.target.matches?.('input,textarea,select') || document.querySelector('dialog[open]')) return;
  if (event.key.toLowerCase() === 's' && (event.ctrlKey || event.metaKey)) { event.preventDefault(); save(event.shiftKey).catch(warn); }
  if (event.key.toLowerCase() === 'z' && (event.ctrlKey || event.metaKey)) { event.preventDefault(); $(event.shiftKey ? 'redo' : 'undo').click(); }
  if (!event.ctrlKey && !event.metaKey && mode === 'drawing') {
    if (event.key.toLowerCase() === 'p') selectTool('pen');
    if (event.key.toLowerCase() === 'e') selectTool('eraser');
  }
});

function loop(now) {
  finishTimer(now);
  if (mode === 'gif' && gif.playing) gif.tick(now).then(changed => { if (changed && mode === 'gif') repaint(); });
  if (background.playing) background.tick(now).then(changed => { if (changed && mode === 'time') repaint(); });
  const nextTime = currentTime();
  if (lastFrame !== nextTime && mode === 'time') { lastFrame = nextTime; repaint(); }
  if (previewRedraw) render();
  requestAnimationFrame(loop);
}

syncAppearance();
changeTiming('clock');
changeMode('time');
updateSound();
updateDisplay(await window.studio.displays());
if (location.search.includes('smoke')) {
  try {
    const rank = 12;
    await bundled(background, rank, false);
    const ws = gifGrid(21);
    if (background.count < 2 || ws.width !== 336 || ws.height !== 189) throw new Error('Seasonal asset or grid setup failed');
    const bytes = await window.studio.asset('sound', rank);
    if (String.fromCharCode(...bytes.subarray(0, 4)) !== 'RIFF') throw new Error('Seasonal audio header is invalid');
    render();
    const originalDateWidth = hotArea.date.width;
    const originalClockColor = prefs.color;
    $('dateSize').value = 140;
    $('dateSize').dispatchEvent(new Event('input'));
    $('dateFont').value = 'serif';
    $('dateFont').dispatchEvent(new Event('change'));
    $('dateColor').value = '#ff9977';
    $('dateColor').dispatchEvent(new Event('input'));
    $('dateOutline').click();
    $('clockVisible').click();
    render();
    if (prefs.date.font !== 'serif' || prefs.date.color !== '#ff9977' || !prefs.date.outline ||
        prefs.color !== originalClockColor || hotArea.clock || hotArea.date.width <= originalDateWidth) {
      throw new Error('Date appearance did not apply independently of the clock');
    }
    window.studio.reportSmoke({ ok: true, frames: background.count, clock: currentTime(), size: [frame.width, frame.height] });
  } catch (error) {
    window.studio.reportSmoke({ ok: false, error: String(error) });
  }
} else {
  requestAnimationFrame(loop);
  if (prefs.background.source === 'file') window.studio.restoreGIF().then(item => loadAnimation(background, item, null, false)).catch(warn);
  else if (prefs.background.source === 'christmas') bundled(background, null, false).catch(warn);
  else if (typeof prefs.background.source === 'string' && /^month:(\d{1,2})$/.test(prefs.background.source)) {
    bundled(background, Number(prefs.background.source.split(':')[1]), false).catch(warn);
  }
}
