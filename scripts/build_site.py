"""src/template.html + src/app.js + data/*.json -> index.html (데이터 내장 단일 파일, 오프라인에서도 동작)"""
import json, os
B = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
rd = lambda p: open(os.path.join(B, p), encoding='utf-8').read()
j = lambda p: json.load(open(os.path.join(B, 'data', p), encoding='utf-8'))
data = {'turf': j('turf_15143220.json'), 'faq': j('faq_15089962.json'), 'monthly': j('parking_monthly_15131671.json'),
        'entries': j('entries_15138735.json'), 'fees': j('fees_official.json'), 'zones': j('zones.json'), 'patrol': j('patrol.json')}
s = json.dumps(data, ensure_ascii=False, separators=(',', ':')).replace('</', '<\\/')
html = rd('src/template.html').replace('/*__DATA__*/', s).replace('/*__APP__*/', rd('src/app.js'))
open(os.path.join(B, 'index.html'), 'w', encoding='utf-8').write(html)
print('index.html', len(html))
