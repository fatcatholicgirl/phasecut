"""Check the universal executable and signed resources without a Mac SDK.
This only verifies file integrity. It does not check Apple trust or notarization.
"""
from pathlib import Path
import hashlib,struct,plistlib
contents=Path("dist/Phasecut.app/Contents")
binary=(contents/"MacOS/Phasecut").read_bytes()
info=(contents/"Info.plist").read_bytes()
resources=(contents/"_CodeSignature/CodeResources").read_bytes()
identifier=plistlib.loads(info)["CFBundleIdentifier"]
minimum=plistlib.loads(info)["LSMinimumSystemVersion"]
assert minimum=="12.6.5", "The app must launch on Monterey 12.6.5"
digest=lambda b:hashlib.sha256(b).digest()
assert (contents/'Resources/Phasecut.html').read_bytes()==Path('dist/Phasecut.html').read_bytes()
for file,attrs in plistlib.loads(resources)['files2'].items():
    assert digest((contents/file).read_bytes())==attrs['hash2']
assert struct.unpack_from(">II",binary)==(0xcafebabe,2)
architectures=set()
for i in range(2):
    cpu,sub,offset,size,align=struct.unpack_from(">5I",binary,8+20*i)
    arch=binary[offset:offset+size]
    magic,archcpu,_,filetype,commands=struct.unpack_from("<5I",arch)
    assert (magic,archcpu,filetype)==(0xfeedfacf,cpu,2)
    architectures.add(cpu)
    pos=32
    signature=None
    target=None
    dependencies=[]
    for _ in range(commands):
        cmd,n=struct.unpack_from('<II',arch,pos)
        if cmd==0x32:  # LC_BUILD_VERSION
            platform,target=struct.unpack_from('<II',arch,pos+8)
            assert platform==1, "Not a macOS executable"
        elif cmd==0x24:  # LC_VERSION_MIN_MACOSX
            target,=struct.unpack_from('<I',arch,pos+8)
        if cmd==0x1d:
            start,length=struct.unpack_from('<II',arch,pos+8)
            signature=arch[start:start+length]
        if cmd==12:
            dependencies.append(arch[pos+24:pos+n].split(b'\0')[0].decode())
        pos+=n
    assert target is not None, "No deployment target in the executable"
    version=f"{target>>16}.{(target>>8)&255}.{target&255}"
    assert version==minimum, f"macOS {version} in executable vs {minimum} in Info.plist"
    print('macOS',version,'minimum for',hex(cpu))
    for name in ['libSystem.B','libobjc.A','AppKit','Foundation','WebKit','CoreFoundation']:
        assert any(name in dependency for dependency in dependencies)
    magic,_,count=struct.unpack_from('>III',signature)
    assert magic==0xfade0cc0
    slots={}
    for j in range(count):
        slot,index=struct.unpack_from('>II',signature,12+8*j)
        length,=struct.unpack_from('>I',signature,index+4)
        slots[slot]=signature[index:index+length]
    cd=slots[0]
    magic,_,version,flags,hashes,ident,special,pages,limit,stride,kind,platform,log=struct.unpack_from('>9I4B',cd)
    assert magic==0xfade0c02 and flags&2 and kind==2 and stride==32
    assert cd[ident:].split(b'\0')[0].decode()==identifier
    for slot,src in [(1,info),(2,slots[2]),(3,resources)]:
        index=hashes-slot*stride
        assert digest(src)==cd[index:index+stride]
    assert limit==start
    for page in range(pages):
        index=hashes+page*stride
        assert digest(arch[page<<log:min(limit,(page+1)<<log)])==cd[index:index+stride]
    print(hex(cpu),pages,'code pages, metadata and resources verified')
assert architectures=={0x01000007,0x0100000c}
