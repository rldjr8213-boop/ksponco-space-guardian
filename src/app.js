'use strict';
const D = JSON.parse(document.getElementById('appData').textContent);
const ZONES = D.zones.zones.map(z => ({ ...z, base: z.base.slice() }));
const S = { park: 'olympic', sel: null, date: new Date(2026, 10, 28), veg: 'all', et: 'popup', mapStyle: 'osm', addMode: false, rest: {} };
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const won = n => Math.round(n).toLocaleString('ko-KR') + '원';
const manwon = n => (Math.round(n / 1000) / 10).toLocaleString('ko-KR') + '만 원';
const ymd = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const parseD = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const dayDiff = (a, b) => Math.round((b - a) / 86400000);
const clamp = (v, a = 0, b = 100) => Math.max(a, Math.min(b, v));
const VTYPE = { popup: '팝업·전시', run: '걷기·달리기', film: '상업 촬영' };
const SRC = { turf: '잔디시설정보 15143220', faq: 'FAQ 15089962', month: '월별주차현황 15131671', entry: '입출차정보 15138735', fee: '기관 공시 대관 요율표' };

function toast(msg) { const t = $('toast'); t.innerHTML = msg; t.classList.remove('hidden'); clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.add('hidden'), 3200); }
function parkZones() { return ZONES.filter(z => z.park === S.park); }
function zoneById(id) { return ZONES.find(z => z.id === id); }

// ---------- 방문 압력 (15131671 월별 + 15138735 요일) ----------
function monthIdx(park, d) { return D.monthly.parks[park].index_by_month[String(d.getMonth() + 1)]; }
function wdIdx(d) { return D.entries.weekday_index[String((d.getDay() + 6) % 7)]; }
function pressure(park, d) { return monthIdx(park, d) * wdIdx(d); }

// ---------- AFI ----------
function factors(z, d) {
  const p = pressure(z.park, d);
  return [clamp(Math.round(z.base[0] * p)), z.base[1], z.base[2]];
}
function afi(z, d) { const f = factors(z, d); return Math.round(0.40 * f[0] + 0.35 * f[1] + 0.25 * f[2]); }

// ---------- 잔디통제 (15143220 / FAQ #19004) ----------
function turfLock(z, d) {
  if (!(z.turf === 'seasonal' || z.turf === 'faq_season')) return null;
  const c = D.turf.control; const md = ymd(d).slice(5);
  if (md >= c.from || md <= c.to) {
    const relY = d.getMonth() >= 10 ? d.getFullYear() + 1 : d.getFullYear();
    const rel = new Date(relY, 5, 1);
    return { reason: `공식 잔디통제기간 (${c.from} ~ 익년 ${c.to})`, src: z.turf === 'seasonal' ? SRC.turf : `${SRC.faq} #19004`, release: rel, remaining: dayDiff(d, rel) };
  }
  return null;
}
// ---------- 휴식기 (날짜 구간으로 저장 → 기준일을 앞뒤로 옮겨도 일관) ----------
function restAt(z, d) {
  for (const w of (S.rest[z.id] || [])) { const s = parseD(w.start), e = addDays(s, w.days); if (d >= s && d < e) return { start: s, end: e, remaining: dayDiff(d, e) }; }
  return null;
}
function status(z, d = S.date) {
  const a = afi(z, d);
  if (z.notRentable) return { level: 'gray', label: '대관 불가', reason: z.notRentable, src: SRC.fee, excluded: true, afi: a };
  const t = turfLock(z, d); if (t) return { level: 'red', label: `잔디통제 (해제까지 ${t.remaining}일)`, reason: t.reason, src: t.src, excluded: true, afi: a, release: t.release };
  const r = restAt(z, d); if (r) return { level: 'red', label: `휴식기 D-${r.remaining}`, reason: `휴식기 ${ymd(r.start)} ~ ${ymd(addDays(r.end, -1))}`, src: '담당자 발령', excluded: true, afi: a, release: r.end };
  if (a >= 70) return { level: 'red', label: 'AFI 70+ · 휴식기 권고', reason: '피로도 기준 초과 — 대관 제외', src: 'AFI 계산', excluded: true, afi: a };
  if (a >= 40) return { level: 'yellow', label: '조건부 대관', reason: '보호 펜스·보행 매트 등 조건부', src: 'AFI 계산', excluded: false, afi: a };
  return { level: 'green', label: '대관 권장', reason: '자산 부담 낮음', src: 'AFI 계산', excluded: false, afi: a };
}
const COLOR = { green: '#10b981', yellow: '#f59e0b', red: '#f43f5e', gray: '#94a3b8' };
const BADGE = { green: 'b-green', yellow: 'b-yellow', red: 'b-red', gray: 'b-gray' };

