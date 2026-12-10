import datetime
import json
import urllib.error
import ssl
import urllib.request

SSL_CTX = ssl._create_unverified_context()

BASE = 'https://119.3.216.103/appointment/api/v1'


def call(method, path, body=None):
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(BASE + path, data=data, method=method,
                                 headers={'Content-Type': 'application/json'})
    try:
        with urllib.request.urlopen(req, timeout=25, context=SSL_CTX) as resp:
            return resp.status, json.loads(resp.read().decode())
    except urllib.error.HTTPError as exc:
        return exc.code, json.loads(exc.read().decode())


ok = []
bad = []


def check(label, cond, extra=''):
    (ok if cond else bad).append(label + ' ' + extra)


# ---------------- 字典 ----------------
st, d = call('GET', '/medtech-dict/device-types')
check('dict list', st == 200 and len(d['data']['rows']) >= 4)
st, d = call('GET', '/medtech-dict/device-types/1')
check('dict detail', st == 200 and len(d['data']['positions']) >= 3)
st, d = call('POST', '/medtech-dict/device-types/1/positions',
             {'entryCode': 'POS-NEW', 'entryName': '新部位', 'enabled': True})
check('dict add position', st == 200 and d['data']['positionName'] == '新部位')
st, d = call('POST', '/medtech-dict/device-types/1/positions',
             {'entryCode': 'POS-NEW', 'entryName': '新部位2'})
check('dict update position', st == 200 and d['data']['positionName'] == '新部位2')
st, d = call('DELETE', '/medtech-dict/device-types/1/positions/POS-NEW')
check('dict del position', st == 200 and d['data']['removed'])
st, d = call('POST', '/medtech-dict/device-types', {'typeCode': '64', 'typeName': '钼靶'})
check('dict add type', st == 200)
st, d = call('POST', '/medtech-dict/device-types/999/positions', {'entryCode': 'X', 'entryName': 'Y'})
check('dict 404 on missing type', st == 404)

# ---------------- 服务组 ----------------
st, d = call('GET', '/medtech-appt-groups')
check('group list', st == 200 and len(d['data']['rows']) >= 3)
st, d = call('GET', '/medtech-appt-groups/exec-workgroups')
check('exec workgroups', st == 200 and len(d['data']['rows']) >= 3)
st, d = call('GET', '/medtech-appt-groups/staff-directory')
check('staff directory', st == 200 and len(d['data']['rows']) >= 4)
st, d = call('GET', '/medtech-appt-groups/MT-SG-CT')
detail = d['data']
check('group detail', st == 200 and detail['group']['groupCode'] == 'MT-SG-CT'
      and len(detail['items']) >= 1 and isinstance(detail['notices'], list))
check('group detail deptScopes', 'opd' in detail['deptScopes'] and 'ipd' in detail['deptScopes'])

body = {
    'deviceType': '1', 'address': '1号楼B1 CT室', 'matchRule': 'pass', 'matchPriority': 0,
    'appointMode': 'ITEM', 'appointType': 'TIMESLOT', 'enabled': True,
    'execWorkgroupCode': 'WG-MEDTECH-CT',
    'opdBookable': True, 'opdCenterBookable': True, 'opdDoctorBookable': True, 'opdSelfBookable': False,
    'opdBookableDays': 7, 'opdDelayMinutes': 30, 'opdReleaseMinutes': 60,
    'ipdBookable': True, 'ipdCenterBookable': True, 'ipdClinicalBookable': True, 'ipdSelfBookable': False,
    'ipdBookableDays': 7, 'ipdDelayMinutes': 0, 'ipdReleaseMinutes': 0,
    'chkBookable': False, 'chkCenterBookable': False, 'chkSelfBookable': False,
    'chkBookableDays': 7, 'chkDelayMinutes': 0, 'chkReleaseMinutes': 0,
    'deptScopes': {'opd': {'mode': 'BLACKLIST', 'deptCodes': ['WG-MEDTECH-US']}},
}
st, d = call('POST', '/medtech-appt-groups/MT-SG-CT/maintenance', body)
check('save maintenance', st == 200 and d['data']['group']['opdDelayMinutes'] == 30,
      'st=%s msg=%s' % (st, (d.get('message') or '')[:80]))
st, d = call('GET', '/medtech-appt-groups/MT-SG-CT')
check('dept scope persisted', d['data']['deptScopes']['opd']['mode'] == 'BLACKLIST')

# FR-6：同设备类型占位内容必须一致 -> 把 MR-1 改成 ITEM（设备类型 2 只有它，应允许）；再配对校验
st, d = call('POST', '/medtech-appt-groups/1/maintenance', dict(body, deviceType='1', appointMode='APPLY'))
check('FR-6 rejects APPLY on same device', st in (400, 404), 'st=%s' % st)

# FR-7：APPLY 组不维护检查项目（MR-1 是 APPLY）
st, d = call('POST', '/medtech-appt-groups/MT-SG-US/items', {'itemCode': 'X', 'itemName': 'Y', 'seatNum': 1})
check('FR-7 rejects items on APPLY group', st == 400, 'st=%s' % st)

# 注意事项 / 项目 / 人员
st, d = call('POST', '/medtech-appt-groups/MT-SG-CT/notices',
             {'noticeCode': 'N-099', 'noticeContent': '测试注意', 'enabled': True})
check('save notice', st == 200)
st, d = call('DELETE', '/medtech-appt-groups/MT-SG-CT/notices/N-099')
check('delete notice', st == 200)
st, d = call('POST', '/medtech-appt-groups/MT-SG-CT/items',
             {'itemCode': 'ITEM-NEW', 'itemName': '新项目', 'seatNum': 2})
