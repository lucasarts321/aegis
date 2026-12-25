// Shared shop decoding: item table, ownership class, offer rates.
use crate::data::*;use std::collections::HashMap;
pub struct Items{pub nc:usize,pub n:usize,pub id:Vec<i16>,pub name:Vec<String>,pub cost:Vec<f32>,pub deep:Vec<Vec<u16>>,pub ix:Vec<u16>}
pub fn items()->Items{let s=std::fs::read_to_string("data/items.txt").unwrap();let mut l=s.lines();let h:Vec<usize>=l.next().unwrap().split(' ').map(|x|x.parse().unwrap()).collect();let mut t=Items{nc:h[0],n:h[1],id:vec![],name:vec![],cost:vec![],deep:vec![],ix:vec![u16::MAX;20000]};for (i,r) in l.enumerate(){let f:Vec<&str>=r.split(' ').collect();let id:i16=f[0].parse().unwrap();if id>0{t.ix[id as usize]=i as u16}t.id.push(id);t.name.push(f[1].into());t.cost.push(f[2].parse().unwrap());t.deep.push(if f[3]=="-"{vec![]}else{f[3].split(',').map(|x|x.parse().unwrap()).collect()})}t}
/// rel[x*n+h]: 0 unrelated, 1 h is a part of x, 2 same item, 3 x is a part of h
pub fn rel(t:&Items)->Vec<u8>{let mut r=vec![0u8;t.nc*t.n];for x in 0..t.nc{for h in 0..t.n{r[x*t.n+h]=if x==h{2}else if t.deep[x].contains(&(h as u16)){1}else if t.deep[h].contains(&(x as u16)){3}else{0}}}r}
/// 0 owns nothing of it, 1 owns under 45% of its cost, 2 more than that, 3 owns it already or something made from it
pub fn class(t:&Items,rel:&[u8],x:usize,have:&[u16])->usize{let mut c=0f32;for &h in have{match rel[x*t.n+h as usize]{2|3=>return 3,1=>c+=t.cost[h as usize],_=>{}}}if c<=0.{0}else if c<0.45*t.cost[x]{1}else{2}}
pub fn have(d:&[i16],o:usize,r:usize,t:&Items,out:&mut Vec<u16>){out.clear();for i in 0..9{let v=d[o+OR+r*RD+6+i];if v>0{let k=t.ix[v as usize];if k!=u16::MAX{out.push(k)}}}}
/// cards already on show before this shop
pub fn before(d:&[i16],b:usize,t:&Items,out:&mut Vec<u16>){out.clear();for i in (3..17).chain(18..22){let v=d[b-SH+i];if v>0{let k=t.ix[v as usize];if k!=u16::MAX{out.push(k)}}}}