// ---------- 공시요율 견적 ----------
function isWeekend(d) { return d.getDay() === 0 || d.getDay() === 6 || $('holiday').checked; }
function selectedSlots() { return [...document.querySelectorAll('#slots input:checked')].map(i => i.value); }
function quote(z, et, crowd, d) {
  const P = D.fees[z.park]; const we = isWeekend(d); const lines = []; let base = 0;
  if (et === 'film') {
    const f = P.filming, h = Math.max(1, Number($('hours').value) || 4);
    base = f.base + Math.max(0, h - f.base_hours) * f.extra;
    lines.push([`촬영료 (${f.base_hours}시간 ${won(f.base)} + 초과 ${Math.max(0, h - f.base_hours)}시간 × ${won(f.extra)})`, base, f.source]);
  } else {
    if (!z.venue) return null;
    const v = P.venues[z.venue]; const cat = (z.park === 'olympic' && $('cat').value === 'public') ? 'public' : 'general';
    const tbl = v[cat] || v.general; const key = we ? 'we' : 'wd';
    if (v.fullday) { base = tbl[key]; lines.push([`기본대관료 · ${z.venue} 1일(00~24시) ${we ? '주말' : '평일'}`, base, SRC.fee]); }
    else {
      const slots = selectedSlots(); if (!slots.length) return { error: '사용 구간을 1개 이상 선택하세요.' };
      slots.forEach(s => { const fee = tbl[key][s]; base += fee; lines.push([`기본대관료 · ${z.venue} ${P.slots[s]} (${we ? '주말' : '평일'})`, fee, SRC.fee]); });
    }
    if (et === 'run' && P.run_per_person_km) { const km = Math.max(1, Number($('km').value) || 5); const r = P.run_per_person_km[key]; const add = r * km * crowd; lines.push([`산책로·도로 사용 (1인 ${won(r)} × ${km}km × ${crowd.toLocaleString()}명)`, add, SRC.fee]); }
    lines.push([`장내정리비 (1인 ${won(P.extras.cleanup_per_person)})`, P.extras.cleanup_per_person * crowd, SRC.fee]);
    if (z.vegCat === 'grass') lines.push([`잔디유지관리비 (1인 ${won(P.extras.turf_per_person)})`, P.extras.turf_per_person * crowd, SRC.fee]);
  }
  const total = lines.reduce((s, l) => s + l[1], 0);
  const st = status(z, d);
  const keep = st.level === 'yellow' ? Math.round(base * 0.10) : 0;
  return { lines, base, total, deposit: Math.round(total * 0.10), keep, esg: Math.round(base * 0.10), we };
}

// ---------- 지도 ----------
const TILES = {
  osm: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png', '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'],
  light: ['https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png', '&copy; OpenStreetMap contributors &copy; <a href="https://carto.com/attributions">CARTO</a>']
};
let map1, map2, tile1, zoneLayer, patrolLayer, chart;
function mkTile(style) { return L.tileLayer(TILES[style][0], { maxZoom: 19, attribution: TILES[style][1] }); }
function initMaps() {
  map1 = L.map('map1', { zoomControl: true }).setView(D.zones.centers.olympic, 15); tile1 = mkTile('osm').addTo(map1);
  zoneLayer = L.layerGroup().addTo(map1);
  map1.on('click', e => { if (S.addMode) addZoneAt(e.latlng); });
  map2 = L.map('map2').setView(D.zones.centers.olympic, 15); mkTile('osm').addTo(map2); patrolLayer = L.layerGroup().addTo(map2);
}
function centroid(c) { return [c.reduce((s, p) => s + p[0], 0) / c.length, c.reduce((s, p) => s + p[1], 0) / c.length]; }

