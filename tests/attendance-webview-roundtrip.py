"""Run with a headless Chromium executable. No EMIS connection."""
import base64
import io
import json
import os
import time
import zipfile
import xml.etree.ElementTree as ET
from pathlib import Path

import openpyxl
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]
assets = root / 'app/src/main/assets'
native = (root / 'app/src/main/java/com/smartemispro/app/MainActivity.kt').read_text()
html_line = next(line for line in native.splitlines() if 'val html=' in line and 'window.result=' in line)
prefix, suffix = map(json.loads, html_line.split('val html=')[1].split('+scripts+'))
scripts = '\n'.join((assets / f).read_text() for f in ['jszip.min.js', 'attendance-workbook.js'])
origin = 'https://smartemis-local.invalid/'
with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=os.environ['CHROMIUM'], args=['--no-sandbox','--single-process','--no-zygote','--disable-dev-shm-usage'])
    page = browser.new_page()
    template = base64.b64encode((assets/'attendance.xlsx').read_bytes()).decode()
    page.add_script_tag(content=scripts)
    page.add_script_tag(content=(assets/'attendance-export.js').read_text())
    data = page.evaluate("""async template=>{
      const books=[8,9,10,11,12].map(month=>({grade:'الصف السابع',section:'الشعبة ب',period:'1',academicYear:'2026-2027',year:2026,month,holidays:[2],students:[{studentId:'001',name:'Fixture',days:{1:month===9?1:0}},{studentId:'002',name:'Fixture B',days:{26:0}},{studentId:'003',name:'Fixture C',days:{26:month===8?2:0}}]}));
      const snapshot={books,binding:'a'.repeat(64),account:'b'.repeat(64),teacher:'Fixture',locked:[]};
      const {bytes}=await SmartEmisAttendanceExcel.exportAttendanceWorkbook({...snapshot,teacherName:snapshot.teacher},Uint8Array.from(atob(template),c=>c.charCodeAt(0)));
      return {bytes:btoa(Array.from(bytes,b=>String.fromCharCode(b)).join('')),snapshot};
    }""",template)
    snapshot = base64.b64encode(json.dumps(data['snapshot']).encode()).decode()

    def load(html, opaque=False):
        if opaque:
            page.goto('data:text/html;base64,'+base64.b64encode(html.encode()).decode())
        else:
            page.route(origin, lambda route: route.fulfill(content_type='text/html;charset=utf-8',body=html))
            page.goto(origin)
            page.unroute(origin)

    def wait(js):
        deadline=time.monotonic()+15
        while not page.evaluate(js):
            assert time.monotonic()<deadline, js
            page.wait_for_timeout(50)

    def inspect(encoded, opaque=False):
        load(prefix+scripts+suffix.replace('$encoded',encoded),opaque)
        wait('window.result !== undefined')
        return json.loads(page.evaluate('JSON.stringify(window.result)'))

    def review(encoded, changes):
        html=(assets/'attendance-file-review.html').read_text().replace('/* LIBRARIES */',scripts).replace('SNAPSHOT_BASE64',snapshot).replace('FILE_BASE64',encoded)
        load(html)
        wait("!document.querySelector('#status').textContent.includes('جارٍ')")
        assert page.evaluate('window.approvedAttendancePlan?.changes.length || 0')==changes
        assert ('لا توجد تغييرات' if not changes else 'التغييرات المطابقة') in page.locator('#status').inner_text()

    old_prefix=prefix.replace('<meta charset=utf-8>','')
    load(old_prefix+scripts+suffix.replace('$encoded',data['bytes']),True)
    wait('window.result !== undefined')
    print('Opaque HTML without charset:',page.evaluate('document.characterSet'),page.evaluate("window.result.error||'accepted'"))
    for opaque in [False,True]:
        assert inspect(data['bytes'],opaque)['m']['account']==data['snapshot']['account']
    review(data['bytes'],0)
    book=openpyxl.load_workbook(io.BytesIO(base64.b64decode(data['bytes'])))
    rules=book.active.data_validations.dataValidation
    assert any(r.type=='list' and r.formula1=='"1,2"' and r.allowBlank and 'AB6' in r for r in rules)
    assert all('D6' not in r and 'C6' not in r for r in rules)
    def rewrite(aug,dec=None,formula=False):
        out=io.BytesIO()
        with zipfile.ZipFile(io.BytesIO(base64.b64decode(data['bytes']))) as src, zipfile.ZipFile(out,'w',zipfile.ZIP_DEFLATED) as dest:
            for name in src.namelist():
                content=src.read(name)
                for part,ref,val in [('sheet1.xml','AB6',aug),('sheet5.xml','C4',dec)]:
                    if name=='xl/worksheets/'+part and val is not None:
                        xml=ET.fromstring(content)
                        cell=xml.find('.//{*}c[@r="'+ref+'"]')
                        ns=cell.tag[:-1]
                        if formula and part=='sheet1.xml':ET.SubElement(cell,ns+'f').text='1+1'
                        v=cell.find('{*}v')
                        if v is None:v=ET.SubElement(cell,ns+'v')
                        v.text=val
                        content=ET.tostring(xml,encoding='utf-8')
                dest.writestr(name,content)
        return base64.b64encode(out.getvalue()).decode()
    for dec,count in [(None,0),('0.00',0),('1.0',1),('2.000',1)]:
        encoded=rewrite('2.0',dec)
        assert 'm' in inspect(encoded)
        review(encoded,count)
        if count:assert page.evaluate('window.approvedAttendancePlan.changes[0].date')=='2026-12-01'
    for bad,formula in [('2.5',False),('2',True)]:
        invalid=rewrite(bad,formula=formula)
        assert inspect(invalid)['ref']=='AB6'
        load((assets/'attendance-file-review.html').read_text().replace('/* LIBRARIES */',scripts).replace('SNAPSHOT_BASE64',snapshot).replace('FILE_BASE64',invalid))
        wait("document.querySelector('#status').textContent.includes('رُفض')")
        assert not page.evaluate('Boolean(window.approvedAttendancePlan)')
    book.active=1
    for val in [0,'0',None,'bad']:
        book.active['C4']=val
        out=io.BytesIO()
        book.save(out)
        encoded=base64.b64encode(out.getvalue()).decode()
        result=inspect(encoded)
        if val=='bad':
            assert result['error']=='CELL' and result['ref']=='C4'
        else:
            assert 'm' in result
            review(encoded,int(val is not None))
    assert inspect('UEsBAQ==')['error']=='ZIP'
    assert inspect('YWJj')['error']=='NOT_XLSX'
    browser.close()
    print('Chromium: native HTML preflight and review, opaque and HTTPS origins, multimonth export and openpyxl rewrites passed.')
