'use strict';

const byId = id => document.getElementById(id);
const world = byId('world');
const map = byId('map');
const svgNS = 'http://www.w3.org/2000/svg';
const stations = new Map();
let activeLine;

function project(lat, lon) {
  const size = 256 * 4096;
  const radians = lat * Math.PI / 180;
  return [(lon + 180) / 360 * size - 930816,
    (1 - Math.asinh(Math.tan(radians)) / Math.PI) / 2 * size - 412672];
}

for (const row of rail.split('\n')) {
  if (row.includes('|')) {
    const [, name, color] = row.split('|');
    activeLine = {name,color};
  } else {
    const [id, reading, lat, lon] = row.split(',');
    if (!stations.has(id)) {
      const [anchorLon,anchorLat,platformRadius=0] = stationAnchors[id] ?? [Number(lon),Number(lat)];
      const [x, y] = project(anchorLat,anchorLon);
      stations.set(id, {id, name:id.split('@')[0], reading, x, y, platformRadius, lines: []});
    }
    const station = stations.get(id);
    if (!station.lines.some(line => line.color === activeLine.color)) station.lines.push(activeLine);
  }
}

for (const [group,name,reading,lon,lat,color,lineName] of kanto.stations) {
  const id = 'n02:'+group;
  const [anchorLon,anchorLat,platformRadius=0] = stationAnchors[id] ?? [lon,lat];
  const [x,y] = project(anchorLat,anchorLon);
  stations.set(id,{id,name,reading,x,y,platformRadius,lines:[{name:lineName,color}]});
}

const saveKey = 'eki-tanken-v1';
let completed = new Set();
try {
  const saved = JSON.parse(localStorage.getItem(saveKey) || '[]');
  const mergedStations = new Map([
    ['n02:003570','早稲田'], ['n02:003785','東京'], ['n02:003390','池袋'], ['n02:004301','武蔵小杉']
  ]);
  completed = new Set(saved.map(id => mergedStations.get(id) ?? id).filter(id => stations.has(id)));
} catch {}
let selected, answer = '', mode = 'main', resolved = false;
const camera = {x: 0, y: 0, scale: 1};
let fitScale = 1, initialScale = 1, fittedWidth = 0, fittedHeight = 0;
const bounds = [...stations.values()].reduce((box, {x,y}) => ({
  left: Math.min(box.left,x), right: Math.max(box.right,x),
  top: Math.min(box.top,y), bottom: Math.max(box.bottom,y)
}), {left:Infinity,right:-Infinity,top:Infinity,bottom:-Infinity});

function svg(tag, attrs, parent = world) {
  const el = document.createElementNS(svgNS, tag);
  for (const [key,value] of Object.entries(attrs)) el.setAttribute(key,value);
  parent.append(el);
  return el;
}

const offsetX = 930816, offsetY = 412672;
const tiles = svg('g',{'pointer-events':'none'});
const visibleTiles = new Map();

function drawTiles() {
  const level = Math.max(8,Math.min(14,12+Math.round(Math.log2(camera.scale))));
  const size = 256 * 2**(12-level);
  const left = Math.floor((offsetX-camera.x/camera.scale)/size);
  const right = Math.floor((offsetX+(map.clientWidth-camera.x)/camera.scale)/size);
  const top = Math.floor((offsetY-camera.y/camera.scale)/size);
  const bottom = Math.floor((offsetY+(map.clientHeight-camera.y)/camera.scale)/size);
  const wanted = new Set();
  for (let x=left; x<=right; x++) {
    for (let y=top; y<=bottom; y++) {
      if (x<0 || y<0 || x>=2**level || y>=2**level) continue;
      const key = level+'/'+x+'/'+y;
      wanted.add(key);
      if (!visibleTiles.has(key)) {
        visibleTiles.set(key,svg('image',{x:x*size-offsetX,y:y*size-offsetY,width:size,height:size,
          href:'https://cyberjapandata.gsi.go.jp/xyz/blank/'+key+'.png',opacity:.82},tiles));
      }
    }
  }
  for (const [key,tile] of visibleTiles) {
    if (!wanted.has(key)) { tile.remove(); visibleTiles.delete(key); }
  }
}

