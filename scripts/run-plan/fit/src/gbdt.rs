// Small histogram gradient boosting for a yes/no outcome.
use crate::data::par;
pub struct Tree{pub f:Vec<u16>,pub t:Vec<u8>,pub v:Vec<f32>} // complete tree, depth D
pub const D:usize=6;
pub struct Model{pub base:f32,pub trees:Vec<Tree>,pub cuts:Vec<Vec<f32>>}
pub fn cuts(x:&[f32],nf:usize)->Vec<Vec<f32>>{let n=x.len()/nf;let r=par(nf,|q|q.map(|f|{let st=(n/200000).max(1);let mut v:Vec<f32>=(0..n).step_by(st).map(|i|x[i*nf+f]).collect();v.sort_by(|a,b|a.partial_cmp(b).unwrap());let mut c=vec![];for k in 1..64{let a=v[v.len()*k/64];if c.last().map_or(true,|&l|a>l){c.push(a)}}c}).collect::<Vec<_>>());r.into_iter().flatten().collect()}
pub fn bin(x:&[f32],nf:usize,c:&[Vec<f32>])->Vec<u8>{let n=x.len()/nf;let r=par(n,|q|{let mut o=Vec::with_capacity(q.len()*nf);for i in q{for f in 0..nf{let v=x[i*nf+f];o.push(c[f].partition_point(|&z|z<=v) as u8)}}o});r.concat()}
pub fn fit(sq:bool,b:&[u8],nf:usize,y:&[f32],use_:&[u32],rounds:usize,lr:f32,lam:f32,cuts:Vec<Vec<f32>>)->Model{
 let m=y.iter().sum::<f32>()/y.len() as f32;let _=m;let mut s=0f64;for &i in use_{s+=y[i as usize] as f64}let p=(s/use_.len() as f64) as f32;let base=if sq{p}else{(p/(1.-p)).ln()};
 let n=use_.len();let mut z=vec![base;n];let mut trees=vec![];let mh=if sq{3000.}else{40.};
 for _ in 0..rounds{let mut node=vec![0u8;n];let mut t=Tree{f:vec![0;1<<D],t:vec![255;1<<D],v:vec![0.;1<<D]};
  let gh:Vec<(f32,f32)>=par(n,|q|q.map(|i|{if sq{return (y[use_[i] as usize]-z[i],1.)}let p=1./(1.+(-z[i]).exp());(y[use_[i] as usize]-p,p*(1.-p))}).collect::<Vec<_>>()).concat();
  for d in 0..=D{let k=1<<d;let hs=par(n,|q|{let mut h=vec![(0f64,0f64);if d<D{k*nf*64}else{k}];for i in q{let (g,w)=gh[i];if d<D{let o=node[i] as usize*nf*64;let r=&b[use_[i] as usize*nf..][..nf];for f in 0..nf{let e=&mut h[o+f*64+r[f] as usize];e.0+=g as f64;e.1+=w as f64}}else{let e=&mut h[node[i] as usize];e.0+=g as f64;e.1+=w as f64}}h});
   let mut h=hs[0].clone();for a in &hs[1..]{for (x,y) in h.iter_mut().zip(a){x.0+=y.0;x.1+=y.1}}
   if d==D{for j in 0..k{t.v[j]=(lr as f64*h[j].0/(h[j].1+lam as f64)) as f32}
     let nz:Vec<f32>=par(n,|q|q.map(|i|z[i]+t.v[node[i] as usize]).collect::<Vec<_>>()).concat();z=nz;break}
   for j in 0..k{let o=j*nf*64;let mut tg=0.;let mut tw=0.;for b in 0..64{tg+=h[o+b].0;tw+=h[o+b].1}let mut best=1e-12;for f in 0..nf{let mut a=0.;let mut c=0.;for b in 0..63{let e=h[o+f*64+b];a+=e.0;c+=e.1;if c<mh||tw-c<mh{continue}let gain=a*a/(c+lam as f64)+(tg-a)*(tg-a)/(tw-c+lam as f64)-tg*tg/(tw+lam as f64);if gain>best{best=gain;t.f[k+j]=f as u16;t.t[k+j]=b as u8}}}}
   let nn:Vec<u8>=par(n,|q|q.map(|i|{let j=node[i] as usize;let r=b[use_[i] as usize*nf+t.f[k+j] as usize];(j*2+(r>t.t[k+j]) as usize) as u8}).collect::<Vec<_>>()).concat();node=nn}
  trees.push(t)}
 Model{base,trees,cuts}}
pub fn predict(m:&Model,r:&[u8])->f32{let mut z=m.base;for t in &m.trees{let mut j=0;for d in 0..D{let k=(1<<d)+j;j=j*2+(r[t.f[k] as usize]>t.t[k]) as usize}z+=t.v[j]}z}
