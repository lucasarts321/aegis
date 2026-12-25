use std::fs::File;use std::io::Read;
pub const N:usize=1248;pub const OU:usize=16;pub const OR:usize=OU+128;pub const OS:usize=OR+256;pub const OD:usize=OS+48*16;pub const SH:usize=48;pub const RD:usize=16;
pub fn load(p:&str)->Vec<i16>{let mut f=File::open(p).unwrap();let n=f.metadata().unwrap().len() as usize;let mut v:Vec<i16>=vec![0;n/2];let b=unsafe{std::slice::from_raw_parts_mut(v.as_mut_ptr() as *mut u8,n)};f.read_exact(b).unwrap();v}
pub fn save<T>(p:&str,v:&[T]){let b=unsafe{std::slice::from_raw_parts(v.as_ptr() as *const u8,std::mem::size_of_val(v))};std::fs::write(p,b).unwrap()}
pub fn threads()->usize{24}
/// Split 0..n into chunks, run in parallel, return results in order.
pub fn par<T:Send>(n:usize,f:impl Fn(std::ops::Range<usize>)->T+Sync)->Vec<T>{let t=threads();let s=(n+t-1)/t;std::thread::scope(|sc|{let h:Vec<_>=(0..t).map(|i|{let f=&f;sc.spawn(move||f((i*s).min(n)..((i+1)*s).min(n)))}).collect();h.into_iter().map(|x|x.join().unwrap()).collect()})}

pub fn inset(d:&[i16],p:usize)->bool{static S:std::sync::OnceLock<String>=std::sync::OnceLock::new();let s=S.get_or_init(||std::env::var("SET").unwrap_or("AB".into()));let old=d[p*N+3]<=1217;let five=d[p*N+5]==5;match s.as_str(){"A"=>old&&five,"B"=>old&&!five,"AB"=>old,"C"=>!old&&five,"S"=>!old&&!five,_=>panic!()}}
pub fn openers()->Vec<i16>{std::fs::read_to_string("data/openers.txt").unwrap().lines().nth(1).unwrap().split(' ').map(|x|x.parse().unwrap()).collect()}
