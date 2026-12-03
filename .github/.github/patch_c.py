import base64, json, hashlib

DATA = (
    'eyJzZXJ2ZXIvaW50ZXJuYWwvcHJvdmlkZXIvYW50aHJvcGljLmdvIjpbWzM2Nyw3LFsiXHQvLyBj'
    'b3JlIHRvb2wsIHRoZSBsYXN0IHRvb2wgZGVmaW5pdGlvbiBhbmQgdGhlIHNlY29uZC10by1sYXN0'
    'IG1lc3NhZ2UuIFRvZ2V0aGVyIiwiXHQvLyB3aXRoIHN5c3RlbSBibG9jayBjYWNoaW5nIGFib3Zl'
    'LCB0aGlzIHVzZXMgYWxsIDQgYXZhaWxhYmxlIGJyZWFrcG9pbnRzLiIsIlx0Ly8gVG9vbHMgYXJl'
    'IHN0YWJsZSBhY3Jvc3MgdGhlIGVudGlyZSBhZ2VudGljIGxvb3AsIGFuZCBldmVyeXRoaW5nIHVw'
    'IHRvIHRoZSIsIlx0Ly8gcGVudWx0aW1hdGUgbWVzc2FnZSBpcyBhbiBpZGVudGljYWwgcHJlZml4'
    'IGJldHdlZW4gaXRlcmF0aW9ucyAoZGVsdGEgaXMganVzdCIsIlx0Ly8gdGhlIGxhc3QgYXNzaXN0'
    'YW50IHJlc3BvbnNlICsgdG9vbCByZXN1bHRzKS4gQXQgbWVkaWFuIH41LTE1cyBiZXR3ZWVuIiwi'
    'XHQvLyBpdGVyYXRpb25zIHRoaXMgYWNoaWV2ZXMgfjg1JSsgY2FjaGUgaGl0IHJhdGUgb24gdGhl'
    'IGZ1bGwgaW5wdXQgY29udGV4dC4iLCJcdGFwcGx5Q2FjaGVCcmVha3BvaW50cyhwYXJhbXMuVG9v'
    'bHMsIHBhcmFtcy5NZXNzYWdlcywgcmVxLlN0YWJsZVRvb2xOYW1lcykiXV0sWzc3MSwzLFsiLy8g'
    'YXBwbHlDYWNoZUJyZWFrcG9pbnRzIHBsYWNlcyBjYWNoZV9jb250cm9sOiBlcGhlbWVyYWwgb24g'
    'dGhlIGxhc3QgY29yZSB0b29sLCIsIi8vIHRoZSBsYXN0IHRvb2wgZGVmaW5pdGlvbiBhbmQgdGhl'
    'IHNlY29uZC10by1sYXN0IG1lc3NhZ2UuIENvbWJpbmVkIHdpdGggc3lzdGVtIiwiLy8gYmxvY2sg'
    'Y2FjaGluZywgdGhpcyB1c2VzIGFsbCA0IGF2YWlsYWJsZSBBbnRocm9waWMgY2FjaGUgYnJlYWtw'
    'b2ludHMsIGNvdmVyaW5nIiwiLy8gdGhlIGZ1bGwgc3RhYmxlIHByZWZpeDoiXV0sWzc3NSwzLFsi'
    'Ly8gICAtIEJyZWFrcG9pbnQgMjogbGFzdCBjb3JlIHRvb2wgZGVmaW5pdGlvbiAoc3RhYmxlVG9v'
    'bE5hbWVzKSIsIi8vICAgLSBCcmVha3BvaW50IDM6IGxhc3QgdG9vbCBkZWZpbml0aW9uICh0b29s'
    'cyBkb24ndCBjaGFuZ2Ugd2l0aGluIGEgc2Vzc2lvbikiLCIvLyAgIC0gQnJlYWtwb2ludCA0OiBw'
    'ZW51bHRpbWF0ZSBtZXNzYWdlIChldmVyeXRoaW5nIGJlZm9yZSB0aGUgbGF0ZXN0IGV4Y2hhbmdl'
    'IGlzIHN0YWJsZSkiLCIvLyIsIi8vIHN0YWJsZVRvb2xOYW1lcyBhcmUgdGhlIHRvb2xzIHRoYXQg'
    'YXJlIGFsd2F5cyBzZW50ICh0aGUgbmF0aXZlIHRvb2wgcmVnaXN0cnkpLiIsIi8vIE1DUCBhbmQg'
    'c2tpbGwgdG9vbHMgYXJlIGFkZGVkIG9uIHRvcCBvZiB0aGVtIGFuZCBjYW4gY2hhbmdlIGJldHdl'
    'ZW4gc2Vzc2lvbnM7IiwiLy8gY2FjaGluZyB1cCB0byB0aGUgbGFzdCBjb3JlIHRvb2wga2VlcHMg'
    'dGhhdCBibG9jayBmcm9tIGJlaW5nIGludmFsaWRhdGVkLiIsIi8vIFRvb2xzIGFyZSBzb3J0ZWQg'
    'YnkgbmFtZSwgc28gdGhlIGJvdW5kYXJ5IGlzIHRoZSBsYXN0IGNvcmUgdG9vbCBpbiB0aGF0IG9y'
    'ZGVyLiIsIi8vIFdoZW4gaXQgaXMgYWxyZWFkeSB0aGUgbGFzdCB0b29sLCB0aGUgYnJlYWtwb2lu'
    'dCBiZWxvdyBjb3ZlcnMgaXQgYW5kIG5vdGhpbmciLCIvLyBpcyBhZGRlZC4iLCJmdW5jIGFwcGx5'
    'Q2FjaGVCcmVha3BvaW50cyh0b29scyBbXWFudGhyb3BpYy5Ub29sVW5pb25QYXJhbSwgbWVzc2Fn'
    'ZXMgW11hbnRocm9waWMuTWVzc2FnZVBhcmFtLCBzdGFibGVUb29sTmFtZXMgW11zdHJpbmcpIHsi'
    'LCJcdC8vIENhY2hlIHRoZSBsYXN0IGNvcmUgdG9vbCBkZWZpbml0aW9uLCBzbyB0aGUgYWx3YXlz'
    'LXByZXNlbnQgYmxvY2sgc3RheXMiLCJcdC8vIGNhY2hlZCBldmVuIHdoZW4gdG9vbHMgYXJlIGFk'
    'ZGVkIGFmdGVyIGl0LiIsIlx0aWYgbGVuKHN0YWJsZVRvb2xOYW1lcykgPiAwICYmIGxlbih0b29s'
    'cykgPiAxIHsiLCJcdFx0Y29yZSA6PSBtYWtlKG1hcFtzdHJpbmddYm9vbCwgbGVuKHN0YWJsZVRv'
    'b2xOYW1lcykpIiwiXHRcdGZvciBfLCBuYW1lIDo9IHJhbmdlIHN0YWJsZVRvb2xOYW1lcyB7Iiwi'
    'XHRcdFx0Y29yZVtuYW1lXSA9IHRydWUiLCJcdFx0fSIsIlx0XHRmb3IgaSA6PSBsZW4odG9vbHMp'
    'IC0gMTsgaSA+PSAwOyBpLS0geyIsIlx0XHRcdHQgOj0gdG9vbHNbaV0uT2ZUb29sIiwiXHRcdFx0'
    'aWYgdCA9PSBuaWwgfHwgIWNvcmVbdC5OYW1lXSB7IiwiXHRcdFx0XHRjb250aW51ZSIsIlx0XHRc'
    'dH0iLCJcdFx0XHRpZiBpIDwgbGVuKHRvb2xzKS0xIHsiLCJcdFx0XHRcdHQuQ2FjaGVDb250cm9s'
    'ID0gYW50aHJvcGljLk5ld0NhY2hlQ29udHJvbEVwaGVtZXJhbFBhcmFtKCkiLCJcdFx0XHR9Iiwi'
    'XHRcdFx0YnJlYWsiLCJcdFx0fSIsIlx0fSIsIiJdXV19'
)

HUNKS = json.loads(base64.b64decode(DATA).decode())
NL = chr(10)
EXPECTED = 'f544c45dc05d46ecd8e08b26a9988565547f8be0e8bd676b0fd9607a103ad983'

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
