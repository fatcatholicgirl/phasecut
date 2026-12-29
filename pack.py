"""Bundle a standalone offline editor without runtime dependencies."""
import base64
from pathlib import Path
web=Path(__file__).parent/'web'
def data(name):
    return base64.b64encode((web/name).read_bytes()).decode()
html=(web/'index.html').read_text()
css=(web/'style.css').read_text().replace('inter.woff2','data:font/woff2;base64,'+data('inter.woff2'))
html=html.replace('<link rel="stylesheet" href="style.css">','<style>'+css+'</style>')
for src in ['icons','renderer','rate','app']:
    js=(web/(src+'.js')).read_text()
    if src=='icons':
        js='/*\n'+(web/'LICENSE-icons').read_text()+'\n'+(web/'LICENSE-font').read_text()+'\n*/\nwindow.demoData="'+data('drift.mp4')+'";\n'+js
    html=html.replace(f'<script src="{src}.js"></script>','<script>'+js+'</script>')
Path('dist').mkdir(exist_ok=True)
Path('dist/Phasecut.html').write_text(html)