// ---------- 렌더링: 탭1 ----------
function renderZones() {
  const zs = parkZones().filter(z => S.veg === 'all' || z.vegCat === S.veg || (S.veg === 'flower' && z.vegCat === 'water'));
  if (!S.sel || !zoneById(S.sel) || zoneById(S.sel).park !== S.park) S.sel = parkZones()[0].id;
  $('zoneCount').textContent = `${zs.length}개 구역`;
  $('zoneList').innerHTML = zs.map(z => { const st = status(z); return `
    <button data-z="${esc(z.id)}" class="zitem w-full text-left p-2 rounded border ${z.id === S.sel ? 'border-[#152c5b] bg-blue-50' : 'border-slate-200 hover:bg-slate-50'}">
      <div class="flex justify-between gap-1 items-start"><span class="text-xs font-bold">${esc(z.name)}</span><span class="badge ${BADGE[st.level]} shrink-0">${esc(st.label)}</span></div>
      <div class="flex items-center gap-2 mt-1"><span class="text-[11px] text-slate-500">AFI ${st.afi}</span><div class="flex-1 h-1.5 bg-slate-100 rounded"><div class="h-1.5 rounded" style="width:${st.afi}%;background:${COLOR[st.level]}"></div></div></div>
    </button>`; }).join('');
  document.querySelectorAll('.zitem').forEach(b => b.onclick = () => selectZone(b.dataset.z, true));
  zoneLayer.clearLayers();
  parkZones().forEach(z => { const st = status(z); const sel = z.id === S.sel;
    const poly = L.polygon(z.coords, { color: sel ? '#0b1e40' : COLOR[st.level], weight: sel ? 3 : 1.5, fillColor: COLOR[st.level], fillOpacity: sel ? 0.55 : 0.35 }).addTo(zoneLayer);
    poly.on('click', ev => { if (S.addMode) return; L.DomEvent.stopPropagation(ev); selectZone(z.id, false); });
    poly.bindTooltip(`${esc(z.name)} · ${esc(st.label)}`, { sticky: true });
    L.marker(centroid(z.coords), { icon: L.divIcon({ className: 'zone-label', html: String(st.afi), iconSize: [24, 14] }), interactive: false }).addTo(zoneLayer);
  });
  document.querySelectorAll('.vf').forEach(b => b.className = 'vf text-[11px] font-bold px-2 py-1 rounded ' + (b.dataset.v === S.veg ? 'bg-[#152c5b] text-white' : 'bg-slate-100 text-slate-600'));
  renderDetail(); renderKpi();
}
function turfRuleText(z) {
  if (z.turf === 'seasonal') { const row = D.turf.rows.find(r => r.place === z.turfPlace); return `${z.turfPlace}: ${row ? row.value : ''} 개방, 잔디통제 ${D.turf.control.raw} <span class="src">${SRC.turf}</span>`; }
  if (z.turf === 'faq_season') return `소마미술관 잔디: 6/1~10/31 개방 <span class="src">${SRC.faq} #19004</span>`;
  if (z.turf === 'always') return `${esc(z.turfPlace)}: 연중 상시개방 <span class="src">${SRC.turf}</span>`;
  return '해당 데이터 없음';
}
function renderDetail() {
  const z = zoneById(S.sel); const st = status(z); const f = factors(z, S.date);
  const types = z.types.length ? z.types.map(t => VTYPE[t]).join(', ') : '없음';
  $('detail').innerHTML = `
    <div class="flex justify-between items-start gap-2"><div><div class="text-[11px] text-slate-500">${esc(z.vegType)}</div><h3 class="text-base font-extrabold leading-snug">${esc(z.name)}</h3></div><span class="badge ${BADGE[st.level]}">${esc(st.label)}</span></div>
    <div class="mt-1 text-[11px] ${st.excluded ? 'text-rose-700' : 'text-slate-600'}">${esc(st.reason)} <span class="src">${esc(st.src)}</span>${st.release ? ` · 해제(예정) ${ymd(st.release)}` : ''}</div>
    <div class="grid grid-cols-3 gap-2 mt-2 text-center">
      <div class="rounded border p-1.5"><div class="text-[10px] text-slate-500">AFI</div><div class="text-lg font-extrabold">${st.afi}</div></div>
      <div class="rounded border p-1.5"><div class="text-[10px] text-slate-500">수용(예시)</div><div class="text-sm font-extrabold">${z.capacity ? z.capacity.toLocaleString() + '명' : '-'}</div></div>
      <div class="rounded border p-1.5"><div class="text-[10px] text-slate-500">방문압력</div><div class="text-sm font-extrabold">×${pressure(z.park, S.date).toFixed(2)}</div></div></div>
    <table class="w-full text-[11px] mt-2"><tbody class="divide-y divide-slate-100">
      <tr><td class="py-1 text-slate-500 w-24">공시 대관 장소</td><td>${z.venue ? esc(z.venue) + ` <span class="src">${SRC.fee}</span>` : '공시 요율 없음'}${z.area ? ' · ' + esc(z.area) : ''}</td></tr>
      <tr><td class="py-1 text-slate-500">대관 가능 유형</td><td>${esc(types)}${z.heritage ? ' <span class="badge b-gray">사적(몽촌토성) — 촬영 협의만</span>' : ''}</td></tr>
      <tr><td class="py-1 text-slate-500">잔디 개방 규정</td><td>${turfRuleText(z)}</td></tr>
      <tr><td class="py-1 text-slate-500">주변 자산</td><td>${esc(z.assets)}</td></tr>
      ${z.note ? `<tr><td class="py-1 text-slate-500">비고</td><td>${esc(z.note)}</td></tr>` : ''}
    </tbody></table>`;
  const ds = { labels: ['유동·답압 40%', '기상 35%', '재질·식생 25%'], datasets: [{ data: f, backgroundColor: ['#152c5b', '#0ea5e9', '#64748b'], borderRadius: 3 }] };
  if (chart) { chart.data = ds; chart.update(); } else chart = new Chart($('afiChart'), { type: 'bar', data: ds, options: { indexAxis: 'y', maintainAspectRatio: false, plugins: { legend: { display: false } }, scales: { x: { min: 0, max: 100 } } } });
  const r = restAt(z, S.date); $('restBtn').textContent = r ? '휴식기 해제' : '휴식기 발령 (14일)';
  $('restBtn').disabled = !!z.notRentable;
  renderEditor();
}
function renderEditor() {
  const z = zoneById(S.sel); const names = ['유동·답압 기본 노출도 (월·요일 방문압력이 곱해짐)', '기상 스트레스 (현장 입력 · 1단계에서 기상청 API 연동)', '재질·식생 취약도'];
  $('afiEditor').innerHTML = `<div class="font-bold text-[#152c5b]">현장값 보정 (예시값을 실측으로 교체)</div>` + names.map((n, i) => `
    <div><div class="flex justify-between"><span>${n}</span><b>${z.base[i]}</b></div><input type="range" min="0" max="100" value="${z.base[i]}" data-i="${i}" class="afis w-full"></div>`).join('');
  document.querySelectorAll('.afis').forEach(s => s.oninput = () => { z.base[+s.dataset.i] = +s.value; renderZones(); renderMatch(); });
}
function selectZone(id, fly) { S.sel = id; const z = zoneById(id); if (fly) map1.flyTo(centroid(z.coords), 16, { duration: .5 }); renderZones(); }
function renderKpi() {
  const zs = parkZones(); const sts = zs.map(z => status(z));
  $('kpiOk').textContent = `${sts.filter(s => !s.excluded).length}개 구역`;
  const lock = sts.filter(s => s.excluded); $('kpiLock').textContent = `${lock.length}개 구역`;
  const turfN = zs.filter(z => turfLock(z, S.date)).length; $('kpiLockSub').textContent = `잔디통제 ${turfN} · 기타(휴식기·AFI·불가) ${lock.length - turfN}`;
  const p = pressure(S.park, S.date), m = S.date.getMonth() + 1, avg = D.monthly.parks[S.park].avg_by_month[String(m)];
  $('kpiPress').textContent = `×${p.toFixed(2)}`;
  $('kpiPressSub').textContent = `${m}월 평균 주차 ${avg.toLocaleString()}대 (${D.monthly.period}, 15131671) × 요일계수`;
}
function addZoneAt(ll) {
  const name = prompt('새 점검 구역 이름', '신규 점검 구역'); S.addMode = false; $('mapHint').textContent = '구역을 누르면 상세 진단이 열립니다. 구역 경계는 프로토타입용 근사치입니다.';
  if (!name) return;
  const pts = []; for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2; pts.push([ll.lat + Math.sin(a) * 0.0006, ll.lng + Math.cos(a) * 0.0008]); }
  const z = { id: 'c' + Date.now(), park: S.park, name: name.slice(0, 40), vegCat: 'grass', vegType: '현장 등록 구역', base: [30, 30, 35], venue: S.park === 'olympic' ? '기타 옥외시설' : null, types: ['popup', 'film'], capacity: 500, truckOk: false, heritage: false, turf: null, assets: '현장 확인 필요', note: '담당자가 지도에서 추가한 구역 (예시값)', coords: pts };
  ZONES.push(z); S.sel = z.id; renderZones(); renderMatch(); toast(`<b>${esc(z.name)}</b> 구역을 추가했습니다.`);
}

