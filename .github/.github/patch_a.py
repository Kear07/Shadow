import base64, json, hashlib

DATA = (
    'eyJzZXJ2ZXIvaW50ZXJuYWwvZW5naW5lL2VuZ2luZS5nbyI6W1sxMDc0LDAsWyJcdC8vIE5hdGl2'
    'ZSB0b29scyBhcmUgdGhlIGFsd2F5cy1wcmVzZW50IGNvcmU7IE1DUCBhbmQgc2tpbGwgdG9vbHMg'
    'YXJlIGFkZGVkIG9uIiwiXHQvLyB0b3Agb2YgdGhlbS4gVGhlIHByb3ZpZGVyIGNhY2hlcyB0aGUg'
    'YmxvY2sgdXAgdG8gdGhlIGxhc3QgY29yZSB0b29sIHNvIiwiXHQvLyB0b29scyBhZGRlZCBsYXRl'
    'ciBkb24ndCBpbnZhbGlkYXRlIGl0LiIsIlx0Y29yZVRvb2xOYW1lcyA6PSBtYWtlKFtdc3RyaW5n'
    'LCAwLCBsZW4oYWxsVG9vbHMpKSIsIlx0Zm9yIF8sIHQgOj0gcmFuZ2UgYWxsVG9vbHMgeyIsIlx0'
    'XHRpZiBmbiwgb2sgOj0gdFtcImZ1bmN0aW9uXCJdLihtYXBbc3RyaW5nXWFueSk7IG9rIHsiLCJc'
    'dFx0XHRpZiBuYW1lLCBvayA6PSBmbltcIm5hbWVcIl0uKHN0cmluZyk7IG9rIHsiLCJcdFx0XHRc'
    'dGNvcmVUb29sTmFtZXMgPSBhcHBlbmQoY29yZVRvb2xOYW1lcywgbmFtZSkiLCJcdFx0XHR9Iiwi'
    'XHRcdH0iLCJcdH0iXV0sWzEyODgsMCxbIlx0XHRcdFN0YWJsZVRvb2xOYW1lczogY29yZVRvb2xO'
    'YW1lcywiXV1dLCJzZXJ2ZXIvaW50ZXJuYWwvZW5naW5lL3Byb21wdF90ZW1wbGF0ZS5nbyI6W1sy'
    'OTAsMSxbIlx0XHRcdG1lbUN0eCA6PSBlLmJ1aWxkTWVtb3J5Q29udGV4dEZvclNlc3Npb24oc2Vz'
    'c2lvbklEKSJdXV0sInNlcnZlci9pbnRlcm5hbC9wcm92aWRlci9wcm92aWRlci5nbyI6W1sxNTQs'
    'MCxbIlx0Ly8gU3RhYmxlVG9vbE5hbWVzIGFyZSB0aGUgdG9vbHMgdGhhdCBhcmUgYWx3YXlzIHBy'
    'ZXNlbnQgaW4gdGhlIHJlcXVlc3QgKHRoZSIsIlx0Ly8gbmF0aXZlIHRvb2wgcmVnaXN0cnkpLiBN'
    'Q1AgYW5kIHNraWxsIHRvb2xzIGFyZSBhZGRlZCBvbiB0b3Agb2YgdGhlbSBhbmQgY2FuIiwiXHQv'
    'LyBjaGFuZ2UgYmV0d2VlbiBzZXNzaW9ucy4gUHJvdmlkZXJzIHRoYXQgc3VwcG9ydCBwcm9tcHQg'
    'Y2FjaGluZyBwbGFjZSBhIiwiXHQvLyBjYWNoZSBicmVha3BvaW50IG9uIHRoZSBsYXN0IG9mIHRo'
    'ZXNlIHRvb2xzIHNvIHRoZSBjb3JlIGJsb2NrIHN0YXlzIGNhY2hlZC4iLCJcdC8vIEVtcHR5IG1l'
    'YW5zIFwibm8gc3RhYmxlIGNvcmUga25vd25cIi4iLCJcdFN0YWJsZVRvb2xOYW1lcyBbXXN0cmlu'
    'ZyBganNvbjpcIi1cImAiLCIiXV1dLCJzZXJ2ZXIvaW50ZXJuYWwvc2Vzc2lvbi9zcWxpdGUuZ28i'
    'OltbOTk1LDEsWyJcdFx0T1JERVIgQlkgc2NvcmUgREVTQywgaWQgQVNDIl1dLFsxMTYyLDAsWyJc'
    'dHJldHVybiBuLCBuaWwiLCJ9IiwiIiwiLy8gQ291bnRNZW1vcmllcyByZXR1cm5zIHRoZSB0b3Rh'
    'bCBudW1iZXIgb2Ygc3RvcmVkIG1lbW9yaWVzLiBUaGUgZW5naW5lIHVzZXMgaXQiLCIvLyB0byBp'
    'bnZhbGlkYXRlIHRoZSBwZXItc2Vzc2lvbiBtZW1vcnkgZnJlZXplIGFzIHNvb24gYXMgYSBtZW1v'
    'cnkgaXMgc2F2ZWQgb3IiLCIvLyBkZWxldGVkLCBzbyB0aGUgaW5qZWN0ZWQgYmxvY2sgb25seSBj'
    'aGFuZ2VzIHdoZW4gdGhlIHNldCBvZiBtZW1vcmllcyBkb2VzLiIsImZ1bmMgKHMgKnNxbGl0ZVN0'
    'b3JlKSBDb3VudE1lbW9yaWVzKCkgKGludCwgZXJyb3IpIHsiLCJcdHZhciBuIGludCIsIlx0aWYg'
    'ZXJyIDo9IHMuZGIuUXVlcnlSb3coYFNFTEVDVCBDT1VOVCgqKSBGUk9NIG1lbW9yaWVzYCkuU2Nh'
    'bigmbik7IGVyciAhPSBuaWwgeyIsIlx0XHRyZXR1cm4gMCwgZm10LkVycm9yZihcInNlc3Npb24v'
    'c3FsaXRlOiBjb3VudCBtZW1vcmllczogJXdcIiwgZXJyKSIsIlx0fSJdXV19'
)

HUNKS = json.loads(base64.b64decode(DATA).decode())
NL = chr(10)
EXPECTED = '3a6399a1a9fee0562253124d3512b49a69ca03116e05ff906a84a0db366f7cb6'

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
