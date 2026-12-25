//! Reads the short signed numbers on augment cards ("-8%", "+2.5") by shape.
//! Windows OCR drops many of them at the end of a line. The game always draws
//! them in the same bold font, so the closest known shape settles each digit.
//! Anything unclear is no value: a wrong bonus is worse than a missing one.

const COLUMNS: usize = 8;
const ROWS: usize = 12;
/// Character, width as a share of its height, and ink in 16 steps, row by row.
/// Medians over cards from four recorded runs. A digit has several shapes
/// because the game places it on part of a pixel.
#[rustfmt::skip]
const SHAPES: [(char, f32, &str); 28] = [
    ('0', 0.67, "009dda000cddddd05de64ee9cdb008dddd8004eddd6001dedd7001ddde8003edddb008dd6dd41dea0ddeddd000bddc20"),
    ('1', 0.42, "00059dcc9addedccdddeeedca729cedc0008cedc0008cedc0008cecc0008cecc0008cdcc0008cddc0008cdcc0008cdcc"),
    ('2', 0.67, "3cddda009ddeeec08968eee400008ee700006ee60000aed10001eeb0000dee0000cee2000cee9555bdeeeeedadddeddd"),
    ('3', 0.58, "3ddddc805dddeee914137dee00003aee00038ee9009eec90009eeee500004cee000017ee23126dee7deeeeeb5deddc80"),
    ('4', 0.75, "0000086000006c700002bd800016ed80004cde8004c99e800ba09e806ddeeeeeadeeeeed00009e8000009e8000009d80"),
    ('5', 0.58, "0ddddddc0eeedeec0ee633321ed400003ee963005eeeeee3399bdeed00003bed000029ed94248eeedeeeeee7adeedb60"),
    ('6', 0.67, "0006dd80007dd70002de70000deb00006eebb900deeeedd1eee77eecee4006edee2003eeeec21cdd4eeeeee203cedc20"),
    ('7', 0.67, "ddeeddddddddeee855559ee00000aea00000ed200009ec00000dd600007dd00000dd900006ed00000dda00007dd40000"),
    ('8', 0.67, "00adda000ddeded08ed12ee7ae900ae95ee75ee008eeee400eedeed0be800bebed3005eedec21dec6ddeded404cdeb30"),
    ('9', 0.67, "05dddc007eedeee0ee903decde0007edde0009ededd79edd5eedeef9019bade10000eeb0000bdd00009de1000bed0000"),
    ('-', 0.42, "000000000000000000000000000000000000000000000000bbcbbca9ddddddcbaabbbb98000000000000000000000000"),
    ('+', 0.67, "00000000000000000000000000099000001dd000001ed000aaceeaa8deeeeedb447ee442001ee000001dd00000032000"),
    ('%', 1.08, "4d7002c3ddd00580c3b50d00c3a57b00dce3b7004d85d000000d67d5007b2edd00b75b3c00d04b3b08600ddd3b2007d5"),
    ('.', 0.25, "000000000000000000000000000000000000000000000000000000000000000000122100bbcddddddddddddd88addccc"),
    ('0', 0.67, "004885000677788017710774675002777720007777100077771000777720007767500277177007740778877000688600"),
    ('0', 0.75, "03bdc4000deeee506eb6beb0cd806ce0ec602be2ec501ae5ec501ae5ec602ae2dd805ce07eb39ec00deeee5004ced510"),
    ('0', 0.69, "016bb62008deed803dd99cc48da33ad79d9217daad7106caad7106dbad8207da9da329d83dc88cd409deed90027aa620"),
    ('1', 0.42, "000147664577777688777766530466660003576600046766000467660004676600046766000467660004677700046877"),
    ('2', 0.67, "167875005778777044127770000027720000178100005760000077600006770000667000066830116777677868778788"),
    ('3', 0.50, "778784208887776400006777000025770000566405777420057766400000457700000477000056778877677578887420"),
    ('3', 0.50, "ccddc950dccdddb93114cccc00006add0014ccb808cdc84009ccbc9300009bce000019ca1000cddcabccabbaaddcc840"),
    ('4', 0.67, "000006000000472000017800000667100074750006506800480066007686667777686667000057000000770000007600"),
    ('5', 0.58, "078888870877788708830000077200000773000018777770033457780000147800000377500027888787778368888510"),
    ('6', 0.67, "000288500028830000873000077500002774530077777870776117767700007787000078876006770877778000888700"),
    ('6', 0.75, "0004cc80003bc61003ad710007ec40000bedca501eeeded33dd97bea6d9205cc4ea305cb0ed96be907dfedb1016bba30"),
    ('9', 0.67, "017875003997777067300687780001697700029788723668069667750035557000005750000586000057700005780000"),
    ('%', 1.08, "273001727670035061520700615145007670530028226000000722620025076700541516007005150430077717100372"),
    ('%', 1.17, "5ea00ac1eee21e70e2c35a20d2c4d700fef6e2006eaaa000000e6ff2008c5fe802c6b77a05f2b6790e906ff83d302ee2"),
];
/// Furthest a character may be from its shape, and how much closer than any
/// other character.
const FAR: f32 = 0.22;
const CLEAR: f32 = 0.07;

