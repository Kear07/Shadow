import base64, json, hashlib

DATA = (
    'eyJzZXJ2ZXIvaW50ZXJuYWwvZW5naW5lL3Byb21wdC5nbyI6W1s2MDgsMCxbIi8vIG1lbW9yeUZy'
    'ZWV6ZUVudHJ5IGhvbGRzIGEgc2Vzc2lvbidzIGZyb3plbiBsb25nLXRlcm0tbWVtb3J5IGJsb2Nr'
    'IHRvZ2V0aGVyIiwiLy8gd2l0aCB0aGUgbnVtYmVyIG9mIHN0b3JlZCBtZW1vcmllcyBpdCB3YXMg'
    'YnVpbHQgZnJvbS4gVGhlIGJsb2NrIGlzIHJlYnVpbHQiLCIvLyBvbmx5IHdoZW4gdGhhdCBjb3Vu'
    'dCBjaGFuZ2VzLCBpLmUuIHdoZW4gYSBtZW1vcnkgd2FzIHNhdmVkIG9yIGRlbGV0ZWQuIiwidHlw'
    'ZSBtZW1vcnlGcmVlemVFbnRyeSBzdHJ1Y3QgeyIsIlx0YmxvY2sgc3RyaW5nIiwiXHRjb3VudCBp'
    'bnQiLCJ9IiwiIiwiLy8gTWVtb3J5Q291bnRlciBpcyBhbiBvcHRpb25hbCBpbnRlcmZhY2UgZm9y'
    'IG1lbW9yeSBzdG9yZXMgdGhhdCBjYW4gcmVwb3J0IGhvdyIsIi8vIG1hbnkgbWVtb3JpZXMgdGhl'
    'eSBob2xkLiBXaGVuIHRoZSBzdG9yZSBpbXBsZW1lbnRzIGl0LCB0aGUgcGVyLXNlc3Npb24gbWVt'
    'b3J5IiwiLy8gZnJlZXplIGlzIGludmFsaWRhdGVkIGFzIHNvb24gYXMgYSBtZW1vcnkgaXMgc2F2'
    'ZWQgb3IgZGVsZXRlZDsgd2hlbiBpdCBkb2VzIiwiLy8gbm90LCB0aGUgYmxvY2sgc3RheXMgZnJv'
    'emVuIGZvciB0aGUgd2hvbGUgc2Vzc2lvbi4iLCJ0eXBlIE1lbW9yeUNvdW50ZXIgaW50ZXJmYWNl'
    'IHsiLCJcdENvdW50TWVtb3JpZXMoKSAoaW50LCBlcnJvcikiLCJ9IiwiIiwiLy8gYnVpbGRNZW1v'
    'cnlDb250ZXh0Rm9yU2Vzc2lvbiByZXR1cm5zIHRoZSBsb25nLXRlcm0tbWVtb3J5IGJsb2NrIGZv'
    'ciBhIHNlc3Npb24sIiwiLy8gZnJvemVuIGFmdGVyIHRoZSBmaXJzdCBidWlsZCBzbyB0aGUgc3lz'
    'dGVtIHByb21wdCBwcmVmaXggc3RheXMgc3RhYmxlIGFjcm9zcyIsIi8vIHR1cm5zIGFuZCB0aGUg'
    'cHJvdmlkZXIncyBwcm9tcHQgY2FjaGUga2VlcHMgaGl0dGluZy4gVGhlIGJsb2NrIGlzIHJlYnVp'
    'bHQgd2hlbiIsIi8vIHRoZSBudW1iZXIgb2Ygc3RvcmVkIG1lbW9yaWVzIGNoYW5nZXMsIHNvIGEg'
    'bWVtb3J5IHNhdmVkIG1pZC1zZXNzaW9uIHN0aWxsIiwiLy8gc2hvd3MgdXAgb24gdGhlIG5leHQg'
    'dHVybi4iLCJmdW5jIChlICpFbmdpbmUpIGJ1aWxkTWVtb3J5Q29udGV4dEZvclNlc3Npb24oc2Vz'
    'c2lvbklEIHN0cmluZykgc3RyaW5nIHsiLCJcdGJsb2NrIDo9IGUuYnVpbGRNZW1vcnlDb250ZXh0'
    'KCkiLCJcdGlmIHNlc3Npb25JRCA9PSBcIlwiIHsiLCJcdFx0cmV0dXJuIGJsb2NrIiwiXHR9Iiwi'
    'IiwiXHQvLyAtMSBtZWFucyB0aGUgc3RvcmUgY2Fubm90IHJlcG9ydCBhIGNvdW50OiB0aGUgYmxv'
    'Y2sgdGhlbiBzdGF5cyBmcm96ZW4gZm9yIiwiXHQvLyB0aGUgd2hvbGUgc2Vzc2lvbiwgd2hpY2gg'
    'aXMgc3RpbGwgYmV0dGVyIHRoYW4gYSBwcmVmaXggdGhhdCByZW9yZGVycy4iLCJcdGNvdW50IDo9'
    'IC0xIiwiXHRpZiBjb3VudGVyLCBvayA6PSBlLm1lbW9yeVN0b3JlLihNZW1vcnlDb3VudGVyKTsg'
    'b2sgeyIsIlx0XHRpZiBuLCBlcnIgOj0gY291bnRlci5Db3VudE1lbW9yaWVzKCk7IGVyciA9PSBu'
    'aWwgeyIsIlx0XHRcdGNvdW50ID0gbiIsIlx0XHR9IiwiXHR9IiwiIiwiXHRpZiB2LCBvayA6PSBl'
    'Lm1lbW9yeUZyZWV6ZS5Mb2FkKHNlc3Npb25JRCk7IG9rIHsiLCJcdFx0aWYgZW50cnksIG9rIDo9'
    'IHYuKCptZW1vcnlGcmVlemVFbnRyeSk7IG9rICYmIGVudHJ5LmNvdW50ID09IGNvdW50IHsiLCJc'
    'dFx0XHRyZXR1cm4gZW50cnkuYmxvY2siLCJcdFx0fSIsIlx0fSIsIlx0ZS5tZW1vcnlGcmVlemUu'
    'U3RvcmUoc2Vzc2lvbklELCAmbWVtb3J5RnJlZXplRW50cnl7YmxvY2s6IGJsb2NrLCBjb3VudDog'
    'Y291bnR9KSIsIlx0cmV0dXJuIGJsb2NrIiwifSIsIiJdXV19'
)

HUNKS = json.loads(base64.b64decode(DATA).decode())
NL = chr(10)
EXPECTED = '2f20b234c2941c7d6ed3517790988c0a315e19bb13543a57bfef50a43e44d202'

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
