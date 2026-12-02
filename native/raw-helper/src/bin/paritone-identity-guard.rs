//! Private line protocol. EOF releases all leases, including after a host crash.
use sha2::{Digest, Sha256};
use std::{
    ffi::c_void,
    fs::{File, OpenOptions},
    io::{self, BufRead, Write},
    os::windows::{fs::OpenOptionsExt, io::AsRawHandle},
    path::{Path, PathBuf},
};
#[repr(C)]
#[derive(PartialEq, Eq, Default)]
struct FileId {
    volume: u64,
    id: [u8; 16],
}
#[link(name = "kernel32")]
unsafe extern "system" {
    fn GetFileInformationByHandleEx(h: *mut c_void, class: i32, out: *mut FileId, len: u32) -> i32;
    fn GetFinalPathNameByHandleW(h: *mut c_void, path: *mut u16, len: u32, flags: u32) -> u32;
    fn GetDriveTypeW(root: *const u16) -> u32;
    fn GetVolumeInformationByHandleW(
        h: *mut c_void,
        name: *mut u16,
        len: u32,
        serial: *mut u32,
        max: *mut u32,
        flags: *mut u32,
        fs: *mut u16,
        fslen: u32,
    ) -> i32;
}
fn identity(f: &File) -> io::Result<FileId> {
    let mut id = FileId::default();
    if unsafe {
        GetFileInformationByHandleEx(f.as_raw_handle(), 18, &mut id, size_of::<FileId>() as u32)
    } == 0
        || id.id == [0; 16]
    {
        return Err(io::Error::last_os_error());
    }
    Ok(id)
}
fn local_ntfs(f: &File) -> bool {
    let mut buf = [0u16; 32768];
    let mut fs = [0u16; 32];
    let h = f.as_raw_handle();
    unsafe {
        let n = GetFinalPathNameByHandleW(h, buf.as_mut_ptr(), buf.len() as u32, 0) as usize;
        if n < 7
            || n >= buf.len()
            || !String::from_utf16_lossy(&buf[..4]).eq(r"\\?\")
            || buf[5] != 58
            || buf[6] != 92
        {
            return false;
        }
        let root = [buf[4], 58, 92, 0];
        use std::ptr::null_mut;
        GetDriveTypeW(root.as_ptr()) == 3
            && GetVolumeInformationByHandleW(
                h,
                null_mut(),
                0,
                null_mut(),
                null_mut(),
                null_mut(),
                fs.as_mut_ptr(),
                32,
            ) != 0
            && fs[..5] == [78, 84, 70, 83, 0]
    }
}
fn open(path: &Path) -> io::Result<File> {
    OpenOptions::new().read(true).share_mode(1).open(path)
}
fn run() -> io::Result<()> {
    let root = PathBuf::from(
        std::env::args_os()
            .nth(1)
            .ok_or(io::ErrorKind::InvalidInput)?,
    );
    let mut files = Vec::new();
    let mut hashes = Vec::new();
    let mut bytes = 0u64;
    for name in ["paritone-raw.exe", "paritone-libraw.exe", "libraw.dll"] {
        let path = root.join(name);
        let mut f = open(&path)?;
        if !local_ntfs(&f) {
            return Err(io::ErrorKind::Unsupported.into());
        }
        let id = identity(&f)?;
        let mut hash = Sha256::new();
        bytes += io::copy(&mut f, &mut hash)?;
        hashes.push(format!("{:x}", hash.finalize()));
        files.push((f, path, id));
    }
    let mut out = io::stdout().lock();
    writeln!(
        out,
        "{}",
        serde_json::json!({"hashes":hashes,"bytes":bytes})
    )?;
    out.flush()?;
    for line in io::stdin().lock().lines() {
        if line? != "check" {
            break;
        }
        let ok = files
            .iter()
            .all(|(_, p, id)| open(p).and_then(|f| identity(&f)).is_ok_and(|i| i == *id));
        writeln!(out, "{}", ok)?;
        out.flush()?;
        if !ok {
            break;
        }
    }
    Ok(())
}
fn main() {
    if run().is_err() {
        std::process::exit(1);
    }
}