struct Cell {
    ink: [f32; COLUMNS * ROWS],
    width: f32,
}
struct Picture<'a> {
    light: &'a [u8],
    w: usize,
    h: usize,
    peak: f32,
    top: usize,
    bottom: usize,
}
impl Picture<'_> {
    fn at(&self, x: usize, y: usize) -> f32 {
        if x >= self.w || y >= self.h {
            return 0.;
        }
        ((f32::from(self.light[y * self.w + x]) / self.peak - 0.45) / 0.55).clamp(0., 1.)
    }
    fn cell(&self, a: usize, b: usize) -> Cell {
        let (width, height) = ((b - a) as f32, (self.bottom - self.top) as f32);
        let mut ink = [0.; COLUMNS * ROWS];
        for (n, v) in ink.iter_mut().enumerate() {
            let (row, col) = ((n / COLUMNS) as f32, (n % COLUMNS) as f32);
            for i in 0..9 {
                let (dx, dy) = ((i / 3) as f32, (i % 3) as f32);
                let x = a as f32 + width * (col + (dx + 0.5) / 3.) / COLUMNS as f32;
                let y = self.top as f32 + height * (row + (dy + 0.5) / 3.) / ROWS as f32;
                *v += self.at(x as usize, y as usize) / 9.;
            }
        }
        Cell {
            ink,
            width: width / height,
        }
    }
}
/// The closest character, its distance and the lead over the next one.
fn closest(cell: &Cell) -> (char, f32, f32) {
    let mut best = ('?', f32::MAX);
    let mut all = [(' ', 0.); SHAPES.len()];
    for (slot, (c, width, shape)) in all.iter_mut().zip(SHAPES) {
        let sum: f32 = shape
            .bytes()
            .zip(cell.ink)
            .map(|(b, v)| (v - (b as char).to_digit(16).unwrap_or(0) as f32 / 15.).powi(2))
            .sum();
        let d = (sum / (COLUMNS * ROWS) as f32).sqrt() + (cell.width - width).abs() * 0.6;
        *slot = (c, d);
        if d < best.1 {
            best = (c, d);
        }
    }
    let next = all
        .iter()
        .filter(|(c, _)| *c != best.0)
        .map(|(_, d)| *d)
        .fold(f32::MAX, f32::min);
    (best.0, best.1, next - best.1)
}
/// `light` is the darkest channel of each pixel of one text line, `s` the
/// screen height over 1440. Text left of the sign is skipped.
pub fn read(light: &[u8], w: usize, h: usize, s: f32) -> Option<String> {
    let peak = f32::from(*light.iter().max()?);
    if peak < 80. || light.len() != w * h {
        return None;
    }
    let mut p = Picture {
        light,
        w,
        h,
        peak,
        top: h,
        bottom: 0,
    };
    let mut parts: Vec<(usize, usize)> = vec![];
    let mut start = None;
    for x in 0..=w {
        let ink = x < w && (0..h).any(|y| p.at(x, y) > 0.35);
        match (ink, start) {
            (true, None) => start = Some(x),
            (false, Some(a)) => {
                parts.push((a, x));
                start = None;
            }
            _ => {}
        }
    }
    // The number ends at the first wide gap. The picture comes after it.
    if let Some(cut) = (1..parts.len()).find(|&i| {
        (parts[i].0 - parts[i - 1].1) as f32 > 7. * s && parts[i - 1].1 as f32 > 8. * s
    }) {
        parts.truncate(cut);
    }
    let rows = (0..h).filter(|&y| {
        parts
            .iter()
            .any(|&(a, b)| (a..b).any(|x| p.at(x, y) > 0.35))
    });
    let (top, bottom) = rows.fold((h, 0), |(t, b), y| (t.min(y), b.max(y + 1)));
    let tall = bottom.saturating_sub(top) as f32;
    if tall < 9. * s || tall > 15. * s {
        return None;
    }
    (p.top, p.bottom) = (top, bottom);
    let mut out = vec![];
    for (a, b) in parts {
        let one = closest(&p.cell(a, b));
        if one.1 < FAR {
            out.push(one);
            continue;
        }
        // Two characters can touch.
        let two = (a + 3..b.saturating_sub(3))
            .map(|k| (closest(&p.cell(a, k)), closest(&p.cell(k, b))))
            .min_by(|x, y| x.0 .1.max(x.1 .1).total_cmp(&y.0 .1.max(y.1 .1)));
        match two {
            Some((l, r)) if l.1.max(r.1) < FAR => out.extend([l, r]),
            _ => out.push(('?', one.1, 0.)),
        }
    }
    let sign = out.iter().take(3).position(|c| "+-".contains(c.0))?;
    let value = &out[sign..];
    if value.iter().any(|c| c.2 <= CLEAR) {
        return None;
    }
    let text: String = value.iter().map(|c| c.0).collect();
    is_value(&text).then_some(text)
}
fn is_value(t: &str) -> bool {
    let n = &t[1..];
    let n = n.strip_suffix('%').unwrap_or(n);
    let (whole, part) = n.split_once('.').unwrap_or((n, "0"));
    let digits = |s: &str, most: usize| {
        (1..=most).contains(&s.len()) && s.bytes().all(|b| b.is_ascii_digit())
    };
    digits(whole, 3) && digits(part, 2)
}

