import fs from "node:fs";
let s = fs.readFileSync("rs/src/cause.rs", "utf8");
const rep = (a, b, n = 2) => {
  if (s.split(a).length !== n) throw Error(s.split(a).length + " " + a);
  s = s.split(a).join(b);
};
rep("let nf=g6+nc*H*3;", "let g7=g6+nc*H*3;let nf=g7+nc*nc;");
rep("else if j<g6{5}else{6}", "else if j<g6{5}else if j<g7{6}else{7}");
rep("h:u8,at:u32,n:u8}", "h:u8,at:u32,n:u8,it:[u8;8]}");
rep(
  "at:a as u32,n:(c.len()-a) as u8}",
  "at:a as u32,n:(c.len()-a) as u8,it:{let mut z=[255u8;8];for(i,&h) in o.have.iter().filter(|&&h|(h as usize)<nc).take(8).enumerate(){z[i]=h as u8}z}}",
);
rep("sd:&[f64;7],skip:u32", "sd:&[f64;8],skip:u32");
rep("s:&[f64;7]|solve_", "s:&[f64;8]|solve_");
rep(
  "let z=if rhs{r.y as f64}else{let mut z=0f64;for e in c{z+=e.0 as f64*e.1.iter().map(|&j|w[j as usize]).sum::<f64>()}z};for e in c{let v=z*e.0 as f64;for &j in &e.1{g[j as usize]+=v}}",
  "let sy=sd[7]>1e-4;let z=if rhs{r.y as f64}else{let mut z=0f64;for e in c{let mut q=e.1.iter().map(|&j|w[j as usize]).sum::<f64>();if sy{let x=g7+(e.1[0]/3) as usize*nc;for &h in &r.it{if h<255{q+=w[x+h as usize]}}}z+=e.0 as f64*q}z};for e in c{let v=z*e.0 as f64;for &j in &e.1{g[j as usize]+=v}if sy{let x=g7+(e.1[0]/3) as usize*nc;for &h in &r.it{if h<255{g[x+h as usize]+=v}}}}",
);
rep("0.0042,0.0042,1e-5,1e-5]", "0.0042,0.0042,1e-5,1e-5,1e-5]");
rep("for g in 0..7{for m in", "for g in 0..8{for m in");
const a = s.indexOf(" let mut sd=[0.0056f64");
s =
  s.slice(0, a) +
  ` let gain2=|w:&[Vec<f64>;2]|->[[f64;4];2]{let r=std::thread::scope(|sc|{let h:Vec<_>=parts.iter().map(|(rw,cs)|{let d=&d;sc.spawn(move||{let mut g=[[0f64;4];2];for r in rw{let k=&w[1-r.h as usize];let l:f64=cs[r.at as usize..r.at as usize+r.n as usize].iter().map(|e|{let x=g7+(e.1[0]/3) as usize*nc;e.0 as f64*(e.1.iter().map(|&j|k[j as usize]).sum::<f64>()+r.it.iter().filter(|&&h|h<255).map(|&h|k[x+h as usize]).sum::<f64>())}).sum();let q=&mut g[(d[r.p as usize*N+5]!=5) as usize];let y=r.y as f64;q[0]+=l*y;q[1]+=l*l;q[2]+=l*l*y*y;q[3]+=l*(r.v as f64-0.45)}g})}).collect();h.into_iter().map(|x|x.join().unwrap()).collect::<Vec<_>>()});let mut o=[[0f64;4];2];for x in r{for i in 0..2{for j in 0..4{o[i][j]+=x[i][j]}}}o};
 let z=1e-5;let say=|n:&str,t:&[f64;8]|->[f64;2]{let w=[solve(0,t),solve(1,t)];let g=gain2(&w);let s=|a:&[f64;4]|format!("gain {:6.1} slope {:+.2} ±{:.2}",2.*a[0]-a[1],a[0]/a[1],1.96*a[2].sqrt()/a[1]);println!("{n:34} A {} | B {} | placebo {:+.2} {:+.2} {:.0}s",s(&g[0]),s(&g[1]),g[0][3]/g[0][1],g[1][3]/g[1][1],t0.elapsed().as_secs_f32());[2.*g[0][0]-g[0][1],2.*g[1][0]-g[1][1]]};
 let mut sd=[0.0056f64,0.014,0.021,0.0042,0.0042,z,z,z];if let Ok(t)=std::env::var("SD"){for(i,x) in t.split(',').enumerate(){sd[i]=x.parse().unwrap()}}
 match std::env::args().nth(1).as_deref(){Some("try")=>{for l in std::env::args().skip(2){let mut t=sd;for q in l.split(','){let(a,b)=q.split_once('=').unwrap();t[a.parse::<usize>().unwrap()]=b.parse().unwrap()}say(&l,&t);}}
 _=>{for(n,h) in [("_a",0u8),("_b",1),("",2)]{save(&format!("data/taux{n}.f64"),&solve(h,&sd))}println!("saved {} {} {} {} {:?}",g5,g6,g7,nf,sd)}}}
`;
fs.writeFileSync("rs/src/causex.rs", s);
let c = fs.readFileSync("rs/Cargo.toml", "utf8");
if (!c.includes("causex"))
  fs.writeFileSync(
    "rs/Cargo.toml",
    c.trimEnd() + '\n[[bin]]\nname="causex"\npath="src/causex.rs"\n',
  );
{
  let t = fs.readFileSync("rs/src/causex.rs", "utf8");
  const o = fs.readFileSync("rs/src/cause.rs", "utf8");
  let b = o.slice(
    o.indexOf(" let mut all:Vec<(f32,f32,f32,f32,u8,u32)>"),
    o.indexOf(" {// placebo: luck against"),
  );
  b = b.replace(
    "let l:f64=cs[r.at as usize..r.at as usize+r.n as usize].iter().map(|e|e.0 as f64*e.1.iter().map(|&j|k[j as usize]).sum::<f64>()).sum();",
    "let l:f64=cs[r.at as usize..r.at as usize+r.n as usize].iter().map(|e|{let x=g7+(e.1[0]/3) as usize*nc;e.0 as f64*(e.1.iter().map(|&j|k[j as usize]).sum::<f64>()+r.it.iter().filter(|&&h|h<255).map(|&h|k[x+h as usize]).sum::<f64>())}).sum();",
  );
  t = t.replace(
    " _=>{for(n,h)",
    () =>
      ` Some("clean")=>{let w=[solve(0,&sd),solve(1,&sd)];\n${b}}\n _=>{for(n,h)`,
  );
  fs.writeFileSync("rs/src/causex.rs", t);
}
{
  let t = fs.readFileSync("rs/src/causex.rs", "utf8");
  const a = " let z=1e-5;let say=";
  if (t.split(a).length !== 2) throw Error("sealed");
  t = t.replace(
    a,
    () =>
      ` if std::env::args().nth(1).as_deref()==Some("sealed"){let b=std::fs::read("data/taux.f64").unwrap();let mut w:Vec<f64>=b.chunks(8).map(|c|f64::from_le_bytes(c.try_into().unwrap())).collect();for j in g5..nf{w[j]*=0.6}let g=gain2(&[w.clone(),w]);for (n,a) in [("difficulty 5",&g[0]),("other difficulties",&g[1])]{if a[1]>0.{println!("items as shipped, {n}: slope {:+.2} ±{:.2} (z {:.1}), placebo {:+.2}",a[0]/a[1],1.96*a[2].sqrt()/a[1],a[0]/a[2].sqrt(),a[3]/a[1])}}return}\n` +
      a,
  );
  fs.writeFileSync("rs/src/causex.rs", t);
}
