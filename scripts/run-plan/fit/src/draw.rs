// The shop as a weighted draw without replacement. weight(card) = exp(linear in state). Score equations balance every state feature.
use crate::data::*;use crate::shop::*;
pub const NUM:usize=21;pub const NS:usize=14+33+NUM*3+128+33;pub const HV:usize=NS-33;pub const UP:usize=47+NUM*3;// round, hero, numbers, upgrades
pub const NB:usize=14+15+7+7;
pub struct Net{pub t:Items,pub rel:Vec<u8>,pub np:usize,pub w:Vec<f32>,pub lite:bool} // per card: NS state + n owned + NB coverage/price bins
pub struct Row{pub s:Vec<(u16,f32)>,pub have:Vec<u16>,pub bf:Vec<u16>,pub new:Vec<(u16,bool)>,pub rolls:i16,pub gold:f32,pub hist:Vec<u8>,pub ph:u8,pub v:f32}
impl Net{
 pub fn new()->Net{let t=items();let rl=rel(&t);let np=NS+t.n+NB;let w=vec![0.;np*t.nc];Net{t,rel:rl,np,w,lite:std::env::var("LITE").is_ok()}}
 pub fn load(p:&str)->Net{let mut n=Net::new();let b=std::fs::read(p).unwrap();n.w=b.chunks(4).map(|c|f32::from_le_bytes([c[0],c[1],c[2],c[3]])).collect();n}
 pub fn row(&self,d:&[i16],p:usize,r:usize,o:&mut Row)->bool{let q=p*N;let b=q+OS+r*SH;let n=d[b+1];let s=q+OR+(r-1)*RD;if d[b]==0||n<1||d[s+15]==0{return false}
  have(d,q,r-1,&self.t,&mut o.have);before(d,b,&self.t,&mut o.bf);o.new.clear();o.rolls=n;for i in 0..14{let v=d[b+3+i];if v>0{let k=self.t.ix[v as usize];if (k as usize)<self.t.nc&&!o.new.iter().any(|z|z.0==k){
    let mut bt=d[b+17]>>i&1==1;let mut rr=r+1;while !bt&&rr<15{let c=q+OS+rr*SH;let mut k=false;for j in 0..4{if d[c+18+j]==v{k=true;if d[c+22]>>j&1==1{bt=true}}}if !k{break}rr+=1}
    // some finished purchases are not flagged: then it shows up in the gear
    if !bt&&!o.have.contains(&k){let mut h=vec![];have(d,q,r,&self.t,&mut h);bt=h.contains(&k)}
    o.new.push((k,bt))}}}
  if o.new.is_empty(){return false}
  o.s.clear();let g0=q/(4*N)*(4*N);let mut inc=0f32;for m in 0..4{let z=g0+m*N+OR+r*RD;if z!=q+OR+r*RD{inc=inc.max((d[z+1] as f32-d[z-RD+1] as f32)*4.)}}let inc=inc.clamp(0.,8000.);let now=s+RD;let g=d[s+2] as f32*4.+inc;let w=d[s+1] as f32*4.+inc;let lost=(d[now+4]-d[s+4]).max(0) as f32;let shard=(1..r).any(|k|(3..17).any(|i|d[q+OS+k*SH+i]>0&&self.t.name[self.t.ix[d[q+OS+k*SH+i] as usize].min(self.t.n as u16-1) as usize]=="aghanims_shard"));o.gold=g;o.s.push((r as u16,1.));o.s.push((14+d[q] as u16,1.));
  let fin=o.have.iter().filter(|&&h|!self.t.deep[h as usize].is_empty()).count() as f32;
  let v=[g/2000.-0.5,(g/2000.).min(3.).powi(2)*0.3,((g+100.)/1000.).ln(),(w/10000.)-1.,(w/10000.).powi(2)*0.2,((w+500.)/8000.).ln(),d[now] as f32/12.-1.,o.have.len() as f32/3.-1.,(o.have.len() as f32/6.).powi(2),fin/3.-1.,d[s+5] as f32/8.-1.,(fin/4.).powi(2),inc/2000.-1.,(d[s+2] as f32*4./2000.).min(4.)-0.5,shard as u8 as f32,(o.v-0.5)*3.,(o.v-0.5).powi(2)*8.,d[s+3] as f32/2.-0.7,d[now+4] as f32/2.-0.7,(d[q+3]-1214) as f32/4.,lost];let f=if r<5{0}else if r<9{1}else{2};o.ph=f as u8;o.hist.clear();o.hist.resize(self.t.nc,0);for k in 1..r{let c=q+OS+k*SH;if d[c+1]<1{continue}for i in 0..14{let v=d[c+3+i];if v>0{let x=self.t.ix[v as usize] as usize;if x<self.t.nc{let b=d[c+17]>>i&1==1||o.hist[x]>2;o.hist[x]=(if b{3}else{1})+(r-k>3) as u8}}}}
  if self.lite{o.v=0.5;for i in [0usize,1,2,7,8,9,11,14]{o.s.push(((47+f*NUM+i) as u16,v[i]))}return true}for(i,x) in v.iter().enumerate(){o.s.push(((47+f*NUM+i) as u16,*x))}o.s.push((HV as u16+d[q] as u16,(o.v-0.5)*3.));o.s.push(((UP+120+d[q+5].clamp(1,6) as usize) as u16,1.));for u in 0..120{let x=d[q+OU+u];if x>0{o.s.push(((UP+u) as u16,((x as f32).sqrt()*0.5).min(4.)))}}true}
 pub fn extra(&self,o:&Row,x:usize)->[usize;5]{let mut c=0f32;for &h in &o.have{if self.rel[x*self.t.n+h as usize]==1{c+=self.t.cost[h as usize]}}let k=self.t.cost[x];let f=c/k;let left=(k-c).max(50.);let a=if c==0.{0}else if f<0.2{1}else if f<0.35{2}else if f<0.5{3}else if f<0.7{4}else if f<0.95{5}else{6};let g=o.gold/left;let z=if g<0.1{0}else if g<0.25{1}else if g<0.5{2}else if g<0.75{3}else if g<1.{4}else if g<2.{5}else{6};[NS+self.t.n+a,NS+self.t.n+7+z,NS+self.t.n+14+o.ph as usize*5+o.hist[x] as usize,NS+self.t.n+29+a,NS+self.t.n+36+z]}
 /// inclusion chance of every card given how many new cards came up; 0 when it could not come up
 pub fn probs(&self,o:&Row,pi:&mut [f32],ex:&mut [[usize;5]]){let nc=self.t.nc;let mut mx=-1e9f32;for x in 0..nc{if o.bf.contains(&(x as u16)){pi[x]=f32::NEG_INFINITY;continue}let w=&self.w[x*self.np..(x+1)*self.np];let mut z=0.;for &(i,v) in &o.s{z+=w[i as usize]*v}for &h in &o.have{z+=w[NS+h as usize]}let e=self.extra(o,x);ex[x]=e;z+=w[e[0]]+w[e[1]]+w[e[2]]+(w[e[3]]+w[e[4]])*(o.v-0.5)*3.;pi[x]=z;mx=mx.max(z)}
  let mut s=0.;for x in 0..nc{pi[x]=if pi[x]==f32::NEG_INFINITY{0.}else{(pi[x]-mx).exp()};s+=pi[x]}
  let k=(o.new.len() as f32).min(40.);let mut l=k/s;for _ in 0..6{let(mut f,mut g)=(0.,0.);for x in 0..nc{let e=(-l*pi[x]).exp();f+=1.-e;g+=pi[x]*e}l+=((k-f)/g.max(1e-6)).max(-0.5*l).min(4.*l+k/s)}for x in 0..nc{pi[x]=1.-(-l*pi[x]).exp()}}
}
impl Row{pub fn new()->Row{Row{s:vec![],have:vec![],bf:vec![],new:vec![],rolls:0,gold:0.,hist:vec![],ph:0,v:0.5}}}
