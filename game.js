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

const stationNeighbors = new Map();
for (const [from,to,line,color,path] of stationRides) {
  if (!stationNeighbors.has(from)) stationNeighbors.set(from,[]);
  if (!stationNeighbors.has(to)) stationNeighbors.set(to,[]);
  stationNeighbors.get(from).push({to,line,color,path,reversed:false});
  stationNeighbors.get(to).push({to:from,line,color,path,reversed:true});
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
let fittedWidth = 0, fittedHeight = 0;
const palaceNorthwest = project(35.694,139.739);
const palaceSoutheast = project(35.675,139.765);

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
const stationPaint = svg('defs',{},byId('diagram'));
const stationPalettes = [
  ['solved-station-rainbow',['#d92066','#b85100','#936300','#008246','#007da8','#6543d9','#bb268e']],
  ['solved-station-bright-rainbow',['#ff4e99','#ff963e','#ffe44f','#56ed91','#40ddeb','#8588ff','#f568db']]
];
for (const [id,colors] of stationPalettes) {
  const rainbow = svg('linearGradient',{id,x2:'100%',y2:'20%'},stationPaint);
  colors.forEach((color,index) => {
    svg('stop',{offset:index/(colors.length-1),'stop-color':color},rainbow);
  });
}
const rideTrail = svg('path',{class:'ride-trail',fill:'none','vector-effect':'non-scaling-stroke',display:'none'});
const rideArrival = svg('circle',{class:'ride-arrival','vector-effect':'non-scaling-stroke',display:'none'});
const markersBySize = [...stations.values()].sort((a,b) => b.platformRadius-a.platformRadius);
for (const station of markersBySize) {
  const group = svg('g',{class:'station-dot',tabindex:0,role:'button'});
  station.group = group;
  station.hit = svg('circle',{class:'hit',r:16},group);
  station.ring = svg('circle',{class:'ring',r:6.5,fill:'white',stroke:station.lines[0].color,'stroke-width':2.5},group);
  station.labelGuide = svg('line',{stroke:'#5c526b','stroke-width':1,display:'none','pointer-events':'none'},group);
  station.label = svg('text',{x:0,y:-15,'text-anchor':'middle',fill:'#2d2347',stroke:'white',
    'stroke-width':3,'paint-order':'stroke','font-weight':900,'font-size':14,
    'data-station-id':station.id},group);
  station.label.textContent = station.name;
  station.labelWidth = [...station.name].reduce((width,char) => width+(/[\x00-\x7f]/.test(char) ? 9 : 14),8);
  group.setAttribute('aria-label',station.name);
  group.addEventListener('keydown',event => {
    if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); openQuiz(station); }
  });
}
const rideTrain = svg('g',{class:'ride-train',display:'none'});
svg('rect',{x:-19,y:-10,width:38,height:20,rx:7,fill:'white',stroke:'#2f2542','stroke-width':2},rideTrain);
svg('path',{d:'M-16 4H16',stroke:'#d24c85','stroke-width':4,'stroke-linecap':'round',class:'ride-train-stripe'},rideTrain);
for (const x of [-13,-4,5]) svg('rect',{x,y:-6,width:7,height:6,rx:1.5,fill:'#3c4c69'},rideTrain);
svg('circle',{cx:14,cy:1,r:2,fill:'#f9bb46'},rideTrain);
const nextRide = byId('next-ride');
let rideFrame = 0, rideDestination, rideLeg, arrivingBy, advanceRide, lastRideFrame;

function pauseRide() {
  if (rideFrame) cancelAnimationFrame(rideFrame);
  rideFrame = 0;
  lastRideFrame = undefined;
}

function resumeRide() {
  if (advanceRide && !rideFrame) rideFrame = requestAnimationFrame(advanceRide);
}

function clearRide() {
  pauseRide();
  advanceRide = null;
  rideDestination = null;
  rideLeg = null;
  rideTrail.setAttribute('display','none');
  rideTrain.setAttribute('display','none');
  rideArrival.setAttribute('display','none');
  nextRide.hidden = true;
}

