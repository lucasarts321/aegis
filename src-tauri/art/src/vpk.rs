//! Reads single files from a Valve package (`pak01_dir.vpk` and its parts).
use std::{
    collections::HashMap,
    fs::File,
    io::{self, Read, Seek, SeekFrom},
    path::{Path, PathBuf},
};

const MAGIC: u32 = 0x55aa_1234;
/// The file sits in the directory package itself, after the tree.
const INSIDE: u16 = 0x7fff;
const LIMIT: u32 = 32 * 1024 * 1024;

struct Place {
    part: u16,
    offset: u32,
    size: u32,
    /// The first bytes of a file can be stored in the tree.
    head: Vec<u8>,
}
pub struct Vpk {
    dir: PathBuf,
    body: u64,
    files: HashMap<String, Place>,
}

struct Tree<'a>(&'a [u8]);
impl<'a> Tree<'a> {
    fn take(&mut self, n: usize) -> io::Result<&'a [u8]> {
        if n > self.0.len() {
            return Err(damaged());
        }
        let (a, b) = self.0.split_at(n);
        self.0 = b;
        Ok(a)
    }
    fn text(&mut self) -> io::Result<String> {
        let n = self.0.iter().position(|b| *b == 0).ok_or_else(damaged)?;
        let s = String::from_utf8_lossy(self.take(n)?).into_owned();
        self.take(1)?;
        Ok(s)
    }
    fn u16(&mut self) -> io::Result<u16> {
        Ok(u16::from_le_bytes(self.take(2)?.try_into().unwrap()))
    }
    fn u32(&mut self) -> io::Result<u32> {
        Ok(u32::from_le_bytes(self.take(4)?.try_into().unwrap()))
    }
}
fn damaged() -> io::Error {
    io::Error::new(io::ErrorKind::InvalidData, "Unreadable Dota package")
}

impl Vpk {
    /// Keeps only files whose full path passes `want`.
    pub fn open(dir: &Path, want: impl Fn(&str) -> bool) -> io::Result<Self> {
        let mut file = File::open(dir)?;
        let mut head = [0; 12];
        file.read_exact(&mut head)?;
        let mut h = Tree(&head);
        if h.u32()? != MAGIC {
            return Err(damaged());
        }
        let (version, size) = (h.u32()?, h.u32()?);
        let start = match version {
            1 => 12,
            2 => 28,
            _ => return Err(damaged()),
        };
        file.seek(SeekFrom::Start(start))?;
        let mut tree = Vec::new();
        file.take(size.into()).read_to_end(&mut tree)?;
        if tree.len() != size as usize {
            return Err(damaged());
        }
        let mut t = Tree(&tree);
        let mut files = HashMap::new();
        loop {
            let ext = t.text()?;
            if ext.is_empty() {
                break;
            }
            loop {
                let folder = t.text()?;
                if folder.is_empty() {
                    break;
                }
                loop {
                    let name = t.text()?;
                    if name.is_empty() {
                        break;
                    }
                    t.u32()?; // checksum
                    let kept = t.u16()?;
                    let place = Place {
                        part: t.u16()?,
                        offset: t.u32()?,
                        size: t.u32()?,
                        head: {
                            t.u16()?;
                            t.take(kept.into())?.to_vec()
                        },
                    };
                    let path = format!("{folder}/{name}.{ext}");
                    if want(&path) {
                        files.insert(path, place);
                    }
                }
            }
        }
        Ok(Self {
            dir: dir.to_owned(),
            body: start + u64::from(size),
            files,
        })
    }
    pub fn read(&self, path: &str) -> Option<io::Result<Vec<u8>>> {
        Some(self.load(self.files.get(path)?))
    }
    fn load(&self, at: &Place) -> io::Result<Vec<u8>> {
        if at.size > LIMIT {
            return Err(damaged());
        }
        let mut data = at.head.clone();
        if at.size == 0 {
            return Ok(data);
        }
        let (path, start) = if at.part == INSIDE {
            (self.dir.clone(), self.body)
        } else {
            let name = self.dir.file_name().unwrap_or_default().to_string_lossy();
            let part = name.replace("_dir.vpk", &format!("_{:03}.vpk", at.part));
            (self.dir.with_file_name(part), 0)
        };
        let mut file = File::open(path)?;
        file.seek(SeekFrom::Start(start + u64::from(at.offset)))?;
        file.take(at.size.into()).read_to_end(&mut data)?;
        if data.len() != at.head.len() + at.size as usize {
            return Err(damaged());
        }
        Ok(data)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn package(path: &Path) {
        let mut tree = Vec::new();
        for text in ["vtex_c", "panorama/images", "one"] {
            tree.extend(text.as_bytes());
            tree.push(0);
        }
        tree.extend(0u32.to_le_bytes());
        tree.extend(2u16.to_le_bytes());
        tree.extend(INSIDE.to_le_bytes());
        tree.extend(1u32.to_le_bytes());
        tree.extend(3u32.to_le_bytes());
        tree.extend(0xffffu16.to_le_bytes());
        tree.extend(b"ab\0\0\0");
        let mut all = Vec::new();
        for n in [MAGIC, 1, tree.len() as u32] {
            all.extend(n.to_le_bytes());
        }
        all.extend(&tree);
        all.extend(b"-cde");
        std::fs::write(path, all).unwrap();
    }
    #[test]
    fn joins_the_two_halves_of_a_file() {
        let d = tempfile::tempdir().unwrap();
        let path = d.path().join("pak01_dir.vpk");
        package(&path);
        let v = Vpk::open(&path, |_| true).unwrap();
        let name = "panorama/images/one.vtex_c";
        assert_eq!(v.read(name).unwrap().unwrap(), b"abcde");
        assert!(v.read("panorama/images/two.vtex_c").is_none());
        assert!(Vpk::open(&path, |_| false).unwrap().read(name).is_none());
    }
    #[test]
    fn a_cut_package_is_an_error() {
        let d = tempfile::tempdir().unwrap();
        let path = d.path().join("pak01_dir.vpk");
        package(&path);
        let all = std::fs::read(&path).unwrap();
        for n in 0..all.len() {
            std::fs::write(&path, &all[..n]).unwrap();
            let read = Vpk::open(&path, |_| true)
                .and_then(|v| v.read("panorama/images/one.vtex_c").unwrap());
            assert!(read.is_err(), "{n}");
        }
    }
}