const lineShape = {fill:'none','stroke-linecap':'round','stroke-linejoin':'round','vector-effect':'non-scaling-stroke'};
const regionalPaths = kanto.routes.map(([, ,color,chains]) => ({
  color,
  d:chains.map(chain => 'M'+chain.map(([lon,lat]) => project(lat,lon)
    .map(value => Math.round(value*10)/10).join(',')).join('L')).join('')
}));
const network = svg('g',{'pointer-events':'none'});
for (const {d} of regionalPaths) {
  svg('path',{...lineShape,d,stroke:'white','stroke-width':6},network);
}
for (const {d,color} of regionalPaths) {
  svg('path',{...lineShape,d,stroke:color,'stroke-width':4},network);
}
const markersBySize = [...stations.values()].sort((a,b) => b.platformRadius-a.platformRadius);
for (const station of markersBySize) {
  const group = svg('g',{class:'station-dot',tabindex:0,role:'button'});
  station.group = group;
  station.hit = svg('circle',{class:'hit',r:16},group);
  station.ring = svg('circle',{class:'ring',r:6.5,stroke:station.lines[0].color,'stroke-width':2.5},group);
  station.label = svg('text',{x:0,y:-15,'text-anchor':'middle',fill:'#2d2347',stroke:'white',
    'stroke-width':4,'paint-order':'stroke','font-weight':900,'font-size':13},group);
  group.addEventListener('keydown',event => {
    if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); openQuiz(station); }
  });
}
const attribution = document.createElement('a');
attribution.href = 'https://maps.gsi.go.jp/development/ichiran.html#blank';
attribution.target = '_blank';
attribution.rel = 'noopener';
attribution.textContent = '地理院タイル（白地図）';
const railCredit = document.createElement('a');
railCredit.href = 'https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-N02-2025.html';
railCredit.target = '_blank';
railCredit.rel = 'noopener';
railCredit.textContent = '国土数値情報（鉄道）を加工';
const readingCredit = document.createElement('a');
readingCredit.href = 'reading-sources.html';
readingCredit.textContent = '駅名の読みの出典';
const credits = document.createElement('div');
credits.className = 'attribution';
credits.append(railCredit,readingCredit,attribution);
map.parentElement.append(credits);

function updateStations() {
  for (const station of stations.values()) {
    const done = completed.has(station.id);
    station.label.textContent = done ? station.name : '';
    station.group.setAttribute('aria-label',done ? station.name : station.lines[0].name+'の まだ白い駅');
    station.ring.setAttribute('fill',done ? station.lines[0].color : 'white');
    const borderColor = station.platformRadius >= 1.5 ? '#3e3658' : station.lines[0].color;
    station.ring.setAttribute('stroke',done ? '#fff' : borderColor);
  }
}

let drawnScale = 0;
let pendingFrame = 0;
function draw() {
  drawTiles();
  world.setAttribute('transform','translate('+camera.x+' '+camera.y+') scale('+camera.scale+')');
  if (camera.scale === drawnScale) return;
  drawnScale = camera.scale;
  const radius = Math.max(2.75,Math.min(6.5,4.5+2*(camera.scale/initialScale-1)));
  for (const station of stations.values()) {
    const markerRadius = Math.max(radius,station.platformRadius*camera.scale+3);
    station.markerRadius = markerRadius;
    station.ring.setAttribute('r',markerRadius);
    station.hit.setAttribute('r',Math.max(16,markerRadius+4));
    station.label.setAttribute('y',-markerRadius-7);
    station.group.setAttribute('transform','translate('+station.x+' '+station.y+') scale('+1/camera.scale+')');
  }
}

function queueDraw() {
  if (pendingFrame) return;
  pendingFrame = requestAnimationFrame(() => {
    pendingFrame = 0;
    if (map.clientWidth && map.clientHeight) draw();
  });
}