// ---------- 렌더링: 탭2 ----------
function buildSlots() {
  const P = D.fees[S.park]; const def = ['am', 'pm'];
  $('slots').innerHTML = Object.entries(P.slots).map(([k, v]) => `<label class="flex items-center gap-1"><input type="checkbox" value="${k}" ${def.includes(k) ? 'checked' : ''}> ${esc(v)}</label>`).join('');
  document.querySelectorAll('#slots input').forEach(i => i.onchange = renderMatch);
  $('catRow').classList.toggle('hidden', S.park !== 'olympic');
}
function renderMatch() {
  const crowd = +$('crowd').value; $('crowdVal').textContent = crowd.toLocaleString();
  document.querySelectorAll('.et').forEach(b => b.className = 'et py-2 rounded border font-bold ' + (b.dataset.et === S.et ? 'bg-[#152c5b] text-white border-[#152c5b]' : 'bg-white text-slate-700 border-slate-300'));
  $('kmRow').classList.toggle('hidden', !(S.et === 'run' && S.park === 'olympic'));
  $('hourRow').classList.toggle('hidden', S.et !== 'film'); $('slotRow').classList.toggle('hidden', S.et === 'film');
  const needTruck = $('truck').checked; const d = S.date; const excl = []; const cands = [];
  parkZones().forEach(z => {
    const st = status(z, d);
    if (st.excluded) return excl.push(`${z.name}: ${st.label} — ${st.reason} (${st.src})`);
    if (!z.types.includes(S.et)) return excl.push(`${z.name}: ${VTYPE[S.et]} 불가 구역`);
    if (crowd > z.capacity) return excl.push(`${z.name}: 수용 인원(예시 ${z.capacity.toLocaleString()}명) 초과`);
    if (needTruck && !z.truckOk) return excl.push(`${z.name}: 대형 차량 진입 불가(예시)`);
    const q = quote(z, S.et, crowd, d); if (!q) return excl.push(`${z.name}: 공시 요율 없음`);
    const promo = clamp(Math.round(z.base[0] * pressure(z.park, d)));
    const score = Math.round(0.55 * (100 - st.afi) + 0.30 * promo + 15);
    cands.push({ z, st, q, promo, score });
  });
  cands.sort((a, b) => b.score - a.score);
  S.lastTop = cands[0] || null;
  $('matchSub').textContent = `${ymd(d)} (${['일', '월', '화', '수', '목', '금', '토'][d.getDay()]}${isWeekend(d) ? '·주말/공휴일 요율' : '·평일 요율'}) · ${VTYPE[S.et]} · ${crowd.toLocaleString()}명 · 후보 ${cands.length}곳`;
  $('excluded').innerHTML = excl.map(e => `<li>${esc(e)}</li>`).join('') || '<li>없음</li>';
  if (!cands.length) { $('matchResults').innerHTML = `<div class="p-5 text-center rounded bg-rose-50 border border-rose-200 text-xs font-bold text-rose-800">조건에 맞는 대관 가능 구역이 없습니다. 날짜·인원·유형을 바꿔 보세요.</div>`; return; }
  $('matchResults').innerHTML = cands.slice(0, 3).map((c, i) => c.q.error ? `<div class="p-3 rounded border text-xs">${esc(c.q.error)}</div>` : `
    <div class="rounded-md border border-slate-300 p-3">
      <div class="flex flex-wrap justify-between gap-2"><div class="flex items-start gap-2"><span class="w-6 h-6 rounded bg-[#152c5b] text-white text-xs font-extrabold flex items-center justify-center">${i + 1}</span>
        <div><div class="font-extrabold text-sm">${esc(c.z.name)} <span class="badge ${BADGE[c.st.level]}">${esc(c.st.label)} · AFI ${c.st.afi}</span></div>
        <div class="text-[11px] text-slate-500">공시 장소: ${esc(c.z.venue || '-')} · 수용(예시) ${c.z.capacity.toLocaleString()}명</div></div></div>
        <div class="text-right"><div class="text-[10px] text-slate-500">종합 점수</div><div class="text-lg font-extrabold text-[#152c5b]">${c.score}</div>
        <div class="text-[10px] text-slate-500">안전 ${100 - c.st.afi} · 홍보 ${c.promo} · 유형 적합</div></div></div>
      <table class="w-full text-[11px] mt-2"><tbody class="divide-y divide-slate-100">${c.q.lines.map(l => `<tr><td class="py-1">${esc(l[0])} <span class="src">${esc(l[2])}</span></td><td class="py-1 text-right font-semibold whitespace-nowrap">${won(l[1])}</td></tr>`).join('')}
        <tr class="bg-slate-50"><td class="py-1 font-extrabold">예상 합계 (부가세 별도)</td><td class="py-1 text-right font-extrabold whitespace-nowrap">${won(c.q.total)}</td></tr>
        <tr><td class="py-1 text-slate-600">계약금 10% (시행세칙 제5조③, 문화예술행사는 30%)</td><td class="py-1 text-right whitespace-nowrap">${won(c.q.deposit)}</td></tr>
        <tr><td class="py-1 text-emerald-800">[제안] 보존 예치금 (조건부 구역, 기본료 10%) · ESG 환류 (기본료 10%)</td><td class="py-1 text-right text-emerald-800 whitespace-nowrap">${won(c.q.keep)} · ${won(c.q.esg)}</td></tr></tbody></table>
      <div class="mt-2 flex justify-end"><button class="docbtn px-3 py-1.5 rounded bg-[#152c5b] text-white text-xs font-bold" data-z="${esc(c.z.id)}">안전·보존 특약서 (견본)</button></div>
    </div>`).join('');
  document.querySelectorAll('.docbtn').forEach(b => b.onclick = () => openDoc('contract', b.dataset.z));
  renderEsg();
}