function showRideDestination() {
  pauseRide();
  advanceRide = null;
  if (!rideDestination) return;
  rideArrival.setAttribute('cx',rideDestination.x);
  rideArrival.setAttribute('cy',rideDestination.y);
  rideArrival.setAttribute('r',(rideDestination.markerRadius+7)/camera.scale);
  rideArrival.removeAttribute('display');
  nextRide.textContent = 'つぎは '+rideDestination.name;
  nextRide.hidden = false;
}

function startRide(station,incoming) {
  const neighbors = (stationNeighbors.get(station.id) || [])
    .filter(ride => incoming
      ? ride.line === incoming.line && ride.to !== incoming.from
      : !completed.has(ride.to))
    .map(ride => ({...ride,destination:stations.get(ride.to)}));
  if (!neighbors.length) return;

  const distance = ({destination}) => Math.hypot(destination.x-station.x,destination.y-station.y);
  const {destination,line,color,path,reversed} = neighbors.reduce((best,ride) =>
    distance(ride) < distance(best) ? ride : best);
  if (completed.has(destination.id)) return;

  rideLeg = {from:station.id,line};
  const ordered = reversed ? [...path].reverse() : path;
  const points = ordered.map(([lon,lat]) => project(lat,lon).join(','));
  rideDestination = destination;
  rideTrail.setAttribute('d','M'+points.join('L'));
  rideTrail.style.setProperty('--ride-color',color);
  rideTrain.style.setProperty('--ride-color',color);
  rideArrival.style.setProperty('--ride-color',color);
  rideTrail.removeAttribute('display');
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    showRideDestination();
    return;
  }

  const length = rideTrail.getTotalLength();
  const duration = Math.max(1100,Math.min(2600,length*24));
  let elapsed = 0;
  rideTrain.removeAttribute('display');
  advanceRide = now => {
    rideFrame = 0;
    elapsed += now-(lastRideFrame ?? now);
    lastRideFrame = now;
    const progress = Math.min(1,elapsed/duration);
    const position = length*(progress*progress*(3-2*progress));
    const point = rideTrail.getPointAtLength(position);
    const behind = rideTrail.getPointAtLength(Math.max(0,position-.6));
    const ahead = rideTrail.getPointAtLength(Math.min(length,position+.6));
    const angle = Math.atan2(ahead.y-behind.y,ahead.x-behind.x)*180/Math.PI;
    rideTrain.setAttribute('transform','translate('+point.x+' '+point.y+') scale('+1/camera.scale+') rotate('+angle+')');

    const x = camera.x+point.x*camera.scale, y = camera.y+point.y*camera.scale;
    const margin = 64;
    const panX = Math.max(margin,Math.min(map.clientWidth-margin,x))-x;
    const panY = Math.max(margin,Math.min(map.clientHeight-margin,y))-y;
    if (panX || panY) {
      camera.x += panX;
      camera.y += panY;
      queueDraw();
    }
    if (progress < 1) resumeRide();
    else showRideDestination();
  };
  resumeRide();
}

nextRide.onclick = () => {
  if (!rideDestination) return;
  const station = rideDestination;
  camera.x = map.clientWidth/2-station.x*camera.scale;
  camera.y = map.clientHeight/2-station.y*camera.scale;
  openQuiz(station);
};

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

function updateMarkerSize(station) {
  const radius = Math.max(4.5,station.platformRadius*camera.scale+3);
  station.markerRadius = radius;
  station.ring.setAttribute('r',radius);
  station.hit.setAttribute('r',Math.max(16,radius+4));
}

function updateStation(station) {
  const done = completed.has(station.id);
  station.label.classList.toggle('station-name-solved',done);
  station.ring.classList.toggle('station-ring-solved',done);
  const borderColor = station.platformRadius >= 1.5 ? '#3e3658' : station.lines[0].color;
  station.ring.setAttribute('stroke',done ? '#fff' : borderColor);
  updateMarkerSize(station);
}

const labelDirections = [[0,-1],[0,1],[1,0],[-1,0],[1,-1],[-1,-1],[1,1],[-1,1]];
const labelOffsets = [0,12,26,44,68,96,136];