function fit() {
  const width = map.clientWidth, height = map.clientHeight;
  fittedWidth = width;
  fittedHeight = height;
  fitScale = Math.min(Math.max(1,width-48)/(bounds.right-bounds.left),Math.max(1,height-48)/(bounds.bottom-bounds.top));
  initialScale = Math.max(fitScale,Math.min(Math.max(1,width-48)/540,Math.max(1,height-48)/410));
  const [centerX,centerY] = project(35.687,139.728);
  camera.scale = initialScale;
  camera.x = width/2 - centerX*camera.scale;
  camera.y = height/2 - centerY*camera.scale;
  draw();
}
new ResizeObserver(() => {
  const {clientWidth:width,clientHeight:height} = map;
  if (width && height && (width !== fittedWidth || height !== fittedHeight)) fit();
}).observe(map);

function zoom(scale, x, y, fromX = x, fromY = y) {
  const next = Math.max(fitScale*.75,Math.min(initialScale*12,scale));
  camera.x = x - (fromX-camera.x)*next/camera.scale;
  camera.y = y - (fromY-camera.y)*next/camera.scale;
  camera.scale = next;
  queueDraw();
}

function local(event) {
  const rect = map.getBoundingClientRect();
  return {x:event.clientX-rect.left,y:event.clientY-rect.top};
}
const pointers = new Map();
let gestureMoved = false, origin;
map.addEventListener('click',event => {
  if (gestureMoved) return;
  const {x,y} = local(event);
  let nearest, distance = Infinity;
  for (const station of stations.values()) {
    const candidate = Math.hypot(x-camera.x-station.x*camera.scale,y-camera.y-station.y*camera.scale);
    if (candidate <= Math.max(16,station.markerRadius+4) && candidate < distance) {
      nearest = station;
      distance = candidate;
    }
  }
  if (nearest) openQuiz(nearest);
});
map.addEventListener('pointerdown', event => {
  if (event.button !== 0) return;
  const point = local(event);
  if (!pointers.size) { gestureMoved = false; origin = point; }
  pointers.set(event.pointerId,point);
  if (pointers.size > 1) gestureMoved = true;
  event.target.setPointerCapture(event.pointerId);
});
map.addEventListener('pointermove', event => {
  const old = pointers.get(event.pointerId);
  if (!old) return;
  const next = local(event);
  const other = [...pointers.entries()].find(([id]) => id !== event.pointerId)?.[1];
  if (other) {
    const oldSpan = Math.hypot(old.x-other.x,old.y-other.y);
    const newSpan = Math.hypot(next.x-other.x,next.y-other.y);
    zoom(camera.scale*(oldSpan > 1 ? newSpan/oldSpan : 1),(next.x+other.x)/2,(next.y+other.y)/2,(old.x+other.x)/2,(old.y+other.y)/2);
  } else if (gestureMoved || Math.hypot(next.x-origin.x,next.y-origin.y) > 5) {
    gestureMoved = true;
    camera.x += next.x-old.x;
    camera.y += next.y-old.y;
    queueDraw();
  }
  pointers.set(event.pointerId,next);
  map.classList.toggle('dragging',gestureMoved);
});
for (const type of ['pointerup','pointercancel','lostpointercapture']) {
  map.addEventListener(type,event => {
    pointers.delete(event.pointerId);
    if (!pointers.size) map.classList.remove('dragging');
  });
}
map.addEventListener('wheel',event => {
  event.preventDefault();
  const {x,y} = local(event);
  zoom(camera.scale*Math.exp(-event.deltaY*.002),x,y);
},{passive:false});

