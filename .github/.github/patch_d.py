import base64, json, hashlib

DATA = (
    'eyJzZXJ2ZXIvaW50ZXJuYWwvcHJvdmlkZXIvYW50aHJvcGljX3Rlc3QuZ28iOltbMTU2MiwxLFsi'
    'XHRhcHBseUNhY2hlQnJlYWtwb2ludHModG9vbHMsIG1lc3NhZ2VzLCBuaWwpIl1dLFsxNTczLDAs'
    'WyJmdW5jIFRlc3RBcHBseUNhY2hlQnJlYWtwb2ludHNfQ29yZVRvb2xHZXRzQ2FjaGUodCAqdGVz'
    'dGluZy5UKSB7IiwiXHR0b29scyA6PSBjb252ZXJ0VG9vbHNUb1NESyhbXW1hcFtzdHJpbmddYW55'
    'eyIsIlx0XHR7XCJmdW5jdGlvblwiOiBtYXBbc3RyaW5nXWFueXtcIm5hbWVcIjogXCJyZWFkX2Zp'
    'bGVcIiwgXCJkZXNjcmlwdGlvblwiOiBcIlJlYWQgYSBmaWxlXCIsIFwicGFyYW1ldGVyc1wiOiBt'
    'YXBbc3RyaW5nXWFueXtcInR5cGVcIjogXCJvYmplY3RcIiwgXCJwcm9wZXJ0aWVzXCI6IG1hcFtz'
    'dHJpbmddYW55e319fX0sIiwiXHRcdHtcImZ1bmN0aW9uXCI6IG1hcFtzdHJpbmddYW55e1wibmFt'
    'ZVwiOiBcIndyaXRlX2ZpbGVcIiwgXCJkZXNjcmlwdGlvblwiOiBcIldyaXRlIGEgZmlsZVwiLCBc'
    'InBhcmFtZXRlcnNcIjogbWFwW3N0cmluZ11hbnl7XCJ0eXBlXCI6IFwib2JqZWN0XCIsIFwicHJv'
    'cGVydGllc1wiOiBtYXBbc3RyaW5nXWFueXt9fX19LCIsIlx0XHR7XCJmdW5jdGlvblwiOiBtYXBb'
    'c3RyaW5nXWFueXtcIm5hbWVcIjogXCJ6el9tY3BfdG9vbFwiLCBcImRlc2NyaXB0aW9uXCI6IFwi'
    'QW4gTUNQIHRvb2xcIiwgXCJwYXJhbWV0ZXJzXCI6IG1hcFtzdHJpbmddYW55e1widHlwZVwiOiBc'
    'Im9iamVjdFwiLCBcInByb3BlcnRpZXNcIjogbWFwW3N0cmluZ11hbnl7fX19fSwiLCJcdH0pIiwi'
    'IiwiXHQvLyByZWFkX2ZpbGUgYW5kIHdyaXRlX2ZpbGUgYXJlIHRoZSBzdGFibGUgY29yZTsgenpf'
    'bWNwX3Rvb2wgaXMgYWRkZWQgb24gdG9wLiIsIlx0YXBwbHlDYWNoZUJyZWFrcG9pbnRzKHRvb2xz'
    'LCBuaWwsIFtdc3RyaW5ne1wicmVhZF9maWxlXCIsIFwid3JpdGVfZmlsZVwifSkiLCIiLCJcdGlm'
    'IHRvb2xzWzBdLk9mVG9vbC5DYWNoZUNvbnRyb2wuVHlwZSAhPSBcIlwiIHsiLCJcdFx0dC5FcnJv'
    'cihcImZpcnN0IHRvb2wgc2hvdWxkIE5PVCBoYXZlIGNhY2hlX2NvbnRyb2xcIikiLCJcdH0iLCJc'
    'dGlmIHRvb2xzWzFdLk9mVG9vbC5DYWNoZUNvbnRyb2wuVHlwZSAhPSB0ZXN0Q2FjaGVFcGhlbWVy'
    'YWwgeyIsIlx0XHR0LkVycm9yKFwibGFzdCBjb3JlIHRvb2wgc2hvdWxkIGhhdmUgY2FjaGVfY29u'
    'dHJvbCBlcGhlbWVyYWxcIikiLCJcdH0iLCJcdGlmIHRvb2xzWzJdLk9mVG9vbC5DYWNoZUNvbnRy'
    'b2wuVHlwZSAhPSB0ZXN0Q2FjaGVFcGhlbWVyYWwgeyIsIlx0XHR0LkVycm9yKFwibGFzdCB0b29s'
    'IHNob3VsZCBoYXZlIGNhY2hlX2NvbnRyb2wgZXBoZW1lcmFsXCIpIiwiXHR9IiwifSIsIiIsImZ1'
    'bmMgVGVzdEFwcGx5Q2FjaGVCcmVha3BvaW50c19Db3JlVG9vbElzTGFzdFRvb2wodCAqdGVzdGlu'
    'Zy5UKSB7IiwiXHR0b29scyA6PSBjb252ZXJ0VG9vbHNUb1NESyhbXW1hcFtzdHJpbmddYW55eyIs'
    'Ilx0XHR7XCJmdW5jdGlvblwiOiBtYXBbc3RyaW5nXWFueXtcIm5hbWVcIjogXCJyZWFkX2ZpbGVc'
    'IiwgXCJkZXNjcmlwdGlvblwiOiBcIlJlYWQgYSBmaWxlXCIsIFwicGFyYW1ldGVyc1wiOiBtYXBb'
    'c3RyaW5nXWFueXtcInR5cGVcIjogXCJvYmplY3RcIiwgXCJwcm9wZXJ0aWVzXCI6IG1hcFtzdHJp'
    'bmddYW55e319fX0sIiwiXHR9KSIsIiIsIlx0Ly8gVGhlIGNvcmUgdG9vbCBpcyBhbHJlYWR5IHRo'
    'ZSBsYXN0IHRvb2w6IG5vIGV4dHJhIGJyZWFrcG9pbnQsIG5vIHBhbmljLiIsIlx0YXBwbHlDYWNo'
    'ZUJyZWFrcG9pbnRzKHRvb2xzLCBuaWwsIFtdc3RyaW5ne1wicmVhZF9maWxlXCJ9KSIsIiIsIlx0'
    'aWYgdG9vbHNbMF0uT2ZUb29sLkNhY2hlQ29udHJvbC5UeXBlICE9IHRlc3RDYWNoZUVwaGVtZXJh'
    'bCB7IiwiXHRcdHQuRXJyb3IoXCJsYXN0IHRvb2wgc2hvdWxkIGhhdmUgY2FjaGVfY29udHJvbCBl'
    'cGhlbWVyYWxcIikiLCJcdH0iLCJ9IiwiIiwiZnVuYyBUZXN0QXBwbHlDYWNoZUJyZWFrcG9pbnRz'
    'X1Vua25vd25Db3JlVG9vbE5vQ3Jhc2godCAqdGVzdGluZy5UKSB7IiwiXHR0b29scyA6PSBjb252'
    'ZXJ0VG9vbHNUb1NESyhbXW1hcFtzdHJpbmddYW55eyIsIlx0XHR7XCJmdW5jdGlvblwiOiBtYXBb'
    'c3RyaW5nXWFueXtcIm5hbWVcIjogXCJyZWFkX2ZpbGVcIiwgXCJkZXNjcmlwdGlvblwiOiBcIlJl'
    'YWQgYSBmaWxlXCIsIFwicGFyYW1ldGVyc1wiOiBtYXBbc3RyaW5nXWFueXtcInR5cGVcIjogXCJv'
    'YmplY3RcIiwgXCJwcm9wZXJ0aWVzXCI6IG1hcFtzdHJpbmddYW55e319fX0sIiwiXHRcdHtcImZ1'
    'bmN0aW9uXCI6IG1hcFtzdHJpbmddYW55e1wibmFtZVwiOiBcIndyaXRlX2ZpbGVcIiwgXCJkZXNj'
    'cmlwdGlvblwiOiBcIldyaXRlIGEgZmlsZVwiLCBcInBhcmFtZXRlcnNcIjogbWFwW3N0cmluZ11h'
    'bnl7XCJ0eXBlXCI6IFwib2JqZWN0XCIsIFwicHJvcGVydGllc1wiOiBtYXBbc3RyaW5nXWFueXt9'
    'fX19LCIsIlx0fSkiLCIiLCJcdC8vIEEgY29yZSBuYW1lIHRoYXQgaXMgbm90IGluIHRoZSBsaXN0'
    'IG11c3Qgbm90IGFkZCBhIGJyZWFrcG9pbnQuIiwiXHRhcHBseUNhY2hlQnJlYWtwb2ludHModG9v'
    'bHMsIG5pbCwgW11zdHJpbmd7XCJtaXNzaW5nX3Rvb2xcIn0pIiwiIiwiXHRpZiB0b29sc1swXS5P'
    'ZlRvb2wuQ2FjaGVDb250cm9sLlR5cGUgIT0gXCJcIiB7IiwiXHRcdHQuRXJyb3IoXCJmaXJzdCB0'
    'b29sIHNob3VsZCBOT1QgaGF2ZSBjYWNoZV9jb250cm9sXCIpIiwiXHR9IiwiXHRpZiB0b29sc1sx'
    'XS5PZlRvb2wuQ2FjaGVDb250cm9sLlR5cGUgIT0gdGVzdENhY2hlRXBoZW1lcmFsIHsiLCJcdFx0'
    'dC5FcnJvcihcImxhc3QgdG9vbCBzaG91bGQgaGF2ZSBjYWNoZV9jb250cm9sIGVwaGVtZXJhbFwi'
    'KSIsIlx0fSIsIn0iLCIiXV0sWzE1ODAsMSxbIlx0YXBwbHlDYWNoZUJyZWFrcG9pbnRzKG5pbCwg'
    'bWVzc2FnZXMsIG5pbCkiXV0sWzE2MTEsMixbIlx0YXBwbHlDYWNoZUJyZWFrcG9pbnRzKG5pbCwg'
    'bWVzc2FnZXMsIG5pbCkiLCJcdGFwcGx5Q2FjaGVCcmVha3BvaW50cyhbXWFudGhyb3BpYy5Ub29s'
    'VW5pb25QYXJhbXt9LCBtZXNzYWdlcywgbmlsKSJdXSxbMTYyMSwyLFsiXHRhcHBseUNhY2hlQnJl'
    'YWtwb2ludHModG9vbHMsIG5pbCwgbmlsKSIsIlx0YXBwbHlDYWNoZUJyZWFrcG9pbnRzKHRvb2xz'
    'LCBbXWFudGhyb3BpYy5NZXNzYWdlUGFyYW17fSwgbmlsKSJdXSxbMTYyOCwxLFsiXHRhcHBseUNh'
    'Y2hlQnJlYWtwb2ludHModG9vbHMsIHNpbmdsZSwgbmlsKSJdXSxbMTY0OSwxLFsiXHRhcHBseUNh'
    'Y2hlQnJlYWtwb2ludHMobmlsLCBtZXNzYWdlcywgbmlsKSJdXSxbMTY3NiwxLFsiXHRhcHBseUNh'
    'Y2hlQnJlYWtwb2ludHMobmlsLCBtZXNzYWdlcywgbmlsKSJdXSxbMTcwOSwxLFsiXHRhcHBseUNh'
    'Y2hlQnJlYWtwb2ludHModG9vbHMsIG1lc3NhZ2VzLCBuaWwpIl1dXX0='
)

HUNKS = json.loads(base64.b64decode(DATA).decode())
NL = chr(10)
EXPECTED = '1df2ecf925418544407df014acb68fa57e5431256d3c3ae245efd972de96c3f4'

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