check('save item', st == 200 and d['data']['item']['seatNum'] == 2)
st, d = call('DELETE', '/medtech-appt-groups/MT-SG-CT/items/ITEM-NEW')
check('delete item', st == 200)
st, d = call('POST', '/medtech-appt-groups/MT-SG-CT/staff', {'staffCodes': ['tech.zhang', 'nurse.zhao']})
check('save staff', st == 200 and len(d['data']['rows']) == 2)
st, d = call('POST', '/medtech-appt-groups/MT-SG-CT/enabled', {'enabled': False})
check('toggle enabled', st == 200 and d['data']['group']['enabled'] is False)
call('POST', '/medtech-appt-groups/MT-SG-CT/enabled', {'enabled': True})

# ---------------- 排班 ----------------
st, d = call('GET', '/medtech-schedule/workspace')
workspace = d['data']
check('workspace', st == 200 and workspace['counts']['groups'] >= 3)
today = workspace['today']
st, d = call('GET', '/medtech-schedule/groups/MT-SG-CT')
check('schedule group detail', st == 200 and d.get('data') is not None and 'items' in d['data'])
st, d = call('GET', '/medtech-schedule/calendar?groupCode=MT-SG-CT&from=%s&to=%s' % (today, today))
expected = len(d.get('data', {}).get('days', [{}])[0].get('slots', []))
check('calendar 1 day', st == 200 and len(d['data']['days']) == 1 and expected > 0)
st, d = call('GET', '/medtech-schedule/slots?groupCode=MT-SG-CT&date=%s' % today)
check('slots', st == 200 and len(d['data']['rows']) == expected)

st, d = call('POST', '/medtech-schedule/generate',
             {'groupCode': 'MT-SG-CT', 'days': 3, 'source': 'TEMPLATE'})
check('generate', st == 200 and d.get('data') is not None
      and d['data']['createdDays'] + d['data']['skippedDays'] == 3,
      'st=%s created=%s' % (st, (d.get('data') or {}).get('createdDays')))

rows = call('GET', '/medtech-schedule/slots?groupCode=MT-SG-CT&date=%s' % today)[1]['data']['rows']
slot = rows[3]
st, d = call('POST', '/medtech-schedule/slots/%s/capacity' % slot['slotCode'], {'canNum': 6})
check('slot capacity', st == 200 and d['data']['canNum'] == 6)
st, d = call('POST', '/medtech-schedule/slots/%s/capacity' % slot['slotCode'], {'canNum': 0})
check('capacity below reserved accepted-or-conflict', st in (200, 409))

st, d = call('POST', '/medtech-schedule/slots/%s/status' % slot['slotCode'], {'status': 'SUSPENDED'})
check('slot suspend', st == 200 and d['data']['slotStatus'] == 'SUSPENDED')
st, d = call('POST', '/medtech-schedule/slots/%s/status' % slot['slotCode'], {'status': 'OPEN'})
check('slot open', st == 200 and d['data']['slotStatus'] == 'OPEN')

holiday = (datetime.date.today() + datetime.timedelta(days=9)).isoformat()
st, d = call('POST', '/medtech-schedule/holidays',
             {'groupCode': 'MT-SG-CT', 'date': holiday, 'holiday': 'HOLIDAY', 'reason': '测试国庆'})
check('save holiday', st == 200, 'st=%s msg=%s' % (st, (d.get('message') or '')[:60]))
st, d = call('GET', '/medtech-schedule/holidays?groupCode=MT-SG-CT&from=%s&to=%s' % (holiday, holiday))
check('holiday listed', st == 200 and d.get('data') is not None and len(d['data']['rows']) == 1,
      'st=%s rows=%s' % (st, len((d.get('data') or {}).get('rows', []))))
st, d = call('GET', '/medtech-schedule/slots?groupCode=MT-SG-CT&date=%s' % holiday)
check('holiday day has no slots', st == 200 and len(d['data']['rows']) == 0)
st, d = call('DELETE', '/medtech-schedule/holidays?groupCode=MT-SG-CT&date=%s' % holiday)
check('remove holiday', st == 200 and d['data']['removed'])
st, d = call('GET', '/medtech-schedule/slots?groupCode=MT-SG-CT&date=%s' % holiday)
check('slots back after holiday removed', st == 200 and len(d['data']['rows']) == expected)

target = (datetime.date.today() + datetime.timedelta(days=10)).isoformat()
st, d = call('POST', '/medtech-schedule/days/MT-SG-CT/%s/close' % target, {'reason': '设备检修'})
check('close day', st == 200)
st, d = call('GET', '/medtech-schedule/slots?groupCode=MT-SG-CT&date=%s' % target)
check('closed day no slots', st == 200 and len(d['data']['rows']) == 0)
st, d = call('POST', '/medtech-schedule/days/MT-SG-CT/%s/reopen' % target, {})
check('reopen day', st == 200 and d['data']['slotCount'] == expected)

# ---------------- 既有预约链路 ----------------
st, d = call('GET', '/medtech/slots?groupCode=MT-SG-CT&date=%s' % today)
check('legacy /medtech/slots', st == 200 and len(d['data']) == expected)
st, d = call('GET', '/medtech/groups')
check('legacy /medtech/groups', st == 200 and len(d['data']) >= 3)
st, d = call('GET', '/appointment-center/rows')
check('center rows', st == 200 and len(d['data']) >= 1)

print('\n=== PASS %d / FAIL %d ===' % (len(ok), len(bad)))
for line in bad:
    print(' FAIL:', line)
