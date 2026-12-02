"""Start this build only, on a disposable non-interactive Windows desktop."""
import ctypes as c
from ctypes import wintypes as w
import os, subprocess, sys, tempfile, time, uuid
from pathlib import Path
if os.name != 'nt': raise SystemExit('Windows required')
class Startup(c.Structure):
    _fields_=[('cb',w.DWORD),('reserved',w.LPWSTR),('desktop',w.LPWSTR),('title',w.LPWSTR)]+[(n,w.DWORD) for n in ('x','y','cx','cy','xchars','ychars','fill','flags')]+[('show',w.WORD),('cb2',w.WORD),('res2',c.c_void_p),('stdin',w.HANDLE),('stdout',w.HANDLE),('stderr',w.HANDLE)]
class Proc(c.Structure):
    _fields_=[('process',w.HANDLE),('thread',w.HANDLE),('pid',w.DWORD),('tid',w.DWORD)]
u,k=c.windll.user32,c.windll.kernel32
u.CreateDesktopW.restype=w.HANDLE
u.CloseDesktop.argtypes=[w.HANDLE];k.CloseHandle.argtypes=[w.HANDLE];k.WaitForSingleObject.argtypes=[w.HANDLE,w.DWORD];k.TerminateProcess.argtypes=[w.HANDLE,w.UINT]
exe=Path(sys.argv[1]).resolve(strict=True);out=Path(sys.argv[2]).resolve(strict=True)
suite=sys.argv[3] if len(sys.argv)>3 else 'smoke'
assert suite in ('smoke','release-fixes')
profile=Path(tempfile.mkdtemp(prefix='exe-',dir=out))
probe=Path(__file__).with_name('check-packaged-renderer.mjs')
name='paritone-'+uuid.uuid4().hex;desk=u.CreateDesktopW(name,None,None,0,0x1ff,None)
if not desk: raise c.WinError()
enum_callback=c.WINFUNCTYPE(w.BOOL,w.HWND,w.LPARAM)
u.EnumDesktopWindows.argtypes=[w.HANDLE,enum_callback,w.LPARAM]
u.EnumChildWindows.argtypes=[w.HWND,enum_callback,w.LPARAM]
u.GetWindowThreadProcessId.argtypes=[w.HWND,c.POINTER(w.DWORD)]
u.GetClassNameW.argtypes=[w.HWND,w.LPWSTR,c.c_int]
u.GetWindowTextW.argtypes=[w.HWND,w.LPWSTR,c.c_int]
u.PostMessageW.argtypes=[w.HWND,w.UINT,w.WPARAM,w.LPARAM]
u.SendMessageTimeoutW.argtypes=[w.HWND,w.UINT,w.WPARAM,w.LPARAM,w.UINT,w.UINT,c.c_void_p]

def choose(pid, label, seen):
    controls=[]
    clicked=False
    @enum_callback
    def descendants(hwnd, _):
        kind=c.create_unicode_buffer(64);u.GetClassNameW(hwnd,kind,len(kind))
        if kind.value=='Button':
            text=c.create_unicode_buffer(128)
            u.SendMessageTimeoutW(hwnd,0x000D,len(text),c.addressof(text),2,200,None)
            controls.append((hwnd,text.value.replace('&','')))
        return True
    @enum_callback
    def windows(hwnd, _):
        nonlocal clicked
        owner=w.DWORD();u.GetWindowThreadProcessId(hwnd,c.byref(owner))
        kind=c.create_unicode_buffer(64);u.GetClassNameW(hwnd,kind,len(kind))
        if owner.value==pid and kind.value=='#32770':
            controls.clear();u.EnumChildWindows(hwnd,descendants,0)
            title=c.create_unicode_buffer(128);u.GetWindowTextW(hwnd,title,len(title))
            fingerprint=(hwnd,title.value,tuple(text for _,text in controls))
            if fingerprint not in seen:
                seen.add(fingerprint)
                print(f'Native dialog: {title.value} {fingerprint[2]}',flush=True)
            for button,text in controls:
                if text==label and u.PostMessageW(button,0x00F5,0,0):
                    clicked=True
                    return False
        return True
    u.EnumDesktopWindows(desk,windows,0)
    return clicked

def run(phase, data, label=None):
    (data/'DevToolsActivePort').unlink(missing_ok=True)
    si=Startup();si.cb=c.sizeof(si);si.desktop='winsta0'+chr(92)+name;pi=Proc()
    cmd=c.create_unicode_buffer(subprocess.list2cmdline([str(exe),'--user-data-dir='+str(data),'--remote-debugging-address=127.0.0.1','--remote-debugging-port=0','--disable-gpu']))
    try:
        if not k.CreateProcessW(str(exe),cmd,None,None,False,0,None,str(exe.parent),c.byref(si),c.byref(pi)):raise c.WinError()
        with subprocess.Popen(['node',str(probe),str(data),phase]) as driver:
            deadline=time.monotonic()+60
            chosen=False
            seen=set()
            try:
                while driver.poll() is None and time.monotonic()<deadline:
                    if label:chosen=choose(pi.pid,None if chosen else label,seen) or chosen
                    time.sleep(.1)
                if driver.poll() is None:raise RuntimeError(f'Packaged probe timed out: {phase}')
                if driver.returncode:raise RuntimeError(f'Packaged probe failed: {phase}; native response sent={chosen}')
                if label and not chosen:raise RuntimeError(f'Native close choice not observed: {label}')
            finally:
                if driver.poll() is None:driver.terminate()
        if k.WaitForSingleObject(pi.process,10000)!=0:raise RuntimeError('Packaged application failed to quit')
    finally:
        if pi.process:
            if k.WaitForSingleObject(pi.process,0)==258:k.TerminateProcess(pi.process,1)
            k.CloseHandle(pi.thread);k.CloseHandle(pi.process)
try:
    if suite=='smoke':run('smoke',profile)
    else:
        subprocess.run(['node',str(probe),str(profile),'seed-batch'],check=True,timeout=20)
        run('batch',profile)
        for phase,label in [('discard','放弃修改并离开'),('keep','保留恢复草稿并退出')]:
            data=profile/phase;data.mkdir()
            run(phase,data,label)
            run('restart-'+phase,data)
finally:
    u.CloseDesktop(desk)
