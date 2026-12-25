// Can later shops be predicted? Play the draw forward and compare with what those players really saw next.
mod data;mod shop;mod draw;use data::*;use draw::*;
fn main(){let t0=std::time::Instant::now();let d=load("data/d5.bin");let np=d.len()/N;let v0:Vec<f32>=std::fs::read("data/vpre.f32").unwrap().chunks(4).map(|c|f32::from_le_bytes([c[0],c[1],c[2],c[3]])).collect();let net=Net::load("data/offers.f32");let nc=net.t.nc;
 // newest games only. Known at shop r: state. Question: does card x show up in any of the next 3 shops? State frozen, stage moves on.
 let res=par(np,|q|{let mut c=vec![[0f64;3];12];let mut base=[0f64;3];let mut o=Row::new();let mut pi=vec![0f32;nc];let mut ex=vec![[0;5];nc];for p in q{if d[p*N+3]<=1217{continue}for r in [2usize,5,8,10]{let v=v0[p*16+r];if v.is_nan(){continue}o.v=v;if !net.row(&d,p,r,&mut o){continue}
   let shops:Vec<usize>=(r+1..14).filter(|&k|d[p*N+OS+k*SH]==1&&d[p*N+OS+k*SH+1]>0).take(3).collect();if shops.len()<3{continue}
   let mut miss=vec![1f32;nc];let h=o.have.clone();let g=o.gold;for &k in &shops{ // same gear and gold as now, three or four new cards
     let keep=(o.s.clone(),o.ph);o.s.retain(|x|x.0>=14);o.s.push((k as u16,1.));let _=(&h,g);let n=o.new.len();o.new.resize(4.max(n.min(4)),(0,false));o.new.truncate(4);net.probs(&o,&mut pi,&mut ex);for x in 0..nc{miss[x]*=1.-pi[x]}o.s=keep.0;o.ph=keep.1}
   let mut seen=vec![false;nc];for &k in &shops{for i in 0..14{let v=d[p*N+OS+k*SH+3+i];if v>0{let x=net.t.ix[v as usize] as usize;if x<nc{seen[x]=true}}}}
   for x in 0..nc{if o.bf.contains(&(x as u16)){continue}let q=(1.-miss[x]).clamp(1e-4,0.9999) as f64;let s=seen[x] as u8 as f64;let b=&mut c[((q*20.) as usize).min(11)];b[0]+=q;b[1]+=s;b[2]+=1.;base[0]-=s*q.ln()+(1.-s)*(1.-q).ln();base[1]+=s;base[2]+=1.}}}(c,base)});
 let mut c=vec![[0f64;3];12];let mut b=[0f64;3];for(x,y) in res{for i in 0..12{for j in 0..3{c[i][j]+=x[i][j]}}for j in 0..3{b[j]+=y[j]}}
 println!("card shows up within 3 shops: predicted -> real");for x in &c{if x[2]>2000.{println!("  {:.1}% -> {:.1}%  (n {:.0})",100.*x[0]/x[2],100.*x[1]/x[2],x[2])}}let m=b[1]/b[2];println!("log loss {:.4} against {:.4} for a flat rate  {:.0}s",b[0]/b[2],-(m*m.ln()+(1.-m)*(1.-m).ln()),t0.elapsed().as_secs_f32())}