// ---------- 렌더링: 탭3 ----------
function hav(a, b) { const R = 6371, r = x => x * Math.PI / 180; const dl = r(b[0] - a[0]), dn = r(b[1] - a[1]); const h = Math.sin(dl / 2) ** 2 + Math.cos(r(a[0])) * Math.cos(r(b[0])) * Math.sin(dn / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(h)); }
function patrolRoute() {
  const P = D.patrol.patrol[S.park]; const pts = P.points.map(p => ({ ...p, latlng: centroid(zoneById(p.zone).coords) }));
  const order = []; let cur = P.start.latlng; const left = pts.slice(); let dist = 0;
  while (left.length) { left.sort((a, b) => hav(cur, a.latlng) - hav(cur, b.latlng)); const n = left.shift(); dist += hav(cur, n.latlng); cur = n.latlng; order.push(n); }
  dist += hav(cur, P.start.latlng);
  return { start: P.start, order, dist, minutes: Math.round(dist / 4 * 60 + order.length * 5) };
}
function renderPatrol() {
  const r = patrolRoute(); const pname = S.park === 'olympic' ? '올림픽공원' : '미사경정공원';
  $('patrolTitle').textContent = `사후 점검 순찰 경로 · ${pname}`;
  $('patrolBadge').textContent = `${r.dist.toFixed(2)}km · 약 ${r.minutes}분`;
  $('kpiPatrol').textContent = `${r.order.length}개소 · ${r.dist.toFixed(1)}km`; $('kpiPatrolSub').textContent = `도보 약 ${r.minutes}분 (지점당 5분 포함)`;
  patrolLayer.clearLayers();
  L.polyline([r.start.latlng, ...r.order.map(p => p.latlng), r.start.latlng], { color: '#be123c', weight: 3, dashArray: '7,6' }).addTo(patrolLayer);
  L.marker(r.start.latlng, { icon: L.divIcon({ className: '', html: '<div class="num-marker" style="background:#0b1e40">S</div>', iconSize: [26, 26], iconAnchor: [13, 13] }) }).bindTooltip(esc(r.start.name)).addTo(patrolLayer);
  r.order.forEach((p, i) => L.marker(p.latlng, { icon: L.divIcon({ className: '', html: `<div class="num-marker" style="background:#d97706">${i + 1}</div>`, iconSize: [26, 26], iconAnchor: [13, 13] }) }).bindTooltip(`${i + 1}. ${esc(p.name)}`).addTo(patrolLayer));
  map2.fitBounds(L.latLngBounds([r.start.latlng, ...r.order.map(p => p.latlng)]).pad(0.25));
  $('patrolBody').innerHTML = r.order.map((p, i) => `<tr><td class="p-2 font-bold">${i + 1}</td><td class="p-2 font-semibold">${esc(p.name)}</td><td class="p-2">${esc(p.mat)}</td><td class="p-2">${esc(p.risk)}</td>
    <td class="p-2"><button class="evbtn text-left px-2 py-1 rounded bg-blue-50 border border-blue-200 text-[#152c5b] font-bold" data-i="${i}">${esc(p.action)} ›</button></td></tr>`).join('');
  document.querySelectorAll('.evbtn').forEach(b => b.onclick = () => openEvidence(r.order[+b.dataset.i]));
}
function openEvidence(p) {
  const ref = p.ref ? D.patrol.refs[p.ref] : null;
  openModal(`[점검 근거] ${p.name} — ${p.action}`, `
    <div class="space-y-3">
      <div class="p-2.5 rounded bg-slate-50 border"><b>대상</b> ${esc(p.name)} (${esc(p.mat)}) · <b>점검 사유</b> ${esc(p.risk)}</div>
      <div><div class="font-extrabold text-[#152c5b] mb-1">1. 기관 공개 데이터·규정 근거</div>${p.basis.length ? '<ul class="list-disc pl-5">' + p.basis.map(b => `<li>${esc(b)}</li>`).join('') + '</ul>' : '<p class="text-slate-500">해당 없음 (현장 점검 항목)</p>'}</div>
      <div><div class="font-extrabold text-[#152c5b] mb-1">2. 관련 문헌 (서지 검증됨)</div>${ref ? `<p>${esc(ref.cite)}</p><p><a class="text-blue-700 underline break-all" href="${esc(ref.url)}" target="_blank" rel="noopener">${esc(ref.url)}</a> · <span class="src">${esc(ref.verified)}</span></p>` : '<p class="text-slate-500">해당 없음</p>'}</div>
      <div><div class="font-extrabold text-[#152c5b] mb-1">3. 일반 점검 절차 (예시 — 기관 SOP로 대체)</div><p>${esc(p.sop)}</p></div>
      <p class="text-[11px] text-slate-500">수치 임계값은 1단계 실증에서 기관 시설관리 기준과 현장 측정으로 확정합니다.</p></div>`);
}
function renderEsg() {
  const t = S.lastTop;
  $('esgBox').innerHTML = t && !t.q.error ? `
    <p class="text-[11px] text-slate-500">탭 2의 1순위 견적을 예시로, 기본대관료의 10%를 보존 기금으로 쓰는 <b>제안 모델</b>입니다. 기관은 이미 잔디유지관리비(1인 300원)·장내정리비(1인 500원)를 받고 있어, 이 환류는 그 위에 더하는 보완책입니다.</p>
    <div class="grid grid-cols-2 gap-2"><div class="rounded border p-2"><div class="text-[10px] text-slate-500">예시 기업</div><b>예시 기업 A</b></div>
    <div class="rounded border p-2"><div class="text-[10px] text-slate-500">대관 구역</div><b>${esc(t.z.name)}</b></div>
    <div class="rounded border p-2"><div class="text-[10px] text-slate-500">기본대관료</div><b>${won(t.q.base)}</b></div>
    <div class="rounded border p-2"><div class="text-[10px] text-slate-500">보존 환류(제안 10%)</div><b class="text-emerald-700">${won(t.q.esg)}</b></div></div>` : '<p class="text-slate-500">탭 2에서 추천 결과가 있어야 예시가 표시됩니다.</p>';
}