function drawLabels() {
  const width = map.clientWidth, height = map.clientHeight;
  const visible = [];
  for (const station of markersBySize) {
    const x = camera.x+station.x*camera.scale, y = camera.y+station.y*camera.scale;
    if (x < 0 || y < 0 || x > width || y > height) {
      station.label.setAttribute('display','none');
      station.labelGuide.setAttribute('display','none');
      continue;
    }
    visible.push({station,x,y});
  }

  const placed = [];
  for (const {station,x,y} of visible) {
    const halfWidth = station.labelWidth/2, halfHeight = 10, radius = station.markerRadius;
    let position;

    // Prefer a point close to the marker, then find room farther away for dense interchanges.
    for (const extra of labelOffsets) {
      for (const [dx,dy] of labelDirections) {
        const labelX = Math.max(halfWidth,Math.min(width-halfWidth,x+dx*(radius+halfWidth+5+extra)));
        const labelY = Math.max(halfHeight,Math.min(height-halfHeight-16,y+dy*(radius+halfHeight+5+extra)));
        const box = {left:labelX-halfWidth,right:labelX+halfWidth,top:labelY-halfHeight,bottom:labelY+halfHeight};
        if (placed.some(other => box.left < other.right && box.right > other.left &&
          box.top < other.bottom && box.bottom > other.top)) continue;
        if (visible.some(marker => {
          const nearX = Math.max(box.left,Math.min(box.right,marker.x));
          const nearY = Math.max(box.top,Math.min(box.bottom,marker.y));
          return Math.hypot(nearX-marker.x,nearY-marker.y) < marker.station.markerRadius;
        })) continue;

        position = {labelX,labelY,box};
        break;
      }
      if (position) break;
    }

    // In small viewports keep every station name readable, even if no vacant slot is nearby.
    const labelX = position?.labelX ?? Math.max(halfWidth,Math.min(width-halfWidth,x));
    const labelY = position?.labelY ?? Math.max(halfHeight,Math.min(height-halfHeight-16,y-radius-halfHeight-5));
    if (position) placed.push(position.box);
    station.label.setAttribute('x',labelX-x);
    station.label.setAttribute('y',labelY-y+5);
    station.label.setAttribute('display','');
    const dx = labelX-x, dy = labelY-y;
    const distance = Math.hypot(dx,dy);
    if (distance > radius+halfWidth+10) {
      const edge = Math.min((halfWidth+2)/Math.abs(dx),(halfHeight+2)/Math.abs(dy));
      station.labelGuide.setAttribute('x1',dx*radius/distance);
      station.labelGuide.setAttribute('y1',dy*radius/distance);
      station.labelGuide.setAttribute('x2',dx*(1-edge));
      station.labelGuide.setAttribute('y2',dy*(1-edge));
      station.labelGuide.setAttribute('display','');
    } else {
      station.labelGuide.setAttribute('display','none');
    }
  }
}

let drawnScale = 0;
let pendingFrame = 0;
function draw() {
  drawTiles();
  world.setAttribute('transform','translate('+camera.x+' '+camera.y+') scale('+camera.scale+')');
  if (camera.scale !== drawnScale) {
    drawnScale = camera.scale;
    for (const station of stations.values()) {
      updateMarkerSize(station);
      station.group.setAttribute('transform','translate('+station.x+' '+station.y+') scale('+1/camera.scale+')');
    }
  }
  drawLabels();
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
  const centerX = fittedWidth ? (fittedWidth/2-camera.x)/camera.scale : (palaceNorthwest[0]+palaceSoutheast[0])/2;
  const centerY = fittedHeight ? (fittedHeight/2-camera.y)/camera.scale : (palaceNorthwest[1]+palaceSoutheast[1])/2;
  fittedWidth = width;
  fittedHeight = height;
  camera.scale = Math.min(
    Math.max(1,width-24)/(palaceSoutheast[0]-palaceNorthwest[0]),
    Math.max(1,height-24)/(palaceSoutheast[1]-palaceNorthwest[1])
  );
  camera.x = width/2-centerX*camera.scale;
  camera.y = height/2-centerY*camera.scale;
  draw();
}
new ResizeObserver(() => {
  const {clientWidth:width,clientHeight:height} = map;
  if (width && height && (width !== fittedWidth || height !== fittedHeight)) fit();
}).observe(map);

