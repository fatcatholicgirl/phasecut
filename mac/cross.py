"""Build a universal app from Linux using Zig 0.13 and local link interfaces."""
import sys,os,shutil,subprocess,struct,plistlib
from pathlib import Path
build=Path('dist')
app=build/'Phasecut.app'/'Contents'
for part in ['MacOS','Resources']:
    (app/part).mkdir(parents=True,exist_ok=True)
shutil.copy2('mac/Info.plist',app)
minimum=plistlib.loads((app/'Info.plist').read_bytes())['LSMinimumSystemVersion']
shutil.copy2('mac/Phasecut.icns',app/'Resources')
shutil.copy2(build/'Phasecut.html',app/'Resources')
os.environ['ZIG_GLOBAL_CACHE_DIR']=str(build.resolve()/'zigcache')
os.environ['ZIG_LOCAL_CACHE_DIR']=str(build.resolve()/'local')
def interface(name,classes='',symbols=''):
    targets='[ x86_64-macos, arm64-macos ]'
    path='/usr/lib/libobjc.A.dylib' if name=='objc' else f'/System/Library/Frameworks/{name}.framework/Versions/{"C" if name in ["AppKit","Foundation"] else "A"}/{name}'
    data=f"""--- !tapi-tbd
tbd-version: 4
targets: {targets}
install-name: '{path}'
exports:
  - targets: {targets}
"""
    for key,items in [('objc-classes',classes),('symbols',symbols)]:
        if items:data+='    '+key+': [ '+', '.join(items.split())+' ]\n'
    (build/f'lib{name}.tbd').write_text(data+'...\n')
    return '-l'+name
libs=[
    interface('AppKit','NSWindow NSApplication NSMenu NSOpenPanel NSSavePanel NSAppearance NSAlert'),
    interface('Foundation','NSNumber NSDictionary NSData NSMutableData NSBundle'),
    interface('WebKit','WKContentWorld WKWebView WKWebViewConfiguration'),
    interface('CoreFoundation',symbols='___CFConstantStringClassReference'),
    interface('objc','NSObject','''_objc_autoreleasePoolPop _objc_autoreleasePoolPush _objc_retain _objc_release
    _objc_storeStrong _objc_retainAutoreleasedReturnValue _objc_unsafeClaimAutoreleasedReturnValue
    _objc_autoreleaseReturnValue _objc_msgSend _objc_alloc __objc_empty_cache _objc_retainAutoreleaseReturnValue''')
]
parts=[]
for cpu in ('x86_64','aarch64'):
    part=build/cpu
    subprocess.run([sys.argv[1],'cc','-target',cpu+'-macos.'+minimum,'-Os','-s','-DCROSS_BUILD','-fobjc-arc','-fblocks',
        'mac/Phasecut.m','-Wl,-headerpad,0x1000','-Ldist',*libs,'-o',str(part)],check=True)
    parts.append(part.read_bytes())
binary=bytearray(struct.pack('>II',0xcafebabe,2))
data=bytearray()
for part in parts:
    offset=(len(data)+48+16383)//16384*16384
    cpu,sub=struct.unpack_from('<II',part,4)
    binary+=struct.pack('>5I',cpu,sub,offset,len(part),14)
    data.extend(b'\0'*(offset-48-len(data)))
    data+=part
target=app/'MacOS'/'Phasecut'
target.write_bytes(binary+data)
target.chmod(0o755)
