"""Bundle a standalone offline editor without runtime dependencies."""
import base64
from pathlib import Path
web=Path(__file__).parent/'web'
def data(name):
    return base64.b64encode((web/name).read_bytes()).decode()
html=(web/'index.html').read_text()
css=(web/'style.css').read_text().replace('inter.woff2','data:font/woff2;base64,'+data('inter.woff2'))
html=html.replace('<link rel="stylesheet" href="style.css">','<style>'+css+'</style>')
engine=Path('dist/packet-engine')
if not engine.with_suffix('.wasm').is_file():
    raise SystemExit('Build the offline engine first with bash codec/build.sh. See codec/README.md.')
worker='\n'.join([engine.with_suffix('.js').read_text(),(web/'packet-plan.js').read_text(),(web/'packet-worker.js').read_text()])
binary=base64.b64encode(engine.with_suffix('.wasm').read_bytes()).decode()
assert '</script' not in worker.lower()
credits=Path('codec/COPYING').read_text()+'\n'+Path('codec/emscripten-notices.txt').read_text()
assert '</script' not in credits.lower()
html=html.replace('</body>',f'<script type="text/plain" id="licenseText">{credits}</script></body>')
html=html.replace('</body>',f'<script type="text/plain" id="codecSource">{worker}</script>\n<script type="application/octet-stream" id="codecBinary">{binary}</script></body>')
for src in ['icons','renderer','rate','app','crop','packet-plan','packets']:
    js=(web/(src+'.js')).read_text()
    if src=='icons':
        js='/*\n'+(web/'LICENSE-icons').read_text()+'\n'+(web/'LICENSE-font').read_text()+'\n*/\nwindow.demoData="'+data('drift.mp4')+'";\n'+js
    html=html.replace(f'<script src="{src}.js"></script>','<script>'+js+'</script>')
Path('dist').mkdir(exist_ok=True)
Path('dist/Phasecut.html').write_text(html)