// ---------- 문서(견본) ----------
function openModal(title, html, printable = false) { $('modalTitle').textContent = title; $('modalBody').innerHTML = html; $('modalPrint').classList.toggle('hidden', !printable); $('modal').classList.remove('hidden'); }
function closeModal() { $('modal').classList.add('hidden'); }
function openDoc(type, zid) {
  const faq = D.faq.items; const today = ymd(S.date);
  if (type === 'contract') {
    const z = zoneById(zid); const crowd = +$('crowd').value; const q = quote(z, S.et, crowd, S.date); const st = status(z);
    const html = `<div class="a4 relative bg-white p-6 border" style="max-width:780px;margin:auto"><div class="sample-mark">견본 SAMPLE</div>
      <div class="flex justify-between text-[11px] text-slate-500"><span>문서 예시번호 SG-${today.replace(/-/g, '')}-${esc(z.id)}</span><span>프로토타입 자동 생성 견본 · 법적 효력 없음</span></div>
      <h1 class="text-xl font-black text-center my-3">공원 옥외시설 대관 안전·보존 특약 (견본)</h1>
      <table><tr><th>대관 구역</th><td>${esc(z.name)} (공시 장소: ${esc(z.venue || '-')})</td><th>행사일</th><td>${today}</td></tr>
        <tr><th>행사 유형·규모</th><td>${VTYPE[S.et]} / ${crowd.toLocaleString()}명</td><th>피로도(AFI)</th><td>${st.afi}점 · ${esc(st.label)}</td></tr>
        <tr><th>예상 대관료</th><td colspan="3">${q && !q.error ? won(q.total) + ' (부가세 별도, 공시 요율표 기준) · 계약금 ' + won(q.deposit) : '-'}</td></tr></table>
      <h2 class="font-extrabold mt-4 mb-1">특약 조항</h2>
      <ol class="list-decimal pl-5 space-y-1.5">
        <li>잔디지역에는 천막 등 시설물을 설치하지 않는다. 부득이한 경우 승인 후 설치수수료를 낸다. <span class="src">대관 운영 시행세칙</span></li>
        <li>드론: 개인 비행은 불가하며, 대관행사 운행은 정부 인허가 승인 후 협의한다. 보험 가입과 인허가는 대관사용자가 한다. <span class="src">${SRC.faq} #${esc(faq.drone.id)}</span></li>
        <li>상업 촬영은 촬영료(4시간 30만 원, 초과 시간당 7.5만 원, 부가세 별도)를 내고 온라인 대관예약으로 신청한다. <span class="src">${SRC.faq} #${esc(faq.filming.id)}</span></li>
        <li>행사입장객 1인당 장내정리비 500원${z.vegCat === 'grass' ? ', 잔디유지관리비 300원' : ''}을 부담하며, 행사 종료 후 원상복구한다. <span class="src">${SRC.fee}</span></li>
        <li>잔디통제기간(${esc(D.turf.control.raw)}) 대상 구역은 대관하지 않는다. <span class="src">${SRC.turf}</span></li>
        <li>[제안 조항] AFI 40~69 구역은 보호 펜스·보행 매트를 설치하고 보존 예치금(기본대관료 10%)을 맡기며, 사후 점검에서 훼손이 없으면 돌려받는다.</li>
      </ol>
      <div class="grid grid-cols-2 gap-4 mt-6 text-[12px]"><div class="border p-3">[갑] 시설 관리자<br/><br/>담당자 확인: ____________</div><div class="border p-3">[을] 대관 신청자<br/><br/>대표자: ____________</div></div></div>`;
    openModal('안전·보존 특약 (견본)', html, true);
  } else {
    const t = S.lastTop;
    const html = `<div class="a4 relative bg-white p-6 border" style="max-width:780px;margin:auto"><div class="sample-mark">견본 SAMPLE</div>
      <h1 class="text-xl font-black text-center my-3">공원 자산 보존 기여 확인서 (견본)</h1>
      <p class="text-center text-[11px] text-slate-500 mb-3">ESG 보존 환류 제안 모델의 화면 예시이며 실제 발급 문서가 아닙니다.</p>
      <table><tr><th>기업명</th><td>예시 기업 A</td></tr><tr><th>대관 구역</th><td>${t ? esc(t.z.name) : '-'}</td></tr>
      <tr><th>보존 환류액(제안 10%)</th><td>${t && !t.q.error ? won(t.q.esg) : '-'}</td></tr><tr><th>사용처(예시)</th><td>대관 구역 인근 잔디 보식·조각품 표면 점검</td></tr></table>
      <p class="mt-6 text-center font-bold">견본 — 직인 없음 · 법적 효력 없음</p></div>`;
    openModal('보존 기여 확인서 (견본)', html, true);
  }
}
function afiInfo() {
  openModal('AFI 산출 방식과 데이터', `<div class="space-y-2">
    <div class="p-3 rounded bg-[#0b1e40] text-white font-mono">AFI = 0.40×유동·답압 + 0.35×기상 + 0.25×재질·식생</div>
    <ul class="list-disc pl-5 space-y-1">
      <li><b>유동·답압</b> = 구역 기본 노출도(예시) × 월별 방문압력(${SRC.month}, ${esc(D.monthly.period)} 월평균 주차대수 ÷ 연평균) × 요일계수(${SRC.entry}, ${esc(D.entries.period)} 입차 ${D.entries.records.toLocaleString()}건 요일별 일평균 ÷ 전체 일평균)</li>
      <li><b>기상</b>: 현재 현장 입력값(예시). 1단계에서 기상청 단기예보·ASOS와 연계 데이터(15164822)로 대체</li>
      <li><b>재질·식생</b>: 포장 &lt; 수림 &lt; 한국잔디 &lt; 양잔디·초화·청동 밀집 순 상대 점수(예시)</li>
      <li><b>잠금 규칙</b>: 잔디통제기간(${SRC.turf}) → 휴식기(담당자 발령, 날짜 구간) → AFI 70 이상 순으로 대관 제외</li>
      <li>관련 문헌: ${esc(D.patrol.refs.turf.cite)}</li></ul></div>`);
}
function renderSources() {
  const rows = [
    ['파일데이터', `잔디시설정보 (<a class="underline text-blue-700" href="${D.turf.url}" target="_blank" rel="noopener">15143220</a>)`, `수정일 ${D.turf.modified} · 확인 ${D.turf.checked}`, '잔디통제기간 자동 잠금, 개방 규정 표시'],
    ['파일데이터', `자주 묻는 질문정보 (<a class="underline text-blue-700" href="${D.faq.url}" target="_blank" rel="noopener">15089962</a>)`, `문항 #18982·#19040·#19004·#18994 · 확인 ${D.faq.checked}`, '촬영료 견적, 드론·텐트 특약, 소마미술관 잔디 개방기간'],
    ['파일데이터', `월별주차현황 (<a class="underline text-blue-700" href="${D.monthly.url}" target="_blank" rel="noopener">15131671</a>)`, `${D.monthly.period} · 두 공원`, '월별 방문압력 지수 (AFI 유동 요인, 홍보 노출 점수)'],
    ['파일데이터', `올림픽공원 입출차 정보 (<a class="underline text-blue-700" href="${D.entries.url}" target="_blank" rel="noopener">15138735</a>)`, `${D.entries.period} · ${D.entries.records.toLocaleString()}건 · 일평균 ${D.entries.daily_avg.toLocaleString()}대`, '요일계수'],
    ['기관 공시', `<a class="underline text-blue-700" href="${D.fees.olympic.source}" target="_blank" rel="noopener">대관료 산정 기준 (올림픽공원 옥외시설)</a> · <a class="underline text-blue-700" href="${D.fees.misa.source}" target="_blank" rel="noopener">미사경정공원</a>`, `확인 ${D.fees.checked} · 부가세 별도`, '기본대관료·잔디유지관리비·장내정리비·산책로 사용료·미사 촬영료'],
  ];
  $('srcBody').innerHTML = rows.map(r => `<tr>${r.map(c => `<td class="p-2 align-top">${c}</td>`).join('')}</tr>`).join('');
  $('dataStamp').textContent = `데이터: data.go.kr 파일데이터 4종 + 기관 공시 요율표 · 확인 ${D.fees.checked}`;
}

