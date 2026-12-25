// Lottery test. Which cards a shop shows is chance once hero, round and owned parts are fixed.
// Y = win minus the win chance before the shop (from the other half of games).
mod data;mod shop;use data::*;use shop::*;
fn main(){let t0=std::time::Instant::now();let d=load("data/d5.bin");let v0:Vec<f32>={let b=std::fs::read("data/v0.f32").unwrap();b.chunks(4).map(|c|f32::from_le_bytes([c[0],c[1],c[2],c[3]])).collect()};
 let np=d.len()/N;let t=items();let rl=rel(&t);let nh=33;let st=|h:usize,r:usize,x:usize,c:usize|((h*14+r)*t.nc+x)*4+c;let sz=nh*14*t.nc*4;
 let ups:Vec<f32>=par(np,|q|q.map(|p|(0..128).map(|u|(d[p*N+OU+u].max(0) as f32).sqrt()).sum::<f32>()).collect::<Vec<_>>()).concat();
 // walk every risk pair (item not on show yet), f(p,r,x,class,seen,exposure)
 fn walk<T:Send>(d:&[i16],t:&Items,rl:&[u8],np:usize,init:impl Fn()->T+Sync,f:impl Fn(&mut T,usize,usize,usize,usize,bool,f32,bool)+Sync)->Vec<T>{par(np,|q|{let mut a=init();let(mut hv,mut bf)=(vec![],vec![]);for p in q{let o=p*N;for r in 1..14{let b=o+OS+r*SH;let n=d[b+1];if d[b]==0||n<1||d[o+OR+(r-1)*RD+15]==0{continue}have(d,o,r-1,t,&mut hv);before(d,b,t,&mut bf);let mut new=[u16::MAX;14];let mut bt=[false;14];for i in 0..14{let v=d[b+3+i];if v>0{new[i]=t.ix[v as usize];bt[i]=d[b+17]>>i&1==1;
      // bought later while it stays on show
      if !bt[i]{let mut rr=r+1;while rr<15{let c=o+OS+rr*SH;let mut k=false;for j in 0..4{if d[c+18+j]==v{k=true;if d[c+22]>>j&1==1{bt[i]=true}}}if !k||bt[i]{break}rr+=1}}}}
     for x in 0..t.nc{if bf.contains(&(x as u16)){continue}let c=class(t,rl,x,&hv);let k=new.iter().position(|&z|z==x as u16);let e=if k.is_some(){(n as f32+1.)/2.}else{n as f32};f(&mut a,p,r,x,c,k.is_some(),e,k.map_or(false,|k|bt[k]))}}}a})}
 let cnt=walk(&d,&t,&rl,np,||vec![[0f32;2];sz],|a,p,r,x,c,s,e,_|{let k=&mut a[st(d[p*N] as usize,r,x,c)];k[0]+=e;k[1]+=s as u8 as f32});
 let mut q=vec![[0f32;2];sz];for a in cnt{for(i,x) in a.iter().enumerate(){q[i][0]+=x[0];q[i][1]+=x[1]}}
 let rate:Vec<f32>=q.iter().map(|x|if x[0]>0.{x[1]/x[0]}else{0.}).collect();println!("rates {:.0}s",t0.elapsed().as_secs_f32());
 // sums per item, phase, half:  M*Y, M*M*Y*Y, M*M, M*take, seen, taken ; balance: M*upgrade, M*win chance before
 let ph=|r:usize|if r<5{0}else if r<9{1}else{2};let acc=walk(&d,&t,&rl,np,||vec![[0f64;10];t.nc*6],|a,p,r,x,c,s,e,tk|{let v=v0[p*16+r-1];if v.is_nan()||c==3{return}let g=p/4;let h=(d[g*4*N+4]>>1&1) as usize;let m=(s as u8 as f32-e*rate[st(d[p*N] as usize,r,x,c)]) as f64;let y=d[p*N+1] as f64-v as f64;let k=&mut a[(x*3+ph(r))*2+h];k[0]+=m*y;k[1]+=m*m*y*y;k[2]+=m*m;k[3]+=m*tk as u8 as f64;k[4]+=s as u8 as f64;k[5]+=tk as u8 as f64;let u=(ups[p]-60.) as f64/20.;k[6]+=m*u;k[7]+=m*m*u*u;let w=v as f64-0.5;k[8]+=m*w;k[9]+=m*m*w*w});
 let mut s=vec![[0f64;10];t.nc*6];for a in acc{for(i,x) in a.iter().enumerate(){for j in 0..10{s[i][j]+=x[j]}}}
 println!("effects {:.0}s",t0.elapsed().as_secs_f32());
 let (mut zu,mut zw,mut zy,mut n)=(0.,0.,0.,0.);let(mut sab,mut saa,mut sbb)=(0.,0.,0.);
 let mut rows=vec![];
 for x in 0..t.nc{for f in 0..3{let a=s[(x*3+f)*2];let b=s[(x*3+f)*2+1];let z:Vec<f64>=(0..10).map(|j|a[j]+b[j]).collect();if z[4]<3000.{continue}n+=1.;zu+=z[6]*z[6]/z[7];zw+=z[8]*z[8]/z[9];zy+=z[0]*z[0]/z[1];
   let ea=a[0]/a[2];let eb=b[0]/b[2];let w=z[2];sab+=ea*eb*w;saa+=ea*ea*w;sbb+=eb*eb*w;rows.push((z[0]/z[1].sqrt(),x,f,z))}}
 println!("item x phase cells {n}: chi2/df  upgrades {:.2}  win chance before {:.2}  outcome {:.2};  halves agree r={:.2}",zu/n,zw/n,zy/n,sab/(saa*sbb).sqrt());
 rows.sort_by(|a,b|b.0.partial_cmp(&a.0).unwrap());let pr=|r:&(f64,usize,usize,Vec<f64>)|{let z=&r.3;println!("{:22} {} seen {:>7} taken {:>4.0}%  offered {:+.2} ±{:.2}  per purchase {:+.1} ±{:.1}  z {:+.1}",t.name[r.1],["early","mid","late"][r.2],z[4],100.*z[5]/z[4],100.*z[0]/z[2],196.*z[1].sqrt()/z[2],100.*z[0]/z[3],196.*z[1].sqrt()/z[3],r.0)};
 for r in &rows[..28.min(rows.len())]{pr(r)}println!("...");for r in &rows[rows.len().saturating_sub(28)..]{pr(r)}println!("{:.0}s",t0.elapsed().as_secs_f32())}
