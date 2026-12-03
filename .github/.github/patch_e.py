import base64, json, hashlib

DATA = (
    'eyJzZXJ2ZXIvaW50ZXJuYWwvZW5naW5lL2VuZ2luZS5nbyI6IFtbMjE4LCAwLCBbIiIsICJc'
    'dC8vIG1lbW9yeUZyZWV6ZSBjYWNoZXMgZWFjaCBzZXNzaW9uJ3MgbG9uZy10ZXJtLW1lbW9y'
    'eSBibG9jayBzbyB0aGUgc3lzdGVtIiwgIlx0Ly8gcHJvbXB0IHByZWZpeCBzdGF5cyBieXRl'
    'LWlkZW50aWNhbCBhY3Jvc3MgdHVybnMgYW5kIHRoZSBwcm92aWRlcidzIHByb21wdCIsICJc'
    'dC8vIGNhY2hlIGtlZXBzIGhpdHRpbmcuIEtleWVkIGJ5IHNlc3Npb25JRDtcbmludmFsaWRh'
    'dGVkIHdoZW4gdGhlIG51bWJlciBvZiIsICJcdC8vIHN0b3JlZCBtZW1vcmllcyBjaGFuZ2Vz'
    'LiBTZWUgYnVpbGRNZW1vcnlDb250ZXh0Rm9yU2Vzc2lvbi4iLCAiXHRtZW1vcnlGcmVlemUg'
    'c3luYy5NYXAgLy8gbWFwW3N0cmluZ10qbWVtb3J5RnJlZXplRW50cnkiXV19XX0='
)

HUNKS = json.loads(base64.b64decode(DATA).decode())
NL = chr(10)
EXPECTED = 'f83dbebc6b02705818981e0cdba82f8b9d2a93967d56977a4a268e8dd6c12a8f'

for path, hunks in HUNKS.items():
    lines = open(path).read().split(NL)
    for start, ndel, new in sorted(hunks, key=lambda x: -x[0]):
        lines[start:start + ndel] = new
    open(path, 'w').write(NL.join(lines))
    print('patched', path)

h = hashlib.sha256()
for path in sorted(HUNKS):
    h.update(open(path, 'rb').read())
if h.hexdigest() != EXPECTED:
    raise SystemExit('mismatch ' + h.hexdigest())
print('ok')