const keyboard = byId('keyboard');
const mainKeys = [
  ['あ','か','さ','た','な','は','ま','や','ら','わ'],
  ['い','き','し','ち','に','ひ','み','','り',''],
  ['う','く','す','つ','ぬ','ふ','む','ゆ','る','を'],
  ['え','け','せ','て','ね','へ','め','','れ',''],
  ['お','こ','そ','と','の','ほ','も','よ','ろ','ん']
];
const extraKeys = [
  ['が','ざ','だ','ば','ぱ','ぁ','ゃ','っ','ゔ','ー'],
  ['ぎ','じ','ぢ','び','ぴ','ぃ','','','',''],
  ['ぐ','ず','づ','ぶ','ぷ','ぅ','ゅ','','',''],
  ['げ','ぜ','で','べ','ぺ','ぇ','','','',''],
  ['ご','ぞ','ど','ぼ','ぽ','ぉ','ょ','','','']
];
const voiced = {'か':'が','き':'ぎ','く':'ぐ','け':'げ','こ':'ご','さ':'ざ','し':'じ','す':'ず','せ':'ぜ','そ':'ぞ',
  'た':'だ','ち':'ぢ','つ':'づ','て':'で','と':'ど','は':'ば','ひ':'び','ふ':'ぶ','へ':'べ','ほ':'ぼ','う':'ゔ'};
const semi = {'は':'ぱ','ひ':'ぴ','ふ':'ぷ','へ':'ぺ','ほ':'ぽ'};
const small = {'や':'ゃ','ゆ':'ゅ','よ':'ょ','つ':'っ','あ':'ぁ','い':'ぃ','う':'ぅ','え':'ぇ','お':'ぉ'};

const modifiers = [
  ['゛',voiced,'だくてん'], ['゜',semi,'はんだくてん'], ['小',small,'ちいさい文字']
];
const modifierButtons = [];
const extraKana = extraKeys.flat().filter(Boolean);
let usableKana = new Set();

function renderKeyboard(focusToggle = false) {
  keyboard.replaceChildren();
  modifierButtons.length = 0;
  for (const char of (mode === 'main' ? mainKeys : extraKeys).flat()) {
    if (!char) { keyboard.append(document.createElement('span')); continue; }
    const button = addKey(char, () => { if (answer.length < 32) answer += char; refreshAnswer(); });
    button.disabled = !usableKana.has(char) && !modifiers.some(([,variants]) => usableKana.has(variants[char]));
  }
  const toggle = addKey(mode === 'main' ? 'が・ぱ・ゃ' : 'あいうえお',() => {
    mode = mode === 'main' ? 'extra' : 'main';
    renderKeyboard(true);
  },'fn');
  toggle.setAttribute('aria-pressed',String(mode === 'extra'));
  toggle.disabled = mode === 'main' && !extraKana.some(char => usableKana.has(char));
  for (const [label,variants,aria] of modifiers) {
    modifierButtons.push([addKey(label,() => changeLast(variants),'special',aria),variants]);
  }
  refreshAnswer();
  if (focusToggle) toggle.focus();
}
let typingAudio;
function playTypingSound() {
  const AudioContext = window.AudioContext ?? window.webkitAudioContext;
  if (!AudioContext) return;
  try {
    typingAudio ??= new AudioContext();
    if (typingAudio.state === 'suspended') typingAudio.resume().catch(() => {});
    const now = typingAudio.currentTime;
    const tap = typingAudio.createOscillator();
    const volume = typingAudio.createGain();
    tap.type = 'triangle';
    tap.frequency.setValueAtTime(740,now);
    tap.frequency.exponentialRampToValueAtTime(300,now+.035);
    volume.gain.setValueAtTime(.0001,now);
    volume.gain.exponentialRampToValueAtTime(.12,now+.003);
    volume.gain.exponentialRampToValueAtTime(.0001,now+.048);
    tap.connect(volume).connect(typingAudio.destination);
    tap.start(now);
    tap.stop(now+.05);
  } catch {}
}