#[cfg(test)]
mod tests {
    use super::*;
    // Cards from a real run in 16 brightness steps.
    fn cards() -> Vec<(&'static str, usize, &'static str)> {
        #[rustfmt::skip]
        let cards = vec![
            (
                "-8%",
                42,
                "111111111111111110121111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111211111111111111111111111111211111111111112111111111111111111111121111111112111111211111111111111111111111478973211488861111697102111111111111111123899889311988884124882111111111111111111117884499614871597128941111111111111111112117971179714870597188611111111111111111111125896599410898994698121111111111111111122111799985111388864992122011111111111147777714898999411112128945997511111111111148888818970179811111179639889811111111111147777618851169811011688169606951111111111111111118984489811113882268517851111111111111111116998999511118851149988911111111111111111111589885111168611115888411111111111111111110111111111121111111121111111111111111111111111111111111111111010111111111111111111111111111111101111111111111111111111111111111111111111111111111111111111111111111111111111112111111111111111111111111",
            ),
            (
                "+2.5",
                46,
                "3333333333333333333333333333333333333333333333333333333333333333333333333333333333333333333333333333333333333333333333333333333333333333333333333333333333333433333333333323333333333333333333333333333333343433333333333333333333333333333333333333338cdedb5333333333dddddd333333333333333333333233bdddddc333333334dddddd333333333323333333333323bb9addd833423335ed887733333333423333336bb433333222adda33333237dd222333333333632333337dd2333232239dd933233328dda84333333333333333237de333333232ced623333338edddd833333333333324ccdddcba332337dec332323338bbcddd33333333333335ddeedddc32324ded6333233322222bde7333333333333389aee8882334cde72233285233322add83333333333332327dd232335dddb99933cdd53b879ddd43333333633332236dd22233cdddeddd23ddd83dedddda333333336332333248832323cddddddd33add23bdddd922333333323333233333332233222222233343233244333233333333333323333233233322222332232322323222233333333333333333333333232332323232323333223333333333333322333333333232322232332323233323333333333333333333333333333333333232333233333332333333333",
            ),
            (
                "+150",
                50,
                "3333333222222222332332222323232222223322233223222233333222222222233333222232233222232322323223222222333332222222222333322323233233322332332223222322223332222222222222333323233233233322233233222322322233322223322222333222323232232232232222222222332222333222233222222224adc3232eddddd22234bddc62322322223332222333222224bddcd2223dddddc3232cddddd5233232223322332333223227ddddd2325dd87872239dda8ddb2232222223232236bb323324c7cec2226ed1222222cdc22bdd4222222233223327ed23233322ddc2328dea842222dea128de7222222223332226dd22323322cdd2238edddd8225dda127dd9222222223324cccedbca22222cec2228bbdeed325dda227de9222222223234dddedddc33322cdd2223222bdd722dea228ee722322222332388aed98823322ddc2222222add822ddc22bed4223222232232227dd22223322cdd222b879dde4229dd97ddc2232222222322227dd22232222cdd222ddeedda2223dedddd623222222333232237722322322ddc223cdddd9223225cedc72222322222322322223223232221222322244223322222332222223222223333233223232332222222322222222322222222223223222333332322332332232222333222223222232222223223222223223223233223323223222223222222223222323223232222223333333322222222222233332222322322222222333223222",
            ),
            (
                "-16",
                37,
                "11111111111111111111111111111111111111111111111111111111111111111111111111112112121211211112111211211121211111121121121211211112122112212211121111111211121111112221121121111112121111111112111111211213adc1111229dda1111111111211211111124bdddc22111adea11121111111211211111217ddddd11217dea212111111113121111111124c7ddc1113dec111111111111521111111212111cec1119ddbcb6111111111111212222211111cdd111deededd621111111111216cccdb1111cec214dedaaeec11111111211128ddedc1111ced117dd8119dd32111111112117bcccb1111cdc106ee8118dd41111111111221111111111ddc111ddd76ddd11111111411111121121111ced1118eddddd712111111411122111212111ddd11117dddd711111111111111111121111111111111131111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111",
            ),
        ];
        cards
    }
    fn light(hex: &str) -> Vec<u8> {
        hex.chars()
            .map(|c| c.to_digit(16).unwrap() as u8 * 17)
            .collect()
    }
    #[test]
    fn reads_the_numbers_on_real_cards() {
        for (text, w, hex) in cards() {
            assert_eq!(read(&light(hex), w, 22, 1.).as_deref(), Some(text));
        }
    }
    #[test]
    fn unclear_numbers_are_not_guessed() {
        let (_, w, hex) = cards()[2];
        // A tooltip over the right half, a blank line and a missing sign.
        let mut half = light(hex);
        for (i, v) in half.iter_mut().enumerate() {
            if i % w > w * 3 / 4 && i / w > 9 {
                *v = 230;
            }
        }
        assert_eq!(read(&half, w, 22, 1.), None);
        assert_eq!(read(&vec![40; w * 22], w, 22, 1.), None);
        let mut bare = light(hex);
        for (i, v) in bare.iter_mut().enumerate() {
            if i % w < 14 {
                *v = 0;
            }
        }
        assert_eq!(read(&bare, w, 22, 1.), None);
    }
    #[test]
    fn values_have_a_plain_form() {
        for t in ["-8%", "+2.5", "+150", "+0.25%"] {
            assert!(is_value(t), "{t}");
        }
        for t in ["+", "-%", "+1000", "+2.", "+.5", "+1-2", "+1%%"] {
            assert!(!is_value(t), "{t}");
        }
    }
}