// ---------- 이벤트 ----------
function switchTab(t) {
  document.querySelectorAll('.tabbtn').forEach(b => b.classList.toggle('on', b.dataset.tab === t));
  ['t1', 't2', 't3', 't4'].forEach(id => $(id).classList.toggle('hidden', id !== t));
  setTimeout(() => { map1.invalidateSize(); map2.invalidateSize(); if (t === 't3') renderPatrol(); }, 80);
}
function renderAll() { renderZones(); renderMatch(); renderPatrol(); }
function init() {
  initMaps(); renderSources();
  $('simDate').value = ymd(S.date);
  $('simDate').onchange = e => { if (!e.target.value) return; S.date = parseD(e.target.value); renderAll(); toast(`기준일 ${e.target.value}: 잔디통제·휴식기·방문압력을 다시 계산했습니다.`); };
  $('parkSelect').onchange = e => { S.park = e.target.value; S.sel = null; buildSlots(); map1.setView(D.zones.centers[S.park], 15); renderAll(); };
  document.querySelectorAll('.tabbtn').forEach(b => b.onclick = () => switchTab(b.dataset.tab));
  document.querySelectorAll('.vf').forEach(b => b.onclick = () => { S.veg = b.dataset.v; renderZones(); });
  document.querySelectorAll('.et').forEach(b => b.onclick = () => { S.et = b.dataset.et; renderMatch(); });
  ['crowd', 'cat', 'km', 'hours', 'holiday', 'truck'].forEach(id => $(id).addEventListener('input', renderMatch));
  $('mapStyleBtn').onclick = () => { S.mapStyle = S.mapStyle === 'osm' ? 'light' : 'osm'; map1.removeLayer(tile1); tile1 = mkTile(S.mapStyle).addTo(map1); $('mapStyleBtn').textContent = S.mapStyle === 'osm' ? '밝은 지도' : '기본 지도'; };
  $('addZoneBtn').onclick = () => { S.addMode = !S.addMode; $('mapHint').textContent = S.addMode ? '지도에서 새 구역 위치를 누르세요.' : '구역을 누르면 상세 진단이 열립니다. 구역 경계는 프로토타입용 근사치입니다.'; };
  $('afiEditBtn').onclick = () => $('afiEditor').classList.toggle('hidden');
  $('afiInfoBtn').onclick = afiInfo;
  $('renameBtn').onclick = () => { const z = zoneById(S.sel); const n = prompt('구역 이름', z.name); if (n) { z.name = n.slice(0, 40); renderAll(); } };
  $('restBtn').onclick = () => { const z = zoneById(S.sel); const r = restAt(z, S.date);
    if (r) { if (!confirm(`[${z.name}] 휴식기(${ymd(r.start)}~)를 해제할까요?`)) return; S.rest[z.id] = (S.rest[z.id] || []).filter(w => w.start !== ymd(r.start)); toast('휴식기를 해제했습니다.'); }
    else { (S.rest[z.id] = S.rest[z.id] || []).push({ start: ymd(S.date), days: 14 }); toast(`<b>${esc(z.name)}</b> 휴식기 발령: ${ymd(S.date)}부터 14일`); }
    renderAll(); };
  $('esgBtn').onclick = () => openDoc('esg');
  $('modalClose').onclick = closeModal; $('modalClose2').onclick = closeModal;
  $('modal').onclick = e => { if (e.target.id === 'modal') closeModal(); };
  $('modalPrint').onclick = () => { const pa = $('printArea'); pa.innerHTML = $('modalBody').innerHTML; pa.classList.remove('hidden'); window.print(); pa.classList.add('hidden'); };
  buildSlots(); renderAll(); if (window.lucide) lucide.createIcons();
  const qs = new URLSearchParams(location.search); if (qs.get('tab')) switchTab(qs.get('tab'));
}
document.addEventListener('DOMContentLoaded', init);
