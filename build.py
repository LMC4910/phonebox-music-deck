from pathlib import Path

p = Path(__file__).resolve().parent
def read(name):
    return (p / name).read_text(encoding='utf-8')
template = read('widget/template.html')
protocol, app = read('extension/protocol.js')+'\n'+read('extension/search-wire.js')+'\n'+read('widget/appearance.js'), read('widget/app.js')
for name, additional in [('widget/music-deck.html',''),('preview/music-deck-demo.html',read('preview/mock.js'))]:
    (p/name).write_text(template.replace('/*__BUNDLE__*/', '\n'.join((protocol,additional,app))),encoding='utf-8')
