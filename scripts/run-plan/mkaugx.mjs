import fs from "node:fs";
// effect type of each augment: what is left of its name after the ability
const ab = fs.readFileSync("data/abilities.txt", "utf8").trim().split("\n");
const types = ["none"];
const T = {
  AbilityCooldown: "cooldown",
  AbilityManaCost: "cooldown",
  cooldown: "cooldown",
  damage: "damage",
  AbilityDamage: "damage",
  level: "level",
  duration: "duration",
  AbilityDuration: "duration",
  radius: "area",
  width: "area",
  range: "range",
  distance: "range",
  AbilityCastRange: "range",
  heal: "heal",
  lifesteal: "heal",
  regen: "heal",
  restore: "heal",
  chance: "chance",
  count: "count",
  targets: "count",
  bounces: "count",
  charges: "count",
  strikes: "count",
  attacks: "count",
  stacks: "count",
  stack: "count",
  speed: "speed",
  ms: "speed",
  slow: "slow",
  reduction: "reduction",
  barrier: "guard",
  armor: "guard",
  resistance: "guard",
  amp: "amp",
  amplification: "amp",
  multiplier: "amp",
  power: "amp",
  strength: "amp",
  effectiveness: "amp",
  pct: "percent",
  percent: "percent",
  interval: "interval",
  rate: "interval",
};
fs.writeFileSync(
  "data/augtype.txt",
  fs
    .readFileSync("data/augs.txt", "utf8")
    .trim()
    .split("\n")
    .map((l) => {
      const f = l.split(" ");
      if (+f[2] < 6) return 0;
      const s = f[1].slice(ab[+f[2]].length + 1);
      const t = /Cooldown|ManaCost/.test(s)
        ? "cooldown"
        : (T[s.split("_").pop()] ?? "misc");
      let i = types.indexOf(t);
      if (i < 0) {
        types.push(t);
        i = types.length - 1;
      }
      return i;
    })
    .join("\n"),
);
fs.writeFileSync("data/augtypes.txt", types.join("\n"));
let s = fs.readFileSync("rs/src/aug.rs", "utf8");
const cut = (a, b, n) => {
  const i = s.indexOf(a),
    j = s.indexOf(b, i);
  if (i < 0 || j < 0) throw Error(a);
  s = s.slice(0, i) + n + s.slice(j);
};
cut(
  " // features: augment, augment x rarity",
  " let kind=|a:usize|",
  ` let openers=data::openers();let no=openers.len();let ty:Vec<usize>=std::fs::read_to_string("data/augtype.txt").unwrap().lines().map(|x|x.parse().unwrap()).collect();let nty=ty.iter().max().unwrap()+1;
 let itx={let s=std::fs::read_to_string("data/items.txt").unwrap();let mut v=vec![255u8;20000];for(i,l) in s.lines().skip(1).enumerate(){if i<112{let id:i16=l.split(' ').next().unwrap().parse().unwrap();if id>0{v[id as usize]=i as u8}}}v};const NI:usize=112;
 const G:usize=13;let fits:Vec<Vec<u8>>=std::fs::read_to_string("data/fit.txt").unwrap().lines().map(|l|l.split(' ').map(|x|x.parse().unwrap()).collect()).collect();let sz=[na,na*4,nab*no,72,48,nty*no,na*no,na*3,nab*3,nty*NI,nab*NI,16,8];let mut g=[0usize;G+1];for i in 0..G{g[i+1]=g[i]+sz[i]}let nf=g[G];let sdn=["augment","augment by rarity","ability by first souvenir","kind by rarity","ability already fed (all)","effect type by first souvenir","augment by first souvenir","augment by stage","ability already fed (each)","effect type by owned item","ability by owned item","AI fit with souvenir","AI augment score"];
`,
);
cut(
  "struct R{",
  " let sc_take",
  `#[derive(Clone,Copy)]struct E{m:f32,a:u16,l:u8,fd:u8}struct R{y:f32,v:f32,up:f32,p:u32,r:u8,h:u8,s:u8,oi:u8,it:[u8;8],at:u32,n:u16}
 let (ab,ty,fits)=(&ab,&ty,&fits);let nfe=17usize;let fe=move|r:&R,e:&E,on:&[bool;G],o:&mut [u32;32]|->usize{let(a,l,fd,oi,s)=(e.a as usize,e.l as usize,e.fd as usize,r.oi as usize,r.s as usize);let b=ab[a];let kd=if b<6{b}else{0};let j=[a,a*4+l,b*no+oi,kd*12+l*3+s,(b>=6) as usize*24+fd*4+l,ty[a]*no+oi,a*no+oi,a*3+s,b*3+fd];let mut n=0;for i in 0..9{if on[i]&&(i!=5||b>=6){o[n]=(g[i]+j[i]) as u32;n+=1}}if on[11]{o[n]=(g[11]+fits[0][b*no+oi] as usize) as u32;n+=1}if on[12]{o[n]=(g[12]+fits[1][a] as usize) as u32;n+=1}for &x in &r.it{if x<255{if on[9]&&b>=6{o[n]=(g[9]+ty[a]*NI+x as usize) as u32;n+=1}if on[10]{o[n]=(g[10]+b*NI+x as usize) as u32;n+=1}}}n};let _=nfe;
`,
);
s = s.replace(
  "nm.push(f[1].to_string());",
  'if std::fs::read_to_string("data/gated.txt").unwrap().lines().any(|x|x==f[1]){ix[f[0].parse::<usize>().unwrap()]=u16::MAX}nm.push(f[1].to_string());',
);
const rep = (a, b) => {
  if (s.split(a).length !== 2) throw Error(s.split(a).length + " " + a);
  s = s.replace(a, () => b);
};
rep(
  "let mut c:Vec<(f32,[u32;5])>=vec![];for p in q",
  "let mut c:Vec<E>=vec![];for p in q",
);
cut(
  "c.push((m*t*sc",
  "for i in 0..k{let a=ix",
  "c.push(E{m:m*t*sc,a:a as u16,l:l as u8,fd:fd as u8})}}\n   ",
);
rep(
  "h:((d[p/4*4*N+4]>>1)&1) as u8,at:",
  "h:((d[p/4*4*N+4]>>1)&1) as u8,s:f as u8,oi:oi as u8,it:{let mut z=[255u8;8];for i in 0..8{let v=d[p*N+OR+(r-1)*RD+6+i];if v>0&&(v as usize)<20000{z[i]=itx[v as usize]}}z},at:",
);
cut(
  " let nt=parts.len();let grp",
  " let z=1e-5;",
  ` let nt=parts.len();let grp=|j:usize|(1..G+1).position(|k|j<g[k]).unwrap();let fe=&fe;
 let solve_=|half:u8,sd:&[f64;G],skip:u32,only5:u8|->Vec<f64>{let on:[bool;G]=std::array::from_fn(|i|sd[i]>1e-4);let on=&on;let apply=|w:&[f64],rhs:bool|->Vec<f64>{let gs=std::thread::scope(|sc|{let hs:Vec<_>=(0..nt).map(|i|{let(rw,cs)=(&parts[i].0,&parts[i].1);let d=&d;sc.spawn(move||{let mut g=vec![0f64;nf];let mut o=[0u32;32];for r in rw{if (r.h!=half&&half<2)||(r.p/4)%10==skip||(only5==5&&d[r.p as usize*N+5]!=5){continue}let c=&cs[r.at as usize..r.at as usize+r.n as usize];let z=if rhs{r.y as f64}else{let mut z=0f64;for e in c{let n=fe(r,e,on,&mut o);let mut q=0.;for &j in &o[..n]{q+=w[j as usize]}z+=q*e.m as f64}z};for e in c{let v=z*e.m as f64;let n=fe(r,e,on,&mut o);for &j in &o[..n]{g[j as usize]+=v}}}g})}).collect();hs.into_iter().map(|h|h.join().unwrap()).collect::<Vec<_>>()});let mut o=vec![0f64;nf];for a in gs{for(x,y) in o.iter_mut().zip(a){*x+=y}}o};
   let b=apply(&[],true);let reg:Vec<f64>=(0..nf).map(|j|0.19/(sd[grp(j)]*sd[grp(j)])).collect();let mut w=vec![0f64;nf];let mut r=b;let mut p:Vec<f64>=r.iter().zip(&reg).map(|(a,b)|a/b).collect();let mut rz:f64=r.iter().zip(&p).map(|(a,b)|a*b).sum();for _ in 0..14{let mut ap=apply(&p,false);for j in 0..nf{ap[j]+=reg[j]*p[j]}let a=rz/p.iter().zip(&ap).map(|(a,b)|a*b).sum::<f64>();for j in 0..nf{w[j]+=a*p[j];r[j]-=a*ap[j]}let z:Vec<f64>=r.iter().zip(&reg).map(|(a,b)|a/b).collect();let n:f64=r.iter().zip(&z).map(|(a,b)|a*b).sum();if n<1e-6*rz{break}let be=n/rz;rz=n;for j in 0..nf{p[j]=z[j]+be*p[j]}}w};
 let solve=|h:u8,s:&[f64;G]|solve_(h,s,99,0);
 let on_=[true;G];let test=|w:&[Vec<f64>;2],want:u8|->[f64;8]{let on=&on_;let h=std::thread::scope(|sc|{let h:Vec<_>=parts.iter().map(|(rw,cs)|{let d=&d;sc.spawn(move||{let mut a=[0f64;8];let mut o=[0u32;32];for r in rw{let five=d[r.p as usize*N+5]==5;if (want==5&&!five)||(want==1&&five){continue}let k=&w[1-r.h as usize];let l:f64=cs[r.at as usize..r.at as usize+r.n as usize].iter().map(|e|{let n=fe(r,e,on,&mut o);e.m as f64*o[..n].iter().map(|&j|k[j as usize]).sum::<f64>()}).sum();let y=r.y as f64;let q=r.v as f64-0.45;let u=(r.up as f64-170.)/100.;a[0]+=l*y;a[1]+=l*l;a[2]+=l*l*y*y;a[3]+=l*q;a[4]+=l*l*q*q;a[5]+=l*u;a[6]+=l*l*u*u;a[7]+=1.}a})}).collect();h.into_iter().map(|x|x.join().unwrap()).collect::<Vec<_>>()});let mut o=[0f64;8];for x in h{for i in 0..8{o[i]+=x[i]}}o};
 let say=|n:&str,sd:&[f64;G]|->[f64;2]{let w=[solve(0,sd),solve(1,sd)];let q=[test(&w,5),test(&w,1)];let s=|a:&[f64;8]|format!("gain {:5.1} slope {:+.2} ±{:.2}",2.*a[0]-a[1],a[0]/a[1],1.96*a[2].sqrt()/a[1]);println!("{n:44} A {} | B {} | placebo {:+.2} {:+.2}  {:.0}s",s(&q[0]),s(&q[1]),q[0][3]/q[0][1],q[1][3]/q[1][1],t0.elapsed().as_secs_f32());[2.*q[0][0]-q[0][1],2.*q[1][0]-q[1][1]]};
 if fin{let b=std::fs::read("data/augx.f64").unwrap();let w:Vec<f64>=b.chunks(8).map(|c|f64::from_le_bytes(c.try_into().unwrap())).collect();let k=[w.clone(),w];let a=test(&k,0);println!("augments: wins {:+.2} ±{:.2} (z {:.1}) | placebo win chance before {:+.2} (z {:.1}), mates z {:.1}",a[0]/a[1],1.96*a[2].sqrt()/a[1],a[0]/a[2].sqrt(),a[3]/a[1],a[3]/a[4].sqrt(),a[5]/a[6].sqrt());return}
`,
);
const at = s.indexOf(" let z=1e-5;");
s =
  s.slice(0, at) +
  ` let z=1e-5;let mut sd=[0.03,0.002,0.03,z,0.01,z,z,z,z,z,z,z,z];
 if let Ok(t)=std::env::var("SD"){for(i,x) in t.split(',').enumerate(){sd[i]=x.parse().unwrap()}}
 if std::env::args().nth(1).as_deref()==Some("groups"){say("base",&sd);for i in 5..G{for v in [0.006,0.015]{let mut t=sd;t[i]=v;if i==8{t[4]=0.01}say(&format!("+ {} {v}",sdn[i]),&t);}}return}
 if std::env::args().nth(1).as_deref()==Some("ai"){say("base",&sd);for (n,l) in [("fit",vec![(11,0.03)]),("score",vec![(12,0.03)]),("both",vec![(11,0.03),(12,0.03)]),("both, less free",vec![(11,0.03),(12,0.03),(0,0.02),(2,0.02)]),("both, more free",vec![(11,0.03),(12,0.03),(2,0.04)])]{let mut t=sd;for(i,v) in l{t[i]=v}say(n,&t);}let mut t=sd;t[11]=0.03;t[12]=0.03;let w=solve(2,&t);println!("points by fit -3..3: {}",(1..16).map(|i|format!("{:+.1}",100.*w[g[11]+i])).collect::<Vec<_>>().join(" "));println!("points by score -3..3: {}",(1..8).map(|i|format!("{:+.1}",100.*w[g[12]+i])).collect::<Vec<_>>().join(" "));return}
 if std::env::args().nth(1).as_deref()==Some("leak"){let nms:Vec<&str>=tx.lines().map(|l|l.split(' ').nth(1).unwrap()).collect();let mv=0.42f64;let mut t=vec![[0f64;4];na];for(rw,cs) in &parts{for r in rw{for e in &cs[r.at as usize..r.at as usize+r.n as usize]{let q=&mut t[e.a as usize];let m=e.m as f64;q[0]+=m*r.y as f64;q[1]+=m*(r.v as f64-mv);q[2]+=m*m;q[3]+=m*m*(r.v as f64-mv).powi(2)}}}let z:Vec<f64>=t.iter().map(|q|q[1]/q[3].max(1e-9).sqrt()).collect();std::fs::write("data/leaktab.txt",(0..na).map(|a|format!("{} {:.2} {:.2} {:.2}",nms[a],100.*t[a][0]/t[a][2].max(1e-9),100.*t[a][1]/t[a][2].max(1e-9),z[a])).collect::<Vec<_>>().join("\n")).unwrap();println!("placebo chi2 per augment {:.2}",z.iter().map(|x|x*x).sum::<f64>()/na as f64);let mut i:Vec<usize>=(0..na).collect();i.sort_by(|&a,&b|z[b].abs().partial_cmp(&z[a].abs()).unwrap());for &a in &i[..25]{println!("{} win {:+.1} before {:+.1} z {:.1}",nms[a],100.*t[a][0]/t[a][2],100.*t[a][1]/t[a][2],z[a])}println!("--");for a in ["shredder_chakram_damage","kunkka_tidal_wave_damage","kunkka_tidal_wave_radius_duration","hoodwink_hunters_boomerang_damage_spell_amp","mars_spear_dc_shard_dps","mars_arena_of_blood_dc_health_regen","snapfire_lil_shredder_level"]{if let Some(a)=nms.iter().position(|x|*x==a){println!("{} win {:+.1} before {:+.1} z {:.1}",nms[a],100.*t[a][0]/t[a][2],100.*t[a][1]/t[a][2],z[a])}}std::fs::write("data/leak.txt",z.iter().map(|x|format!("{x:.2}")).collect::<Vec<_>>().join("\n")).unwrap();return}
 if std::env::args().nth(1).as_deref()==Some("clean"){let w=[solve(0,&sd),solve(1,&sd)];let mut all:Vec<(f32,f32,f32,f32,u8,u32,u8)>=vec![];{let on=[true;G];let mut o=[0u32;32];for(rw,cs) in &parts{for r in rw{let k=&w[1-r.h as usize];let l:f64=cs[r.at as usize..r.at as usize+r.n as usize].iter().map(|e|{let n=fe(r,e,&on,&mut o);e.m as f64*o[..n].iter().map(|&j|k[j as usize]).sum::<f64>()}).sum();all.push((l as f32,r.y,r.v,r.up,r.h,r.p*16+r.r as u32,(d[r.p as usize*N+5]==5) as u8))}}}
 let nf2=24;let x:Vec<f32>=par(all.len(),|q|{let mut o=vec![];for i in q{let a=&all[i];let p=(a.5/16) as usize;let r=(a.5%16) as usize;let s=p*N+OR+(r-1)*RD;let mut fed=vec![0u8;nab];for z in 1..r{feed(p,z,&mut fed)}let tot:u32=fed[6..].iter().map(|&x|x as u32).sum();let mx=*fed[6..].iter().max().unwrap();let two=fed[6..].iter().filter(|&&x|x>0).count();let b=p*N+OS+r*SH;let ng=(0..d[b+28].min(6) as usize).filter(|&i|ix[d[b+29+3*i] as usize]!=u16::MAX).count();let u=|k:usize|d[p*N+OU+k] as f32;o.extend([a.2,a.3,r as f32,d[p*N] as f32,openers.binary_search(&d[p*N+7]).unwrap_or(0) as f32,d[s] as f32,d[s+1] as f32,d[s+2] as f32,d[s+3] as f32,d[s+4] as f32,d[s+5] as f32,tot as f32,mx as f32,two as f32,ng as f32,d[b+28] as f32,d[p*N+3] as f32,d[p*N+5] as f32,(0..6).filter(|&i|d[s+6+i]!=0).count() as f32,u(53),u(75),u(76),fed[1] as f32,fed[2] as f32])}o}).concat();
 let ct=gbdt::cuts(&x,nf2);let bn=gbdt::bin(&x,nf2,&ct);drop(x);let ly:Vec<f32>=all.iter().map(|a|a.0*100.).collect();let mut el=vec![0f32;all.len()];for k in 0..2u8{let tr:Vec<u32>=(0..all.len()).filter(|&i|all[i].4==k).map(|i|i as u32).collect();let m=gbdt::fit(true,&bn,nf2,&ly,&tr,80,0.15,200.,vec![]);let z=par(all.len(),|q|q.map(|i|gbdt::predict(&m,&bn[i*nf2..(i+1)*nf2])).collect::<Vec<_>>()).concat();for i in 0..all.len(){if all[i].4!=k{el[i]=z[i]/100.}}}
 let q=|five:u8,f:&dyn Fn(usize)->(f64,f64)|->String{let(mut a,mut b,mut c)=(0.,0.,0.);for i in 0..all.len(){if all[i].6!=five{continue}let(l,y)=f(i);a+=l*y;b+=l*l;c+=l*l*y*y}format!("{:+.2} ±{:.2}",a/b,1.96f64*f64::sqrt(c)/b)};
 for five in [1u8,0]{let(mut mu,mut c)=(0f64,0f64);for a in &all{if a.6==five{mu+=a.3 as f64;c+=1.}}mu/=c;println!("  mates accounts, centred: raw {} cleaned {}",q(five,&|i|(all[i].0 as f64,(all[i].3 as f64-mu)/200.)),q(five,&|i|((all[i].0-el[i]) as f64,(all[i].3 as f64-mu)/200.)));println!("{} raw wins {} before {} | cleaned wins {} before {}",if five==1{"A"}else{"B"},q(five,&|i|(all[i].0 as f64,all[i].1 as f64)),q(five,&|i|(all[i].0 as f64,all[i].2 as f64-0.42)),q(five,&|i|((all[i].0-el[i]) as f64,all[i].1 as f64)),q(five,&|i|((all[i].0-el[i]) as f64,all[i].2 as f64-0.42)))}return}
 if std::env::args().nth(1).as_deref()==Some("tune"){let mut b=say("start",&sd);for i in 0..G{if sd[i]<1e-4{continue}for m in [0.5,2.]{let mut t=sd;t[i]*=m;let q=say(&format!("{} x{m}",sdn[i]),&t);if q[0]>b[0]&&q[1]>b[1]{b=q;sd=t}}}println!("SD={}",sd.map(|x|x.to_string()).join(","));return}
 for (n,h) in [("_a",0u8),("_b",1),("",2)]{save(&format!("data/augx{n}.f64"),&solve(h,&sd))}save("data/augw.f64",&w);save("data/augr.f64",&rt.concat());std::fs::write("data/augxmeta.txt",format!("{na} {nab} {no} {nty}\\n{:?}\\n{:?}",g,sd)).unwrap();println!("saved {:.0}s",t0.elapsed().as_secs_f32())}
`;
fs.writeFileSync("rs/src/augx.rs", s);
let c = fs.readFileSync("rs/Cargo.toml", "utf8");
if (!c.includes("augx"))
  fs.writeFileSync(
    "rs/Cargo.toml",
    c.trimEnd() + '\n[[bin]]\nname="augx"\npath="src/augx.rs"\n',
  );
{
  let t = fs.readFileSync("rs/src/augx.rs", "utf8");
  const a = t.split(
    /let sdn=\["augment","augment by rarity","ability by first souvenir","kind by rarity","ability already fed"\];/,
  );
  if (a.length !== 2) throw 1;
  fs.writeFileSync("rs/src/augx.rs", a.join(""));
}
