"""공공데이터 원본(CSV) -> 프로토타입용 정제 JSON 생성 스크립트.
원본: data.go.kr 한국체육산업개발주식회사 파일데이터 (raw/ 폴더, UTF-8 변환본)
입출차(15138735)는 용량(약 10MB)이 커서 raw/에 포함하지 않고, 집계 결과만 저장합니다.
"""
import csv, json, collections, datetime, os, sys
BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(BASE, 'raw'); OUT = os.path.join(BASE, 'data')
CHECKED = '2026-11-28'

def rd(name): return list(csv.DictReader(open(os.path.join(RAW, name), encoding='utf-8')))

# 1) 잔디시설정보 15143220
turf_rows = rd('15143220_잔디시설정보.csv')
turf = {'dataset': '15143220', 'title': '한국체육산업개발주식회사_잔디시설정보', 'url': 'https://www.data.go.kr/data/15143220/fileData.do',
        'modified': '2026-09-21', 'checked': CHECKED, 'rows': []}
for r in turf_rows:
    turf['rows'].append({'place': r['장소'].strip(), 'kind': r['개방시간'].strip(), 'value': r['개방내용'].strip()})
ctrl = [r for r in turf['rows'] if r['place'] == '잔디통제시기'][0]['value']  # '11-01 ~ 익년05-31'
a, b = [s.replace('익년', '').strip() for s in ctrl.split('~')]
turf['control'] = {'from': a, 'to': b, 'raw': ctrl}
turf['seasonal'] = sorted({r['place'] for r in turf['rows'] if r['value'] == '06-01 ~ 10-31'})
turf['always'] = sorted({r['place'] for r in turf['rows'] if r['value'] == '연중 상시개방'})
json.dump(turf, open(os.path.join(OUT, 'turf_15143220.json'), 'w'), ensure_ascii=False, indent=1)

# 2) 자주 묻는 질문정보 15089962 (대관·특약 관련 문항만)
faq_rows = rd('15089962_자주묻는질문정보.csv')
pick = {'18982': 'filming', '19040': 'drone', '19004': 'turf_season', '18994': 'tent_misa', '18975': 'rose_commercial', '18985': 'hours'}
faq = {'dataset': '15089962', 'title': '한국체육산업개발주식회사_자주 묻는 질문정보', 'url': 'https://www.data.go.kr/data/15089962/fileData.do',
       'checked': CHECKED, 'items': {}}
for r in faq_rows:
    k = pick.get(r['일련번호'].strip())
    if k: faq['items'][k] = {'id': r['일련번호'].strip(), 'q': r['제목'].strip(), 'a': r['내용'].strip(), 'date': r['등록일'].strip()}
assert len(faq['items']) == len(pick), faq['items'].keys()
faq['filming'] = {'base_hours': 4, 'base_fee': 300000, 'extra_per_hour': 75000, 'vat': '별도', 'source_id': '18982'}
json.dump(faq, open(os.path.join(OUT, 'faq_15089962.json'), 'w'), ensure_ascii=False, indent=1)

# 3) 월별주차현황 15131671 -> 공원·월별 방문압력지수
mp = rd('15131671_월별주차현황.csv')
by = collections.defaultdict(lambda: collections.defaultdict(list))
years = set()
for r in mp:
    by[r['주차장소'].strip()][int(r['월'].replace('월', ''))].append(int(r['주차대수'])); years.add(int(r['연도']))
park_key = {'올림픽공원': 'olympic', '미사경정공원': 'misa'}
monthly = {'dataset': '15131671', 'title': '한국체육산업개발주식회사_월별주차현황', 'url': 'https://www.data.go.kr/data/15131671/fileData.do',
           'period': f'{min(years)}-01 ~ {max(years)}-12', 'checked': CHECKED, 'parks': {}}
for name, months in by.items():
    avg = {m: sum(v) / len(v) for m, v in months.items()}
    overall = sum(avg.values()) / 12
    monthly['parks'][park_key[name]] = {'name': name, 'avg_by_month': {m: round(avg[m]) for m in sorted(avg)},
        'index_by_month': {m: round(avg[m] / overall, 3) for m in sorted(avg)}, 'overall_month_avg': round(overall)}
json.dump(monthly, open(os.path.join(OUT, 'parking_monthly_15131671.json'), 'w'), ensure_ascii=False, indent=1)

# 4) 올림픽공원 입출차정보 15138735 -> 요일별 일평균 입차 (주말 가중치)
src = sys.argv[1] if len(sys.argv) > 1 else os.path.join(RAW, '15138735_올림픽공원입출차정보.csv')
daily = collections.Counter(); hours = collections.Counter(); n = 0
for r in csv.DictReader(open(src, encoding='utf-8')):
    d = r['입차일'].strip(); daily[d] += 1; n += 1
    try: hours[int(r['입차일시'].strip()[11:13])] += 1
    except Exception: pass
wd = collections.defaultdict(list)
for d, c in daily.items(): wd[datetime.date.fromisoformat(d).weekday()].append(c)
wd_avg = {k: sum(v) / len(v) for k, v in wd.items()}
allavg = sum(daily.values()) / len(daily)
entries = {'dataset': '15138735', 'title': '한국체육산업개발주식회사_올림픽공원 입출차 정보', 'url': 'https://www.data.go.kr/data/15138735/fileData.do',
           'period': f'{min(daily)} ~ {max(daily)}', 'records': n, 'days': len(daily), 'checked': CHECKED,
           'daily_avg': round(allavg), 'weekday_avg': {k: round(wd_avg[k]) for k in sorted(wd_avg)},
           'weekday_index': {k: round(wd_avg[k] / allavg, 3) for k in sorted(wd_avg)},
           'hour_share': {h: round(hours[h] / n, 4) for h in range(24)}}
json.dump(entries, open(os.path.join(OUT, 'entries_15138735.json'), 'w'), ensure_ascii=False, indent=1)
print(json.dumps({'turf_control': turf['control'], 'seasonal': turf['seasonal'], 'monthly_period': monthly['period'],
                  'entries': {k: entries[k] for k in ('period', 'records', 'days', 'daily_avg', 'weekday_index')}}, ensure_ascii=False, indent=1))