function local(event) {
  const rect = map.getBoundingClientRect();
  return {x:event.clientX-rect.left,y:event.clientY-rect.top};
}
const pointers = new Map();
let gestureMoved = false, origin;
map.addEventListener('click',event => {
  if (gestureMoved) return;
  const labelId = event.target?.getAttribute('data-station-id');
  if (labelId && stations.has(labelId)) {
    openQuiz(stations.get(labelId));
    return;
  }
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
  if (pointers.size === 1 && (gestureMoved || Math.hypot(next.x-origin.x,next.y-origin.y) > 5)) {
    gestureMoved = true;
    if (rideFrame) {
      rideTrain.setAttribute('display','none');
      showRideDestination();
    }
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
  if (event.ctrlKey) return;
  if (rideFrame) {
    rideTrain.setAttribute('display','none');
    showRideDestination();
  }
  const step = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? map.clientHeight : 1;
  camera.x -= event.deltaX*step;
  camera.y -= event.deltaY*step;
  queueDraw();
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
const kanaButtons = [];
const answerBox = byId('answer');
const extraKana = extraKeys.flat().filter(Boolean);
let usableKana = new Set();
let pendingKana = '', guiding = false, modeButton, wrongKeyAnimation;

function renderKeyboard(focusToggle = false) {
  keyboard.replaceChildren();
  modifierButtons.length = 0;
  kanaButtons.length = 0;
  for (const char of (mode === 'main' ? mainKeys : extraKeys).flat()) {
    if (!char) { keyboard.append(document.createElement('span')); continue; }
    const button = addKey(char,() => inputKana(char));
    kanaButtons.push([button,char]);
    button.disabled = !usableKana.has(char) && !modifiers.some(([,variants]) => usableKana.has(variants[char]));
  }
  modeButton = addKey(mode === 'main' ? 'が・ぱ・ゃ' : 'あいうえお',() => {
    mode = mode === 'main' ? 'extra' : 'main';
    renderKeyboard(true);
  },'fn');
  modeButton.setAttribute('aria-pressed',String(mode === 'extra'));
  modeButton.disabled = mode === 'main' && !extraKana.some(char => usableKana.has(char));
  for (const [label,variants,aria] of modifiers) {
    modifierButtons.push([addKey(label,() => applyModifier(variants),'special',aria),variants]);
  }
  refreshAnswer();
  if (focusToggle) modeButton.focus();
}
let gameAudio, trainSound, wheelNoise;

function getGameAudio() {
  const AudioContext = window.AudioContext ?? window.webkitAudioContext;
  if (!AudioContext) return null;
  gameAudio ??= new AudioContext();
  if (gameAudio.state === 'suspended') gameAudio.resume().catch(() => {});
  return gameAudio;
}

function playTypingSound() {
  try {
    const audio = getGameAudio();
    if (!audio) return;
    const now = audio.currentTime;
    const tap = audio.createOscillator();
    const volume = audio.createGain();
    tap.type = 'triangle';
    tap.frequency.setValueAtTime(740,now);
    tap.frequency.exponentialRampToValueAtTime(300,now+.035);
    volume.gain.setValueAtTime(.0001,now);
    volume.gain.exponentialRampToValueAtTime(.12,now+.003);
    volume.gain.exponentialRampToValueAtTime(.0001,now+.048);
    tap.connect(volume).connect(audio.destination);
    tap.start(now);
    tap.stop(now+.05);
  } catch {}
}

function stopCorrectTrainSound() {
  if (!trainSound) return;
  const previous = trainSound;
  trainSound = null;
  previous.gain.setTargetAtTime(0,gameAudio.currentTime,.008);
  window.setTimeout(() => previous.disconnect(),45);
}

function playCorrectTrainSound() {
  try {
    const audio = getGameAudio();
    if (!audio) return;
    stopCorrectTrainSound();
    const start = audio.currentTime+.025;
    const output = audio.createGain();
    output.gain.value = .65;
    output.connect(audio.destination);
    trainSound = output;

    // A soft two-tone horn that swells before the wheel sounds.
    for (const [frequency,peak] of [[277,.115],[349,.065]]) {
      const horn = audio.createOscillator();
      const envelope = audio.createGain();
      horn.type = 'triangle';
      horn.frequency.setValueAtTime(frequency*.85,start);
      horn.frequency.exponentialRampToValueAtTime(frequency,start+.18);
      horn.frequency.exponentialRampToValueAtTime(frequency*.95,start+.52);
      envelope.gain.setValueAtTime(.0001,start);
      envelope.gain.exponentialRampToValueAtTime(peak,start+.14);
      envelope.gain.exponentialRampToValueAtTime(peak*.8,start+.35);
      envelope.gain.exponentialRampToValueAtTime(.0001,start+.56);
      horn.connect(envelope).connect(output);
      horn.start(start);
      horn.stop(start+.57);
    }

    if (!wheelNoise) {
      wheelNoise = audio.createBuffer(1,Math.ceil(audio.sampleRate*.11),audio.sampleRate);
      const samples = wheelNoise.getChannelData(0);
      for (let i=0;i<samples.length;i++) samples[i] = Math.random()*2-1;
    }
    let lastWheel;
    for (const [offset,peak,frequency] of [
      [.51,.24,700],[.61,.18,520],[.84,.22,660],[.94,.17,490],[1.14,.19,615],[1.24,.15,455]
    ]) {
      const at = start+offset;
      const wheel = audio.createBufferSource();
      const resonance = audio.createBiquadFilter();
      const envelope = audio.createGain();
      wheel.buffer = wheelNoise;
      resonance.type = 'bandpass';
      resonance.frequency.value = frequency;
      resonance.Q.value = .8;
      envelope.gain.setValueAtTime(.0001,at);
      envelope.gain.exponentialRampToValueAtTime(peak,at+.009);
      envelope.gain.exponentialRampToValueAtTime(.0001,at+.10);
      wheel.connect(resonance).connect(envelope).connect(output);
      wheel.start(at);
      wheel.stop(at+.11);
      lastWheel = wheel;
    }
    lastWheel.onended = () => {
      if (trainSound === output) {
        output.disconnect();
        trainSound = null;
      }
    };
  } catch {
    stopCorrectTrainSound();
  }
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
function canCompose(char,next) {
  return Boolean(next) && modifiers.some(([,variants]) => variants[char] === next);
}

function inputKana(char) {
  if (!selected || resolved) return;
  const next = selected.reading[answer.length];
  if (char === next) {
    acceptKana(char);
  } else if (canCompose(char,next)) {
    pendingKana = char;
    guiding = true;
    refreshAnswer();
  } else {
    guiding = true;
    refreshAnswer();
    wrongKeyAnimation?.cancel();
    const keyframes = window.matchMedia('(prefers-reduced-motion: reduce)').matches
      ? [{borderColor:'#bd3761'},{borderColor:'#dfd4fb'}]
      : [{transform:'translateX(0)'},{transform:'translateX(-6px)'},{transform:'translateX(6px)'},
        {transform:'translateX(-3px)'},{transform:'translateX(0)'}];
    wrongKeyAnimation = answerBox.animate(keyframes,{duration:230,easing:'ease-out'});
  }
}

function applyModifier(variants) {
  const char = variants[pendingKana];
  if (char && char === selected?.reading[answer.length]) acceptKana(char);
}

function acceptKana(char) {
  answer += char;
  pendingKana = '';
  guiding = false;
  refreshAnswer();
}

function refreshAnswer() {
  answerBox.textContent = answer;
  const next = selected?.reading[answer.length];
  keyboard.classList.toggle('keyboard-guiding',guiding);
  for (const [button,char] of kanaButtons) {
    button.classList.toggle('key-next',char === next || (!pendingKana && canCompose(char,next)));
  }
  for (const [button,variants] of modifierButtons) {
    button.disabled = !pendingKana || variants[pendingKana] !== next;
    button.classList.toggle('key-next',!button.disabled);
  }
  modeButton.classList.toggle('key-next',!pendingKana && (mode === 'main' ? extraKana.includes(next) : !extraKana.includes(next)));
  if (selected && !resolved && answer === selected.reading) completeQuiz();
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
  container.scrollLeft = 0;
}

const stationTitle = byId('station');
const stationRuby = stationTitle.querySelector('ruby');
const stationKana = byId('station-kana');

function fitStationTitle() {
  const available = stationTitle.clientWidth;
  if (!available) return;
  stationTitle.style.removeProperty('font-size');
  const textWidth = Math.max(stationRuby.getBoundingClientRect().width,stationKana.getBoundingClientRect().width);
  if (textWidth > available) {
    const preferredSize = parseFloat(getComputedStyle(stationTitle).fontSize);
    stationTitle.style.fontSize = Math.floor(preferredSize*(available-2)/textWidth)+'px';
  }
}
new ResizeObserver(fitStationTitle).observe(byId('quiz'));


function openQuiz(station) {
  arrivingBy = station === rideDestination ? rideLeg : null;
  pauseRide();
  selected = station;
  usableKana = new Set(station.reading);
  answer = '';
  pendingKana = '';
  guiding = false;
  wrongKeyAnimation?.cancel();
  byId('celebration').replaceChildren();
  mode = 'main';
  resolved = false;
  byId('station-name').textContent = station.name;
  stationKana.textContent = station.reading;
  byId('map-screen').hidden = true;
  byId('quiz').hidden = false;
  fitStationTitle();
  showStationRoutes(station);
  byId('result').hidden = true;
  byId('entry').hidden = keyboard.hidden = false;
  renderKeyboard();
  byId('station').focus({preventScroll:true});
  byId('quiz').scrollTop = 0;
}
function closeQuiz() {
  stopCorrectTrainSound();
  const previous = selected;
  const incoming = arrivingBy;
  selected = null;
  arrivingBy = null;
  byId('quiz').hidden = true;
  byId('map-screen').hidden = false;
  previous?.group.focus({preventScroll:true});
  byId('celebration').replaceChildren();
  queueDraw();
  if (previous && resolved) {
    clearRide();
    startRide(previous,incoming);
  } else {
    resumeRide();
  }
}
function completeQuiz() {
  resolved = true;
  completed.add(selected.id);
  try { localStorage.setItem(saveKey, JSON.stringify([...completed])); } catch {}
  updateStation(selected);
  byId('entry').hidden = keyboard.hidden = true;
  byId('result').hidden = false;
  celebrate();
  byId('again').focus({preventScroll:true});
}
function celebrate() {
  playCorrectTrainSound();
  const celebration = byId('celebration');
  const colors = [selected.lines[0].color,'#1679c5','#f98c17','#77ac32','#b7357a','#6251a8','#3f9c91','#c23e49','#ddaa28','#375792'];
  const trainCount = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 1 : colors.length;
  for (let i=0;i<trainCount;i++) {
    const train = document.createElement('div');
    train.className = 'passing-train';
    train.style.setProperty('--train-color',colors[i]);
    train.style.setProperty('--train-duration',(1.05+(i*3%10)*.18)+'s');
    train.style.setProperty('--train-delay',(i*.105)+'s');
    train.style.setProperty('--train-lane',(14+(i%5)*17)+'%');
    for (let car=0;car<3;car++) train.append(document.createElement('span'));
    train.addEventListener('animationend',() => train.remove(),{once:true});
    celebration.append(train);
  }
}
byId('close').onclick = closeQuiz;
byId('again').onclick = closeQuiz;
document.addEventListener('keydown',event => {
  if (selected && event.key === 'Escape') closeQuiz();
});
for (const station of stations.values()) updateStation(station);