function addKey(label, handler, style = '', aria = '') {
  const button = document.createElement('button');
  button.className = 'key '+style;
  button.textContent = label;
  if (aria) button.setAttribute('aria-label',aria);
  button.onclick = () => { playTypingSound(); handler(); };
  keyboard.append(button);
  return button;
}
function availableVariant(variants) {
  const last = answer.slice(-1);
  const candidate = variants[last] ?? Object.keys(variants).find(key => variants[key] === last);
  return usableKana.has(candidate) ? candidate : '';
}
function changeLast(variants) {
  const next = availableVariant(variants);
  if (next) answer = answer.slice(0,-1)+next;
  refreshAnswer();
}
function refreshAnswer() {
  byId('answer').textContent = answer;
  byId('check').disabled = !answer;
  byId('erase').disabled = !answer;
  for (const [button,variants] of modifierButtons) button.disabled = !availableVariant(variants);
}
function showStationRoutes(station) {
  const container = byId('station-routes');
  const operators = new Map();
  for (const index of stationRoutes.stations[station.id]) {
    const [operator,name,color] = stationRoutes.routes[index];
    if (!operators.has(operator)) {
      const group = document.createElement('div');
      group.className = 'route-group';
      const heading = document.createElement('h2');
      heading.textContent = operator;
      const list = document.createElement('ul');
      group.append(heading,list);
      operators.set(operator,{group,list});
    }
    const item = document.createElement('li');
    item.style.setProperty('--line-color',color);
    item.textContent = name;
    operators.get(operator).list.append(item);
  }
  container.replaceChildren(...[...operators.values()].map(({group}) => group));
  container.scrollTop = 0;
}

const stationKana = byId('station-kana');
let hintTimer;
function scheduleFurigana() {
  window.clearTimeout(hintTimer);
  if (!selected || resolved || !stationKana.hidden) return;
  hintTimer = window.setTimeout(() => {
    stationKana.textContent = selected.reading;
    stationKana.hidden = false;
  },5000);
}
for (const event of ['pointerdown','keydown','wheel','click']) {
  byId('quiz').addEventListener(event,scheduleFurigana,{passive:true});
}

function openQuiz(station) {
  selected = station;
  usableKana = new Set(station.reading);
  answer = '';
  byId('celebration').replaceChildren();
  mode = 'main';
  resolved = false;
  byId('station-name').textContent = station.name;
  stationKana.hidden = true;
  stationKana.textContent = '';
  scheduleFurigana();
  byId('map-screen').hidden = true;
  byId('quiz').hidden = false;
  showStationRoutes(station);
  byId('result').hidden = true;
  byId('entry').hidden = keyboard.hidden = document.querySelector('.actions').hidden = false;
  renderKeyboard();
  byId('station').focus({preventScroll:true});
  byId('quiz').scrollTop = 0;
}
function closeQuiz() {
  const previous = selected;
  selected = null;
  window.clearTimeout(hintTimer);
  byId('quiz').hidden = true;
  byId('map-screen').hidden = false;
  previous?.group.focus({preventScroll:true});
}
function finish() {
  if (!selected || resolved) return;
  resolved = true;
  window.clearTimeout(hintTimer);
  const correct = answer === selected.reading;
  if (correct) {
    completed.add(selected.id);
    try { localStorage.setItem(saveKey, JSON.stringify([...completed])); } catch {}
    updateStations();
  }
  byId('result-title').textContent = correct ? '🎉 せいかい！' : 'おしい！ こたえは…';
  byId('reading').textContent = selected.reading;
  byId('again').textContent = correct ? 'つぎの えきを えらぶ' : 'もういちど やる';
  byId('again').onclick = correct ? closeQuiz : () => openQuiz(selected);
  byId('entry').hidden = keyboard.hidden = document.querySelector('.actions').hidden = true;
  byId('result').hidden = false;
  if (correct) celebrate();
  byId('again').focus({preventScroll:true});
}
function celebrate() {
  const train = document.createElement('div');
  train.className = 'passing-train';
  train.style.setProperty('--train-color',selected.lines[0].color);
  for (let i=0;i<3;i++) train.append(document.createElement('span'));
  train.addEventListener('animationend',() => train.remove(),{once:true});
  byId('celebration').replaceChildren(train);
}
byId('close').onclick = closeQuiz;
byId('erase').onclick = () => { playTypingSound(); answer = answer.slice(0,-1); refreshAnswer(); };
byId('check').onclick = finish;
document.addEventListener('keydown',event => {
  if (selected && event.key === 'Escape') closeQuiz();
});
updateStations();
