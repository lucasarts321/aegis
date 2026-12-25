// Win chance from the state after each round. Two halves by game, each scored by the other; newest games kept out of both.
mod data;mod gbdt;use data::*;use std::collections::HashMap;
fn main(){let pre=std::env::args().nth(1).map_or(false,|a|a=="pre");let t0=std::time::Instant::now();let d=load("data/d5.bin");let np=d.len()/N;let ng=np/4;
 // the 25 account upgrades that say most are picked by correlation with winning
 let win=|g:usize|d[g*4*N+1] as f32;let day=|g:usize|d[g*4*N+3];let fold=|g:usize|(d[g*4*N+4] as usize)&1;
 let last=1217;
 let cor=par(128,|q|q.map(|u|{let(mut s,mut ss,mut sy,mut c)=(0f64,0f64,0f64,0f64);let mut y=0f64;for g in 0..ng{if day(g)>last{continue}let v:f64=(0..4).map(|p|(d[(g*4+p)*N+OU+u].max(0) as f64).sqrt()).sum();let w=win(g) as f64;s+=v;ss+=v*v;sy+=v*w;y+=w;c+=1.}let sd=(ss/c-(s/c)*(s/c)).max(0.).sqrt();if sd<1e-6{(0.,u)}else{((sy/c-s/c*y/c).abs()/sd,u)}}).collect::<Vec<_>>()).concat();
 let mut cor=cor;cor.sort_by(|a,b|b.0.partial_cmp(&a.0).unwrap());let ups:Vec<usize>=cor[..20].iter().map(|x|x.1).collect();println!("upgrades {:?}",&cor[..8]);
 // opener strength per fold, from training games of that fold only
 let enc:Vec<HashMap<(i16,i16),(f32,f32)>>=(0..2).map(|k|{let mut m=HashMap::new();for g in 0..ng{if day(g)>last||fold(g)!=k{continue}for p in 0..4{let o=(g*4+p)*N;for key in [(d[o]+100*d[o+5],d[o+7]),(d[o]+100*d[o+5],-1)]{let e=m.entry(key).or_insert((0f32,0f32));e.0+=win(g);e.1+=1.}}}m}).collect();
 let nf=25+ups.len()*2;let rounds=14;let rows=ng*4*rounds;
 let ev=|k:usize,h:i16,s:i16|{let a=enc[k].get(&(h,-1)).copied().unwrap_or((0.,1.));let hm=(a.0+20.*0.6)/(a.1+20.);let b=enc[k].get(&(h,s)).copied().unwrap_or((0.,0.));(b.0+80.*hm)/(b.1+80.)};
 // features scored with the table of the other half
 let feats=|k:usize|->Vec<f32>{par(ng,|q|{let mut o=vec![0f32;q.len()*4*rounds*nf];let mut c=0;for g in q{let b=g*4*N;let tup:Vec<f32>=(0..4).map(|p|(0..128).map(|u|(d[b+p*N+OU+u].max(0) as f32).sqrt()).sum()).collect();let te:Vec<f32>=(0..4).map(|p|ev(k,d[b+p*N]+100*d[b+5],d[b+p*N+7])).collect();
   for p in 0..4{for r in 0..rounds{let f=&mut o[c*nf..(c+1)*nf];c+=1;let me=p;let s=|p:usize,i:usize|{let a=b+p*N+OR+r*RD;if pre&&p==me&&r>0{let z=a-RD;match i{0|4=>d[a+i] as f32,3=>(d[z+3]-(d[a+4]-d[z+4])).max(0) as f32,_=>d[z+i] as f32}}else{d[a+i] as f32}};let sum=|i:usize|(0..4).map(|p|s(p,i)).sum::<f32>();let mn=|i:usize|(0..4).map(|p|s(p,i)).fold(1e9,f32::min);
    let slots=(0..6).filter(|&i|d[b+p*N+OR+(if pre&&r>0{r-1}else{r})*RD+6+i]!=0).count() as f32;
    let v=[r as f32,s(p,0),s(p,1),s(p,2),s(p,3),s(p,4),s(p,5),slots,sum(0),sum(1),sum(2),sum(3),sum(4),sum(5),mn(1),mn(3),te[p],te.iter().sum(),tup[p],tup.iter().sum(),(0..4).filter(|&p|s(p,3)==0.).count() as f32,(0..4).map(|p|s(p,4)).fold(0.,f32::max),te.iter().cloned().fold(9.,f32::min),s(p,1)/(sum(1)+1.),d[b+5] as f32];
    f[..25].copy_from_slice(&v);for (j,&u) in ups.iter().enumerate(){f[25+j]=d[b+p*N+OU+u] as f32;f[25+ups.len()+j]=(0..4).map(|p|d[b+p*N+OU+u] as f32).sum()}}}}o}).concat()};
 let mut out=vec![f32::NAN;np*16];let mut test:Vec<Vec<f32>>=vec![];
 for k in 0..2{let x=feats(k);let c=gbdt::cuts(&x,nf);let b=gbdt::bin(&x,nf,&c);drop(x);let y:Vec<f32>=(0..rows).map(|i|win(i/(4*rounds))).collect();
  let alive=|i:usize|d[(i/rounds)*N+OR+(i%rounds)*RD+15]==1;
  let tr:Vec<u32>=(0..rows).filter(|&i|{let g=i/(4*rounds);fold(g)==k&&day(g)<=last&&alive(i)}).map(|i|i as u32).collect();
  println!("fold {k} rows {} {:.0}s",tr.len(),t0.elapsed().as_secs_f32());
  let m=gbdt::fit(false,&b,nf,&y,&tr,160,0.12,20.,c);
  let z:Vec<f32>=par(rows,|q|q.map(|i|gbdt::predict(&m,&b[i*nf..(i+1)*nf])).collect::<Vec<_>>()).concat();
  for i in 0..rows{let g=i/(4*rounds);if !alive(i){continue}let p=1./(1.+(-z[i]).exp());let o=&mut out[(i/rounds)*16+i%rounds];if day(g)>last{*o=if k==0{p}else{(*o+p)/2.}}else if fold(g)!=k{*o=p}}
  test.push(z);println!("fold {k} done {:.0}s",t0.elapsed().as_secs_f32())}
 println!("round  games  logloss base->model  AUC   (newest games, days > {last})");
 for r in 0..rounds{let mut v:Vec<(f32,f32)>=vec![];for g in 0..ng{if day(g)<=last||d[g*4*N+5]!=5{continue}let ps:Vec<f32>=(0..4).map(|p|out[(g*4+p)*16+r]).collect();if ps.iter().any(|x|x.is_nan()){continue}v.push((ps.iter().sum::<f32>()/4.,win(g)))}
  let n=v.len() as f32;let m=v.iter().map(|x|x.1).sum::<f32>()/n;let ll=v.iter().map(|x|-(x.1*x.0.ln()+(1.-x.1)*(1.-x.0).ln())).sum::<f32>()/n;let b=-(m*m.ln()+(1.-m)*(1.-m).ln());v.sort_by(|a,b|a.0.partial_cmp(&b.0).unwrap());let(mut rk,mut w)=(0f64,0f64);for(i,x) in v.iter().enumerate(){if x.1>0.{rk+=i as f64;w+=1.}}let auc=(rk-w*(w-1.)/2.)/(w*(n as f64-w));println!("{r:>3} {:>7} {b:.4} -> {ll:.4}  {auc:.3}",v.len())}
 save(if pre{"data/vpre.f32"}else{"data/v0.f32"},&out);println!("{:.0}s",t0.elapsed().as_secs_f32())}
